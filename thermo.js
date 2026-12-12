// Heat transfer inside one piece of food and the cooking kinetics that follow from its temperature field (model v7).
// 1D implicit finite-volume conduction: "slab" (full thickness, two faces that can see different media),
// "cyl" and "sph" (radial, symmetric). Every piece of an item group is identical, so one field serves n pieces.
// Units: SI inside (m, s, W, J, kg); temperatures in °C.

export const NCELL = 12;         // cells across a radius (radial) or across the full thickness (slab uses 2*NCELL)
const LATENT = 2257e3;           // J/kg, water evaporation

/** Geometry of one piece. shape: slab|cyl|sph. L: half-thickness (slab) or radius (cyl, sph), metres. */
export function makeGeom(shape, L, massKg, rho) {
  const V = massKg / rho;
  const g = shape === "slab" ? 0 : shape === "cyl" ? 1 : 2;
  const A = ((g + 1) * V) / L;   // surface that gives the same V/A as the ideal shape (irregular pieces keep their thickness)
  return { shape, g, L, V, A };
}

/** Allocate the temperature field of a piece at uniform temperature T0. */
export function makeField(geom, T0) {
  const n = geom.shape === "slab" ? 2 * NCELL : NCELL;
  return { T: new Array(n).fill(T0), maxT: new Array(n).fill(T0), moist: [1, 1] };
}

// cell faces and volumes in normalised units (per unit area for slab, per radian-length for cyl, per steradian for sph)
function mesh(geom) {
  const slab = geom.shape === "slab", n = slab ? 2 * NCELL : NCELL;
  const span = slab ? 2 * geom.L : geom.L, d = span / n;
  const faces = Array.from({ length: n + 1 }, (_, i) => i * d);
  const area = (r) => (slab ? 1 : geom.g === 1 ? r : r * r);
  const vol = (a, b) => (slab ? b - a : geom.g === 1 ? (b * b - a * a) / 2 : (b * b * b - a * a * a) / 3);
  const V = faces.slice(0, n).map((f, i) => vol(f, faces[i + 1]));
  const centres = faces.slice(0, n).map((f, i) => (f + faces[i + 1]) / 2);
  return { slab, n, d, faces, area, V, centres };
}
const MESH = new WeakMap();
function meshOf(geom) { let m = MESH.get(geom); if (!m) { m = mesh(geom); MESH.set(geom, m); } return m; }

/**
 * Advance the field by dt seconds (implicit Euler).
 * bc: { a: {h, T}, b: {h, T} } — slab: a = face at x=0, b = face at x=2L. Radial: only b (outer surface) is used.
 * mat: { rho, cp, k }. dryHeat: surfaces may dry and climb above 100 °C only after their surface water is gone.
 * Returns the heat taken in by ONE piece (J) during dt.
 */
export function conduct(geom, field, mat, bc, dt, dryHeat = false) {
  const m = meshOf(geom), n = m.n, T = field.T;
  const C = m.V.map((v) => mat.rho * mat.cp * v);
  // conductances between neighbour cells
  const G = [];
  for (let i = 0; i < n - 1; i++) G.push((mat.k * m.area(m.faces[i + 1])) / (m.centres[i + 1] - m.centres[i]));
  const bnd = (h, face, centre) => (h > 0 ? m.area(face) / (1 / h + Math.abs(face - centre) / mat.k) : 0);
  const Gb = bnd(bc.b.h, m.faces[n], m.centres[n - 1]);
  const Ga = m.slab ? bnd(bc.a.h, 0, m.centres[0]) : 0;
  // tridiagonal system  -l*T[i-1] + d*T[i] - u*T[i+1] = r
  const lo = new Array(n).fill(0), di = new Array(n).fill(0), up = new Array(n).fill(0), rhs = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    di[i] = C[i] / dt; rhs[i] = (C[i] / dt) * T[i];
    if (i > 0) { lo[i] = G[i - 1]; di[i] += G[i - 1]; }
    if (i < n - 1) { up[i] = G[i]; di[i] += G[i]; }
  }
  di[n - 1] += Gb; rhs[n - 1] += Gb * bc.b.T;
  if (m.slab) { di[0] += Ga; rhs[0] += Ga * bc.a.T; }
  // Thomas algorithm
  const cp_ = new Array(n), dp = new Array(n);
  cp_[0] = up[0] / di[0]; dp[0] = rhs[0] / di[0];
  for (let i = 1; i < n; i++) {
    const den = di[i] - lo[i] * cp_[i - 1];
    cp_[i] = i < n - 1 ? up[i] / den : 0; dp[i] = (rhs[i] + lo[i] * dp[i - 1]) / den;
  }
  const old = T.slice();
  T[n - 1] = dp[n - 1];
  for (let i = n - 2; i >= 0; i--) T[i] = dp[i] + cp_[i] * T[i + 1];
  // dry heat: a wet surface stays at 100 °C until its water layer has boiled off (this delays browning)
  let latent = 0;
  if (dryHeat) {
    const faceA = m.area(m.faces[n]);
    const faces = m.slab ? [[0, 0], [n - 1, 1]] : [[n - 1, 0]];
    for (const [ci, fi] of faces) {
      if (T[ci] <= 100 || field.moist[fi] <= 0) continue;
      const excess = C[ci] * (T[ci] - 100);                       // J per normalised unit
      const need = excess / LATENT;                               // kg water per normalised unit
      const avail = field.moist[fi] * SURFACE_WATER * faceA;
      if (avail >= need) { field.moist[fi] -= need / (SURFACE_WATER * faceA); latent += excess; T[ci] = 100; }
      else { latent += avail * LATENT; T[ci] = 100 + (excess - avail * LATENT) / C[ci]; field.moist[fi] = 0; }
    }
  }
  // water-rich food cannot heat above 100 °C inside: extra heat boils water off (only a dried crust can go higher)
  if (mat.wet !== false) {
    for (let i = 0; i < n; i++) {
      const surface = m.slab ? i === 0 || i === n - 1 : i === n - 1;
      if (T[i] > 100 && !(surface && dryHeat)) { latent += C[i] * (T[i] - 100); T[i] = 100; }
    }
  }
  for (let i = 0; i < n; i++) if (T[i] > field.maxT[i]) field.maxT[i] = T[i];
  // heat gained by one piece: sum C*dT scaled from normalised units to the real piece
  let q = latent; for (let i = 0; i < n; i++) q += C[i] * (T[i] - old[i]);
  const normVol = m.V.reduce((s, v) => s + v, 0);
  return (q * geom.V) / normVol;
}
export const SURFACE_WATER = 0.10; // kg/m2 of free surface water that must boil off before the crust can pass 100 °C (estimate)

/** Volume-weighted statistics of a field. */
export function fieldStats(geom, field) {
  const m = meshOf(geom), n = m.n, V = m.V, tot = V.reduce((s, v) => s + v, 0);
  const core = m.slab ? Math.min(field.T[NCELL - 1], field.T[NCELL]) : field.T[0];
  const coreMax = m.slab ? Math.min(field.maxT[NCELL - 1], field.maxT[NCELL]) : field.maxT[0];
  const surf = m.slab ? Math.max(field.T[0], field.T[n - 1]) : field.T[n - 1];
  const surfMax = m.slab ? Math.max(field.maxT[0], field.maxT[n - 1]) : field.maxT[n - 1];
  let avg = 0; for (let i = 0; i < n; i++) avg += field.T[i] * V[i];
  return { core, coreMax, surf, surfMax, avg: avg / tot, minMax: Math.min(...field.maxT) };
}
/** Fraction of the volume whose peak temperature reached T. */
export function volFracAbove(geom, field, T) {
  const m = meshOf(geom), V = m.V, tot = V.reduce((s, v) => s + v, 0);
  let f = 0; for (let i = 0; i < m.n; i++) if (field.maxT[i] >= T) f += V[i];
  return f / tot;
}
/** Volume fraction of the cells inside radius fraction rf (radial shapes) — used for egg yolk. */
export function innerCells(geom, rf) {
  const m = meshOf(geom); const out = [];
  for (let i = 0; i < m.n; i++) if (m.centres[i] <= rf * geom.L) out.push(i);
  return out;
}
/** Temperature (or peak temperature) at radius fraction rf, linear between cell centres (radial shapes). */
export function valueAt(geom, arr, rf) {
  const m = meshOf(geom), r = rf * geom.L, c = m.centres;
  if (r <= c[0]) return arr[0];
  for (let i = 1; i < c.length; i++) if (r <= c[i]) return arr[i - 1] + ((arr[i] - arr[i - 1]) * (r - c[i - 1])) / (c[i] - c[i - 1]);
  return arr[c.length - 1];
}
export function cellVolumes(geom) { return meshOf(geom).V; }
/** Flip a slab (turn the piece over in the pan). */
export function flip(field) { field.T.reverse(); field.maxT.reverse(); field.moist.reverse(); }

// ---------------------------------------------------------------- kinetics on the cell temperatures
const R = 8.314;
/** Cook loss (water squeezed out of meat as proteins shrink): equilibrium curve of temperature. */
export function lossEq(T, p) { return p.lossMax / (1 + Math.exp(-(T - p.lossT50) / p.lossW)); }
/** Collagen to gelatin: first-order rate with Arrhenius temperature dependence, zero below 60 °C. */
export function collagenRate(T, p) {
  if (T < 60) return 0;
  return p.colK95 * Math.exp((-p.colEa / R) * (1 / (T + 273.15) - 1 / 368.15)); // per minute
}
/** Generic softening / setting dose: k_ref * 10^((T-100)/z), counted from Tmin. 1.0 = "chín tới". */
export function doseRate(T, p) { return T < p.doseTmin ? 0 : p.doseK100 * Math.pow(10, (Math.min(T, 100) - 100) / p.doseZ); }
