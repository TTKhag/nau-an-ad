// "Quán một ngày" v8: a free morning/afternoon (supermarket, cupboards, kitchen, in any order), then the night shop, then the summary.
// Pure logic (no DOM). Every parameter comes from the workbook sheet "Tham số quán". Deterministic for a given seed.
// Food is bought as packages (code, production date NSX, use-by date HSD) like a Bách hóa XANH shelf; every package ages by where it is kept,
// freezes and thaws by Plank's equation, and can still be cooked when spoiled (lower score, risk of making the eater ill).
import { runScript } from "./sim.js?v=8.0";
import { buildRef, judge, roleMapper, scaleScript } from "./judge.js?v=8.0";

export const VERSION = 8;
// ---------------------------------------------------------------- parameters
const str = (v) => (v === null || v === undefined ? "" : String(v).trim());
const num = (v, d = 0) => { if (v === null || v === undefined || v === "") return d; const n = Number(String(v).replace(",", ".")); return Number.isFinite(n) ? n : d; };
const list = (v) => String(v).split(";").map((x) => num(x.trim()));

/** Read sheet "Tham số quán": rows Khóa | Giá trị | ... (from row 5). Keys with a dot form maps: "sigma.Rau lá" -> P.sigma["Rau lá"]. */
export function readDayParams(XLSX, wb) {
  const ws = wb.Sheets["Tham số quán"];
  if (!ws) return null;
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
  const P = {};
  for (const r of rows.slice(4)) {
    const k = str(r?.[0]); if (!k || r[1] === null || r[1] === "") continue;
    const v = typeof r[1] === "string" && r[1].includes(";") ? list(r[1]) : typeof r[1] === "string" && isNaN(Number(r[1].replace(",", "."))) ? str(r[1]) : num(r[1]);
    const i = k.indexOf(".");
    if (i > 0) (P[k.slice(0, i)] ||= {})[k.slice(i + 1)] = v; else P[k] = v;
  }
  return P.storeOpen === undefined ? null : P; // a v7 workbook has no supermarket hours: not playable with this version
}

// ---------------------------------------------------------------- random numbers (seeded)
function hash(...xs) { let h = 2166136261; for (const x of xs.join("|")) { h ^= x.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
export function rng(...key) { let a = hash(...key); return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const gauss = (r) => Math.sqrt(-2 * Math.log(Math.max(1e-12, r()))) * Math.cos(2 * Math.PI * r());
function poisson(r, lam) { if (lam <= 0) return 0; if (lam > 40) return Math.max(0, Math.round(lam + Math.sqrt(lam) * gauss(r))); let L = Math.exp(-lam), k = 0, p = 1; do { k++; p *= r(); } while (p > L); return k - 1; }
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// ---------------------------------------------------------------- places
/** Where a package can be. tui: shopping bag (on the way); ngoai: kitchen counter, open air; kho: dry cupboard; mat: fridge; dong: freezer;
 *  nuoc: sealed in a basin of cold water (thawing). The three cupboards are kho, mat, dong. */
export const ZONES = { tui: "Túi đi chợ", ngoai: "Bàn bếp (để ngoài)", kho: "Tủ khô", mat: "Ngăn mát", dong: "Ngăn đông", nuoc: "Ngâm nước lạnh" };
export const CUPBOARDS = ["kho", "mat", "dong"];
const OUT_OF_COLD = new Set(["tui", "ngoai", "kho", "nuoc"]);

// ---------------------------------------------------------------- helpers on data
const isWaterCat = (d) => d?.sheet === "Nước - Dung môi";
const spec = (G, ing) => G.cfg.spec?.[ing] || { buy: "kg", buyQty: 1000, countUse: false };
/** smallest amount the shop sells: whole packs, or 0,1 kg for goods weighed to order */
export function buyStep(G, ing) { const s = spec(G, ing); return s.buyQty === 1000 && /^(kg|lít)$/.test(s.buy) ? 0.1 : 1; }
export const perishable = (G, ing) => (G.P.perishable?.[G.data.dm[ing]?.group] ?? 0) === 1;
export const catOf = (G, ing) => G.data.dm[ing]?.sheet || "Khác";
const T = (G) => (G.day - 1) * 24 + G.hour; // global clock in hours
export const ambient = (G, hour) => { const h = ((hour % 24) + 24) % 24; return h >= 9 && h < 18 ? G.P.ambientDay : G.P.ambientNight; };

/** shelf life (days) of an ingredient where it is kept. Room, fridge, freezer days come from Danh mục NL; the open counter shortens room life. */
export function shelfDays(G, ing, zone) {
  const d = G.data.dm[ing] || {};
  const room = Math.max(G.P.minRoomDays, d.lRoom || 0);
  if (zone === "mat" || zone === "nuoc") return Math.max(0.5, d.lFridge || room);
  if (zone === "dong") return d.lFreeze > 0 ? d.lFreeze : Math.max(0.5, d.lFridge || room) * 2;
  if (zone === "kho") return room;
  return room * (G.P.outFactor?.[catOf(G, ing)] ?? 1); // tui, ngoai
}
/** where the label says to keep it (the use-by date assumes this place) */
export function labelZone(G, ing) {
  const d = G.data.dm[ing] || {};
  return perishable(G, ing) || ((d.lRoom || 0) < G.P.fridgeIfRoomDaysBelow && (d.lFridge || 0) > (d.lRoom || 0)) ? "mat" : "kho";
}
export const labelDays = (G, ing) => shelfDays(G, ing, labelZone(G, ing));

/** freshness 0-100 from the share of shelf life used: F = 100 x 0.4^(A^beta) (sheet Độ tươi); once frozen, capped by group, lower again for each refreeze */
export function freshOf(G, lot) {
  if (lot.kind === "dish") return lot.A >= 1 ? 0 : 100;
  const g = G.data.groups[G.data.dm[lot.ing]?.group] || { beta: 1, freezeCap: 100 };
  let F = 100 * Math.pow(G.data.P.decay, Math.pow(Math.max(0, lot.A), g.beta));
  if (lot.everFrozen) F = Math.min(F, (g.freezeCap ?? 100) - G.P.refreezeLoss * Math.max(0, lot.cycles - 1));
  return Math.max(0, F - (lot.microLoss || 0));
}
export function freshLabel(G, F) { const P = G.data.P; return F >= P.thrT ? "Tươi" : F >= P.thrG ? "Giảm tươi" : F >= P.thrK ? "Kém tươi" : "Hư hỏng"; }
/** liters a package takes on a shelf */
export function volumeL(G, lot) {
  if (lot.kind === "dish") return lot.portions * G.P.dishPortionL;
  return lot.grams / 1000 / (G.P.density?.[catOf(G, lot.ing)] ?? 0.5);
}
export function zoneUse(G, zone) { return G.lots.filter((l) => l.zone === zone).reduce((s, l) => s + volumeL(G, l), 0); }
export const zoneCap = (G, zone) => G.P.capacity?.[zone] ?? Infinity;
/** days until the package reaches the spoiled threshold (F = 40, A = 1) where it is now */
export function daysLeft(G, lot) {
  if (lot.kind === "dish") return Math.max(0, (1 - lot.A) * dishShelf(G, lot.zone));
  const g = G.data.groups[G.data.dm[lot.ing]?.group] || { beta: 1 };
  const aEnd = Math.pow(Math.log(G.data.P.thrK / 100) / Math.log(G.data.P.decay), 1 / g.beta);
  return Math.max(0, (aEnd - lot.A) / agingRate(G, lot, lot.zone) / 24);
}
const dishShelf = (G, zone) => (zone === "mat" ? G.P.leftoverFridgeDays : zone === "dong" ? G.P.leftoverFreezeDays : G.P.dangerHours / 24);
/** days a package has lived since its production date: +1 every night */
export const ageDays = (G, lot) => G.day - lot.nsx;
/** label days left: use-by date minus today (negative = past the date) */
export const labelLeft = (G, lot) => lot.hsd - G.day;
export function dateOf(G, d) { const t = new Date(Date.UTC(2027, 0, 1) + (d - 1) * 864e5); return `${String(t.getUTCDate()).padStart(2, "0")}/${String(t.getUTCMonth() + 1).padStart(2, "0")}/${String(t.getUTCFullYear()).slice(2)}`; }

// ---------------------------------------------------------------- freezing and thawing (Plank's equation, slab P = 1/2, R = 1/8)
const waterFrac = (G, ing) => G.P.waterFrac?.[catOf(G, ing)] ?? 0;
const rhoOf = (G, ing) => G.cfg.classes?.[G.cfg.classOf?.[ing]]?.rho ?? 1000;
const cpOf = (G, ing) => G.cfg.classes?.[G.cfg.classOf?.[ing]]?.cp ?? 3500;
/** thickness of a package (m): the piece thickness from Đơn vị và quy cách, else the category default, capped */
export function packThick(G, ing) {
  const t = spec(G, ing).thickMm || G.P.packThick?.[catOf(G, ing)] || G.P.packThickDefault;
  return clamp(t, 3, G.P.packThickMax) / 1000;
}
const freezable = (G, ing) => waterFrac(G, ing) > 0.3;
/** zone temperature (°C) and surface heat-transfer coefficient (W/m²K) */
export function zoneT(G, zone, hour = G.hour) {
  if (zone === "dong") return { T: G.P.freezerT, h: G.P.hAir };
  if (zone === "mat") return { T: G.P.fridgeT, h: G.P.hAir };
  if (zone === "nuoc") return { T: G.P.waterThawT, h: G.P.hWater };
  return { T: ambient(G, hour), h: G.P.hAir };
}
/** hours to freeze (Tz < Tf) or thaw (Tz > Tf) a whole package: t = rho*w*Lf/|Tf-Tz| * (D/(2h) + D²/(8k)) */
export function plankHours(G, ing, Tz, h) {
  const D = packThick(G, ing), dT = Math.abs(G.P.Tf - Tz);
  if (dT < 0.1) return Infinity;
  const k = Tz < G.P.Tf ? G.P.kFrozen : G.P.kThawed;
  return ((rhoOf(G, ing) * waterFrac(G, ing) * G.P.Lf) / dT) * (D / (2 * h) + (D * D) / (8 * k)) / 3600;
}
/** share of shelf life used per hour, by zone and by how much of the package is frozen */
function agingRate(G, lot, zone) {
  const ice = lot.ice || 0;
  if (zone === "dong" || zone === "mat" || zone === "nuoc") return (ice / shelfDays(G, lot.ing, "dong") + (1 - ice) / shelfDays(G, lot.ing, "mat")) / 24;
  return (ice / shelfDays(G, lot.ing, "mat") + (1 - ice) / shelfDays(G, lot.ing, zone)) / 24;
}
/** starting temperature handed to the kitchen: ice still to melt counts as extra cold (latent heat expressed in degrees of unfrozen food) */
export function startT(G, lot) {
  const ice = lot.ice || 0, w = waterFrac(G, lot.ing), cp = cpOf(G, lot.ing);
  if (ice <= 0) return lot.Tc;
  return G.P.Tf - (ice * w * G.P.Lf) / cp - (Math.max(0, G.P.Tf - lot.Tc) * G.P.cpFrozen) / cp;
}
export function iceLabel(lot) { const i = lot.ice || 0; return i >= 0.99 ? "Đông cứng" : i > 0.01 ? `Đông ${Math.round(i * 100)} %` : lot.everFrozen ? "Đã rã đông" : ""; }

// ---------------------------------------------------------------- food safety (risk to the eater)
/** chance that a portion made with this package makes the eater ill: spoiled (A > 1) or left in the danger zone too long */
export function lotRisk(G, lot) {
  const S = G.P.sick || {};
  const per = lot.kind === "dish" || perishable(G, lot.ing) ? 1 : S.nonPerishable ?? 0.3;
  const spoil = Math.max(0, lot.A - 1) * (S.pSpoil ?? 0);
  const abuse = Math.max(0, lot.outH - dangerLimit(G, G.hour)) * (S.pAbuse ?? 0);
  return clamp(per * (spoil + abuse), 0, S.pMax ?? 0.6);
}
/** USDA: perishables out of the cold more than 2 hours (1 hour above 32 °C) are unsafe */
export const dangerLimit = (G, hour) => (ambient(G, hour) > 32 ? G.P.dangerHoursHot : G.P.dangerHours);
export const unsafe = (G, lot) => lot.outH > dangerLimit(G, G.hour);

// ---------------------------------------------------------------- game state
export function newGame(data, cfg, P, seed = 1) {
  const G = { v: VERSION, data, cfg, P, seed, day: 1, hour: P.wakeHour, where: "home", phase: "day", cash: P.startCash, amTe: 0, rep: { nguoi: 1, ma: 1 },
    lots: [], batches: [], nextId: 1, log: [], days: [], burners: [], stats: null, market: null };
  // starter pantry: dry goods a new cook already has in the dry cupboard (given, not bought)
  for (const [ing, g] of Object.entries(P.starter || {})) if (data.dm[ing]) addLot(G, { ing, grams: g, cost: 0, zone: "kho", nsx: 1, A: 0 });
  startDay(G);
  return G;
}
function startDay(G) {
  G.stats = { day: G.day, spend: 0, revenue: 0, amTe: 0, cogs: 0, waste: 0, wasteItems: [], customers: { nguoi: 0, ma: 0 }, served: { nguoi: 0, ma: 0 },
    leftWait: { nguoi: 0, ma: 0 }, leftNoDish: { nguoi: 0, ma: 0 }, notInterested: { nguoi: 0, ma: 0 }, sick: { nguoi: 0, ma: 0 }, refund: 0,
    sold: {}, repStart: { ...G.rep }, cashStart: G.cash, cooked: [], trips: 0 };
  G.burners = Array.from({ length: G.P.burners }, () => G.hour);
  prepareMarket(G);
}
/** SKU code of an ingredient: 2-letter category + 3-digit index (stable for a workbook) */
export function skuOf(G, ing) {
  if (!G._sku) {
    G._sku = {}; const n = {};
    for (const i of Object.keys(G.data.dm)) { const c = catOf(G, i); n[c] = (n[c] || 0) + 1; G._sku[i] = `${(G.P.catCode?.[c] || "KH")}${String(n[c]).padStart(3, "0")}`; }
  }
  return G._sku[ing] || "KH000";
}
function addLot(G, o) {
  const ing = o.ing, zone = o.zone, z = zoneT(G, zone);
  const lot = { id: `L${G.nextId++}`, kind: "raw", ing, sku: skuOf(G, ing), grams: o.grams, cost: o.cost, unitCostG: o.grams ? o.cost / o.grams : 0, zone,
    nsx: o.nsx, hsd: o.nsx + Math.floor(labelDays(G, ing)), A: o.A ?? 0, ice: 0, Tc: zone === "mat" ? G.P.fridgeT : z.T, everFrozen: false, cycles: 0,
    outH: 0, boughtDay: G.day, packs: o.packs || 1 };
  lot.code = `${lot.sku}-${dateOf(G, lot.nsx).replaceAll("/", "")}-${String(G.nextId).padStart(4, "0")}`;
  G.lots.push(lot); return lot;
}
const say = (G, text) => G.log.push({ day: G.day, hour: G.hour, text });

/** move the clock forward in half-hour steps: packages age where they are, freeze or thaw, and perishables count hours out of the cold */
export function advance(G, toHour) {
  if (toHour < G.hour - 1e-9) throw new Error("Không quay ngược thời gian được.");
  const steps = Math.max(1, Math.ceil((toHour - G.hour) * 2));
  const dt = (toHour - G.hour) / steps;
  for (let i = 0; i < steps; i++) {
    const h = G.hour + dt * (i + 0.5);
    for (const lot of G.lots) {
      if (lot.kind === "dish") {
        lot.A += dt / 24 / dishShelf(G, lot.zone);
        if (OUT_OF_COLD.has(lot.zone)) lot.outH += dt;
        continue;
      }
      lot.A += dt * agingRate(G, lot, lot.zone);
      // freezing / thawing
      if (freezable(G, lot.ing)) {
        const z = zoneT(G, lot.zone, h);
        if (z.T < G.P.Tf) {
          if (lot.ice < 1) { lot.ice = Math.min(1, lot.ice + dt / plankHours(G, lot.ing, z.T, z.h)); lot.Tc = G.P.Tf; if (lot.ice > 0.5 && !lot.freezing) { lot.freezing = true; lot.everFrozen = true; lot.cycles++; } }
          else lot.Tc += (z.T - lot.Tc) * (1 - Math.exp(-dt / G.P.sensTau));
        } else if (lot.ice > 0) { lot.ice = Math.max(0, lot.ice - dt / plankHours(G, lot.ing, z.T, z.h)); lot.Tc = G.P.Tf; if (lot.ice === 0) lot.freezing = false; }
        else lot.Tc += (z.T - lot.Tc) * (1 - Math.exp(-dt / G.P.sensTau));
      } else lot.Tc = zoneT(G, lot.zone, h).T;
      // danger zone: a perishable not frozen solid, outside the fridge (cold water counts only once thawed)
      if (perishable(G, lot.ing) && OUT_OF_COLD.has(lot.zone) && lot.ice < 0.99 && !(lot.zone === "nuoc" && lot.ice > 0)) lot.outH += dt;
    }
  }
  G.hour = toHour;
}

// ---------------------------------------------------------------- moving around in the day
export function openNow(G, hour = G.hour) { return hour >= G.P.storeOpen && hour < G.P.storeClose; }
export function goToMarket(G) {
  if (G.phase !== "day") throw new Error("Giờ này không đi chợ được.");
  if (G.where !== "home") throw new Error("Đang ở siêu thị rồi.");
  let arrive = G.hour + G.P.tripHours;
  if (arrive < G.P.storeOpen) arrive = G.P.storeOpen;
  if (arrive >= G.P.storeClose) throw new Error(`Siêu thị đóng cửa lúc ${fmtH(G.P.storeClose)}.`);
  if (arrive >= G.P.sellOpen) throw new Error(`Đi chợ về không kịp mở quán lúc ${fmtH(G.P.sellOpen)}.`);
  advance(G, arrive); G.where = "market"; G.stats.trips++;
  say(G, `Tới siêu thị lúc ${fmtH(G.hour)}.`);
}
export function goHome(G) {
  if (G.where !== "market") throw new Error("Đang ở nhà.");
  advance(G, G.hour + G.P.shopHours + G.P.tripHours); G.where = "home";
  for (const l of G.lots) if (l.zone === "tui") l.zone = "ngoai";
  say(G, `Về nhà lúc ${fmtH(G.hour)}. Đồ mới mua để trên bàn bếp: cất vào tủ.`);
}
export function wait(G, hours) {
  if (G.phase !== "day") throw new Error("Chỉ chờ được trong ngày.");
  const to = Math.min(G.hour + hours, G.P.sellOpen);
  if (to <= G.hour) throw new Error(`Đã tới giờ mở quán (${fmtH(G.P.sellOpen)}).`);
  advance(G, to); say(G, `Chờ tới ${fmtH(G.hour)}.`);
}

// ---------------------------------------------------------------- supermarket (Bách hóa XANH style)
/** Daily prices follow a mean-reverting random walk around the workbook price. Fresh goods come in batches by production date:
 *  today's delivery and the packages left from the previous days; long-life goods carry a random age. */
export function prepareMarket(G) {
  const prev = G.market?.x || {};
  const m = { day: G.day, x: {}, bins: {}, rnd: {} };
  for (const [ing, d] of Object.entries(G.data.dm)) {
    if (isWaterCat(d)) continue;
    const r = rng(G.seed, "chợ", G.day, ing);
    const sig = G.P.sigma?.[d.sheet] ?? G.P.sigmaDefault, phi = G.P.pricePhi;
    m.x[ing] = phi * (prev[ing] ?? 0) + sig * Math.sqrt(1 - phi * phi) * gauss(r);
    const sp = spec(G, ing), step = buyStep(G, ing);
    const rar = G.data.rarity?.[ing] ?? 1;
    const kg = (G.P.stockKg?.[d.sheet] ?? 10) * clamp(1.25 - 0.25 * rar, 0.1, 1.2) * (0.7 + 0.6 * r());
    const units = Math.max(G.P.minStockUnits, Math.round((kg * 1000) / (sp.buyQty || 1000) / step) * step);
    const L = labelDays(G, ing);
    let bins;
    if (L <= G.P.freshLabelDays) { // fresh: share of the shelf by age in days since production
      const mix = (Array.isArray(G.P.ageMix) ? G.P.ageMix : [1]).slice(0, Math.max(1, Math.floor(L)));
      const tot = mix.reduce((s, x) => s + x, 0);
      bins = mix.map((w, age) => ({ age, units0: Math.max(step, Math.round((units * w) / tot / step) * step), bought: 0 }));
    } else bins = [{ age: Math.floor(r() * G.P.longAgeShare * L), units0: units, bought: 0 }];
    m.bins[ing] = bins; m.rnd[ing] = 0.75 + 0.5 * r();
  }
  G.market = m;
}
/** price multiplier at an hour: evening and night mark-downs on fresh goods, and the near-use-by mark-down */
function discount(G, ing, hour, hsdLeft) {
  let f = 1;
  if ((G.P.lateCats?.[catOf(G, ing)] ?? 0) === 1) { if (hour >= G.P.nightHour) f = G.P.nightDiscount; else if (hour >= G.P.eveningHour) f = G.P.eveningDiscount; }
  if (hsdLeft <= G.P.nearExpiryDays) f = Math.min(f, G.P.nearExpiryDiscount);
  return f;
}
/** what the shelf offers at an hour: one row per production date (NSX), with price, units left, use-by date and freshness */
export function stall(G, ing, hour = G.hour) {
  const d = G.data.dm[ing], m = G.market, sp = spec(G, ing);
  if (!d || isWaterCat(d) || !m.bins[ing]) return null;
  const open = openNow(G, hour);
  const f = clamp((hour - G.P.storeOpen) / (G.P.storeClose - G.P.storeOpen), 0, 1);
  const step = buyStep(G, ing), unitG = sp.buyQty || 1000, L = labelDays(G, ing);
  const rows = m.bins[ing].map((b, i) => {
    // other shoppers take the newest packages first
    const pref = Math.pow(G.P.olderPref, i);
    const remFrac = clamp(1 - G.P.sellThrough * Math.pow(f, G.P.sellShape) * m.rnd[ing] * pref, 0, 1);
    const left = open ? Math.max(0, +(Math.floor((b.units0 * remFrac - b.bought) / step + 1e-9) * step).toFixed(1)) : 0;
    const nsx = G.day - b.age, hsd = nsx + Math.floor(L), hsdLeft = hsd - G.day;
    const disc = discount(G, ing, hour, hsdLeft);
    const perG = d.priceG * Math.exp(m.x[ing]) * disc;
    // kept at the label temperature in the shop (cold counter for meat, fish, eggs)
    const A = (b.age + Math.max(0, hour - G.P.storeOpen) / 24) / L;
    const F = freshOf(G, { kind: "raw", ing, A, everFrozen: false });
    return { i, age: b.age, nsx, hsd, hsdLeft, left, priceUnit: perG * unitG, priceG: perG, disc, A, fresh: F };
  });
  return { ing, cat: d.sheet, sub: d.sub, sku: skuOf(G, ing), buyUnit: sp.buy, unitG, step, base: d.priceG * unitG, change: Math.exp(m.x[ing]) - 1,
    rows, left: rows.reduce((s, r) => s + r.left, 0), open, label: labelZone(G, ing) };
}
/** buy units of one production date (row index; default = freshest row that still has stock). Each pack becomes its own package. */
export function buy(G, ing, units, row = null) {
  if (G.where !== "market") throw new Error("Chưa tới siêu thị.");
  if (!openNow(G)) throw new Error("Siêu thị đã đóng cửa.");
  const s = stall(G, ing); if (!s) throw new Error(`Siêu thị không bán ${ing}.`);
  const r = row === null ? s.rows.find((x) => x.left > 0) : s.rows[row];
  if (!r || r.left <= 0) throw new Error(`${ing} đã hết hàng.`);
  const step = s.step; units = Math.round(units / step) * step;
  if (units <= 0) throw new Error(`Mua ít nhất ${step} ${s.buyUnit}.`);
  if (units > r.left + 1e-9) throw new Error(`Kệ chỉ còn ${fmtN(r.left)} ${s.buyUnit} ${ing} NSX ${dateOf(G, r.nsx)}.`);
  const cost = Math.round(r.priceUnit * units);
  if (cost > G.cash) throw new Error(`Không đủ tiền: cần ${fmtN(cost)}, còn ${fmtN(G.cash)}.`);
  G.cash -= cost; G.stats.spend += cost; G.market.bins[ing][r.i].bought += units;
  const packs = step < 1 ? 1 : Math.round(units); const per = step < 1 ? units * s.unitG : s.unitG;
  const out = [];
  for (let p = 0; p < packs; p++) out.push(addLot(G, { ing, grams: per, cost: cost / packs, zone: "tui", nsx: r.nsx, A: r.A }));
  say(G, `Mua ${fmtN(units, 1)} ${s.buyUnit} ${ing} (NSX ${dateOf(G, r.nsx)}, HSD ${dateOf(G, r.hsd)}): ${fmtN(cost)}.`);
  return out;
}
/** buy units across production dates, freshest first (for a shopping list); returns the packages */
export function buyFresh(G, ing, units) {
  const out = []; let left = units;
  for (const r of stall(G, ing).rows) { if (left <= 1e-9) break; if (r.left <= 0) continue; const u = Math.min(left, r.left); out.push(...buy(G, ing, u, r.i)); left -= u; }
  if (left > 1e-9 && !out.length) throw new Error(`${ing} đã hết hàng.`);
  return out;
}

// ---------------------------------------------------------------- cupboards
export function store(G, lotId, zone) {
  const lot = G.lots.find((l) => l.id === lotId); if (!lot) throw new Error("Không thấy gói hàng.");
  if (G.where !== "home") throw new Error("Về nhà rồi mới cất được.");
  if (!ZONES[zone] || zone === "tui") throw new Error("Chọn chỗ cất.");
  if (lot.zone === zone) return;
  if (zone === "nuoc" && !(lot.ice > 0)) throw new Error("Chỉ ngâm nước để rã đông đồ đang đông.");
  const cap = zoneCap(G, zone);
  if (zoneUse(G, zone) + volumeL(G, lot) > cap + 1e-9) throw new Error(`${ZONES[zone]} không đủ chỗ: còn ${fmtN(cap - zoneUse(G, zone), 1)} lít, gói này cần ${fmtN(volumeL(G, lot), 1)} lít.`);
  if (lot.kind === "dish" && zone === "dong") lot.frozen = true;
  // back into the cold: the danger-zone count stops (USDA counts total time out; it does not reset)
  lot.zone = zone;
}
export function storeMany(G, ids, zone) { let n = 0; for (const id of ids) { store(G, id, zone); n++; } if (n) say(G, `Cất ${n} gói vào ${ZONES[zone]}.`); return n; }
/** what a careful cook does with the counter: perishables in the fridge (freezer if full), the rest in the dry cupboard */
export function autoStore(G) {
  const res = [];
  for (const lot of G.lots.filter((l) => l.zone === "ngoai" && l.kind === "raw")) {
    const want = labelZone(G, lot.ing);
    const order = want === "mat" ? ["mat", "dong"] : ["kho", "mat"];
    let ok = false;
    for (const z of order) { try { store(G, lot.id, z); ok = true; break; } catch { /* full, try next */ } }
    res.push({ lot: lot.id, ing: lot.ing, zone: lot.zone, ok });
  }
  if (res.length) say(G, `Cất tự động ${res.filter((r) => r.ok).length}/${res.length} gói.`);
  return res;
}
/** USDA microwave thawing: fast, edges start to cook, must be cooked right away */
export function thawMicrowave(G, lotId) {
  const lot = G.lots.find((l) => l.id === lotId); if (!lot || !(lot.ice > 0)) throw new Error("Gói này không đông.");
  if (G.where !== "home") throw new Error("Về nhà rồi mới rã đông được.");
  const min = (G.P.microMinPer500g * lot.grams) / 500 * lot.ice;
  advance(G, G.hour + min / 60);
  lot.ice = 0; lot.freezing = false; lot.Tc = G.P.microEndT; lot.zone = "ngoai"; lot.microLoss = (lot.microLoss || 0) + G.P.microLoss;
  say(G, `Rã đông ${lotName(G, lot)} bằng lò vi sóng (${fmtN(min, 0)} phút).`);
  return min;
}
export function discard(G, lotId, reason = "Bỏ") {
  const i = G.lots.findIndex((l) => l.id === lotId); if (i < 0) return;
  const lot = G.lots[i]; const value = lot.kind === "dish" ? lot.costPortion * lot.portions : lot.unitCostG * lot.grams;
  G.stats.waste += value; G.stats.wasteItems.push({ name: lotName(G, lot), value: Math.round(value), reason, cat: lot.kind === "dish" ? "Món đã nấu" : catOf(G, lot.ing) });
  G.lots.splice(i, 1); say(G, `${reason}: ${lotName(G, lot)} (${fmtN(value)}).`);
}
export const lotName = (G, lot) => (lot.kind === "dish" ? `${lot.portions} phần ${lot.name} (đồ thừa)` : `${fmtN(lot.grams)} ${G.data.dm[lot.ing]?.liquid ? "ml" : "g"} ${lot.ing}`);
/** group packages by ingredient category, in the order of the 14 classes */
export function byCategory(G, lots, order) {
  const out = {};
  for (const l of lots) { const c = l.kind === "dish" ? "Món đã nấu" : catOf(G, l.ing); (out[c] ||= []).push(l); }
  const keys = Object.keys(out).sort((a, b) => ((order || []).indexOf(a) + 1 || 99) - ((order || []).indexOf(b) + 1 || 99));
  return keys.map((k) => ({ cat: k, lots: out[k] }));
}
const usableZone = () => true; // bag items count as "on hand" for the shopping list; cooking only happens at home, where the bag is empty
/** stock on hand by ingredient (every package at home counts, spoiled or not: the cook decides) */
export function stockOf(G, ing) { return G.lots.filter((l) => l.kind === "raw" && l.ing === ing && usableZone(l.zone)).reduce((s, l) => s + l.grams, 0); }

// ---------------------------------------------------------------- kitchen
const freeIng = (G, ing) => isWaterCat(G.data.dm[ing]);
/** Batch sizes offered: half or one standard batch (the kitchen model is physical, a tripled pot with standard times is not the same dish). */
export const BATCH_SIZES = [0.5, 1];
/** order the packages of an ingredient would be used in: first to expire first (FEFO) */
const fefo = (G, ing) => G.lots.filter((l) => l.kind === "raw" && l.ing === ing && usableZone(l.zone)).sort((a, b) => daysLeft(G, a) - daysLeft(G, b));
/** what a batch needs and which packages it would take, with their state */
export function planDish(G, dishId, size = 1, script = null) {
  if (!script && !BATCH_SIZES.includes(size)) throw new Error("Cỡ mẻ chỉ là nửa mẻ hoặc một mẻ chuẩn; muốn nhiều hơn thì nấu nhiều mẻ.");
  const sc = script || scaleScript(G.cfg.scripts[dishId], size, G.cfg.spec);
  const k = runScript(G.data, G.cfg, sc, { roleOf: roleMapper(G.data, dishId) });
  const need = Object.entries(k.bought).filter(([ing]) => !freeIng(G, ing)).map(([ing, g]) => {
    let left = g; const use = [];
    for (const lot of fefo(G, ing)) { if (left <= 0) break; const take = Math.min(left, lot.grams); left -= take; use.push({ lot, g: take }); }
    const warn = [];
    if (use.some((u) => u.lot.ice > 0.05)) warn.push("đang đông");
    if (use.some((u) => freshOf(G, u.lot) < G.data.P.thrK)) warn.push("hư hỏng");
    if (use.some((u) => unsafe(G, u.lot))) warn.push("để ngoài quá giờ");
    return { ing, cat: catOf(G, ing), need: g, have: stockOf(G, ing), use, warn };
  });
  return { script: sc, minutes: k.t, need, short: need.filter((x) => x.have < x.need - 0.5) };
}
function refOf(G, dishId) { return ((G._refs ||= {})[dishId] ||= buildRef(G.data, G.cfg, dishId)); }

/** cook a batch from the packages at home: freshness and starting temperature (frozen or not) go into the kitchen; spoiled food raises the risk */
export function cookDish(G, dishId, size = 1, script = null) {
  if (G.phase !== "day") throw new Error("Giờ này không nấu được.");
  if (G.where !== "home") throw new Error("Đang ở siêu thị: về nhà rồi mới nấu.");
  const plan = planDish(G, dishId, size, script);
  if (plan.short.length) throw new Error("Thiếu nguyên liệu: " + plan.short.map((x) => `${x.ing} cần ${fmtN(x.need)} g, còn ${fmtN(x.have)} g`).join("; "));
  let cost = 0; const freshIng = {}, T0Ing = {}, used = []; let okAll = 1;
  for (const { ing, need, use } of plan.need) {
    let wF = 0, wT = 0, wR = 0;
    for (const { lot, g } of use) {
      wF += g * freshOf(G, lot); wT += g * startT(G, lot); wR += g * lotRisk(G, lot);
      lot.grams -= g; cost += g * lot.unitCostG; used.push({ ing, code: lot.code, g, ice: lot.ice, F: freshOf(G, lot) });
    }
    freshIng[ing] = wF / need; T0Ing[ing] = wT / need; okAll *= 1 - wR / need;
  }
  G.lots = G.lots.filter((l) => l.kind !== "raw" || l.grams > 0.5);
  const k = runScript(G.data, G.cfg, plan.script, { roleOf: roleMapper(G.data, dishId), freshIng, T0Ing });
  for (const [ing, g] of Object.entries(k.bought)) if (freeIng(G, ing)) cost += g * (G.data.dm[ing]?.priceG || 0);
  const j = judge(G.data, G.cfg, dishId, k, k.served, refOf(G, dishId));
  const bi = G.burners.indexOf(Math.min(...G.burners));
  const start = Math.max(G.hour, G.burners[bi]), ready = start + k.t / 60;
  G.burners[bi] = ready;
  const dish = G.data.dishes.find((d) => d.id === dishId);
  const b = { id: `B${G.nextId++}`, dishId, name: dish.name, portions: j.bowl.bowls, left: j.total > 0 ? j.bowl.bowls : 0, score: j.total, grade: j.grade,
    reasons: j.reasons, cost: Math.round(cost), costPortion: cost / Math.max(1, j.bowl.bowls), start, ready, price: defaultPrice(G, dish), freshIng, T0Ing, used,
    risk: 1 - okAll, day: G.day, reheated: false };
  G.batches.push(b); G.stats.cooked.push({ id: b.id, name: b.name, portions: b.portions, score: b.score, cost: b.cost, risk: b.risk });
  say(G, `Nấu ${dish.name}: ${b.portions} phần, ${fmtN(b.score, 1)} điểm, xong lúc ${fmtH(ready)} (bếp ${bi + 1})${b.risk > 0.005 ? `, rủi ro người ăn ${fmtN(b.risk * 100, 0)} %` : ""}.`);
  return b;
}
/** default selling price: what regulars pay at a real shop (giá khách quen), else the market price */
export const defaultPrice = (G, dish) => (dish.ref > 0 ? dish.ref : dish.market);
/** heat up leftovers so they can be sold again (USDA: reheat to 74 °C); quality drops a little; spoiled or abused leftovers keep their risk */
export function reheat(G, lotId) {
  const lot = G.lots.find((l) => l.id === lotId && l.kind === "dish"); if (!lot) throw new Error("Không thấy món thừa.");
  const score = Math.max(0, lot.score - G.P.reheatLoss - (lot.frozen ? G.P.frozenDishLoss : 0) - (lot.A >= 1 ? G.P.spoiledDishLoss : 0));
  const risk = 1 - (1 - (lot.risk || 0)) * (1 - lotRisk(G, lot));
  const b = { id: `B${G.nextId++}`, dishId: lot.dishId, name: lot.name, portions: lot.portions, left: lot.portions, score, grade: "", reasons: [], cost: 0,
    costPortion: lot.costPortion, start: G.hour, ready: G.hour + 0.25, price: defaultPrice(G, G.data.dishes.find((d) => d.id === lot.dishId)), day: G.day, reheated: true, risk };
  G.batches.push(b); G.lots = G.lots.filter((l) => l !== lot); say(G, `Hâm nóng ${lot.portions} phần ${lot.name} thừa (${fmtN(score, 1)} điểm).`);
  return b;
}

// ---------------------------------------------------------------- night selling
/** how much a customer type wants a dish (multiplier); based on the dish's audience, group, method and target spiciness */
export function preference(G, type, dish) {
  const C = G.P[type] || {};
  let p = 1;
  if (dish.audience === "Người") p *= C.audHuman ?? 1;
  else if (dish.audience.startsWith("Cả hai")) p *= C.audBoth ?? 1;
  else if (dish.audience === "Ma") p *= C.audGhost ?? 1;
  p *= G.P[`${type}Group`]?.[dish.group] ?? 1;
  p *= G.P[`${type}Method`]?.[dish.method] ?? 1;
  p *= G.P[`${type}Meal`]?.[dish.meal] ?? 1;
  p *= Math.max(0.1, 1 + (C.spicy ?? 0) * (dish.target?.[3] ?? 0));
  return p;
}
function attract(G, dish, score, price) {
  const P = G.data.P;
  const wtp = dish.ref * (P.wtp0 + ((P.wtp1 - P.wtp0) * score) / 100);
  const ps = wtp <= 0 ? 0 : clamp((P.RMAX - price / wtp) / (P.RMAX - P.RMIN), 0, 1);
  const a = Math.pow(score / 100, P.WT / (P.WT + P.WP)) * Math.pow(ps, P.WP / (P.WT + P.WP));
  return { a, wtp };
}
export function scoreAt(G, b, hour) { return Math.max(0, b.score - (G.P.holdLoss?.[G.data.dishes.find((d) => d.id === b.dishId)?.method] ?? G.P.holdLossDefault) * Math.max(0, hour - b.ready)); }
export function setPrice(G, batchId, price) { const b = G.batches.find((x) => x.id === batchId); if (b) b.price = Math.max(G.data.P.STEP, Math.round(price / G.data.P.STEP) * G.data.P.STEP); }

/** Simulate the night customer by customer: arrivals by hour (Poisson), choice by utility, one cook serving in turn, patience, illness, reputation. */
export function runNight(G) {
  if (G.phase !== "day") throw new Error("Đã bán xong đêm nay.");
  if (G.where !== "home") throw new Error("Về nhà rồi mới mở quán.");
  advance(G, Math.max(G.hour, G.P.sellOpen)); G.phase = "sell";
  const r = rng(G.seed, "đêm", G.day);
  const open = G.P.sellOpen, close = G.P.sellClose;
  const arrivals = [];
  for (const type of ["nguoi", "ma"]) {
    const C = G.P[type]; const prof = G.P[`${type}Hours`] || [];
    for (let h = open; h < close; h++) {
      const lam = C.base * (prof[h - open] ?? 0) * Math.pow(G.rep[type], C.repExp ?? 0.7);
      const n = poisson(r, lam);
      for (let i = 0; i < n; i++) arrivals.push({ type, t: h + r() });
    }
  }
  arrivals.sort((a, b) => a.t - b.t);
  const events = []; let serverFree = open;
  const dishOf = (b) => G.data.dishes.find((d) => d.id === b.dishId);
  const baseBatch = (t) => G.batches.find((b) => b.left > 0 && b.ready <= t && dishOf(b).group === "Cơm" && dishOf(b).meal === "Nền tinh bột");
  const S = G.P.sick || {};
  for (const c of arrivals) {
    G.stats.customers[c.type]++;
    const C = G.P[c.type];
    const menu = G.batches.filter((b) => b.ready <= c.t && b.score > 0);
    const purse = Math.exp((G.P.wtpSigma ?? 0) * gauss(r));
    const opts = menu.map((b) => {
      const d = dishOf(b), sc = scoreAt(G, b, c.t), { a, wtp } = attract(G, d, sc, b.price);
      let u = b.price <= wtp * purse ? a * preference(G, c.type, d) : 0;
      if (u <= 0) return { u: 0 };
      if (d.needBase && !baseBatch(c.t)) u *= G.P.noBaseFactor;
      return { b, d, u, sc, wtp, avail: b.left > 0 };
    }).filter((o) => o.u > 0);
    const u0 = C.outside ?? 0.3;
    const w = opts.map((o) => Math.pow(o.u, G.P.choiceExp));
    const W = w.reduce((s, x) => s + x, 0) + Math.pow(u0, G.P.choiceExp);
    let x = r() * W, pick = null;
    for (let i = 0; i < opts.length; i++) { x -= w[i]; if (x <= 0) { pick = opts[i]; break; } }
    if (!pick) { G.stats.notInterested[c.type]++; events.push({ ...c, what: "Không gọi món" }); continue; }
    if (!pick.avail) { G.stats.leftNoDish[c.type]++; G.rep[c.type] = clamp(G.rep[c.type] - G.P.repNoDish, G.P.repMin, G.P.repMax); events.push({ ...c, what: `Muốn ${pick.d.name} nhưng hết` }); continue; }
    const items = [pick];
    if (pick.d.needBase) { const bb = baseBatch(c.t); if (bb) items.push({ b: bb, d: dishOf(bb), sc: scoreAt(G, bb, c.t), u: 1 }); }
    if (c.type === "nguoi" && r() < (C.sideProb ?? 0)) {
      const side = opts.filter((o) => o.avail && o.b !== pick.b && ["Canh", "Rau", "Món kèm đạm"].includes(o.d.meal)).sort((a, b) => b.u - a.u)[0];
      if (side) items.push(side);
    }
    const service = items.reduce((s, o) => s + Math.max(G.P.minServeMin, o.d.assembly || G.P.minServeMin), 0) / 60;
    const start = Math.max(c.t, serverFree), waitMin = (start - c.t) * 60;
    if (waitMin > C.patience) { G.stats.leftWait[c.type]++; G.rep[c.type] = clamp(G.rep[c.type] - G.P.repWait, G.P.repMin, G.P.repMax); events.push({ ...c, what: `Bỏ về sau ${Math.round(waitMin)} phút chờ` }); continue; }
    if (start + service > close) { G.stats.leftWait[c.type]++; events.push({ ...c, what: "Tới lúc đóng quán" }); continue; }
    serverFree = start + service;
    let pay = 0, sat = 0, pOk = 1;
    for (const o of items) {
      if (o.b.left <= 0) continue;
      o.b.left--; pay += o.b.price; G.stats.sold[o.b.id] = (G.stats.sold[o.b.id] || 0) + 1;
      G.stats.cogs += o.b.costPortion; pOk *= 1 - (o.b.risk || 0);
      const wtp = attract(G, o.d, o.sc, o.b.price).wtp;
      sat += clamp((o.sc / 100) * Math.sqrt(wtp / o.b.price), 0, 1.3) / items.length;
    }
    const sick = r() < 1 - pOk;
    let what = `Ăn ${items.map((o) => o.d.name).join(" + ")}`;
    if (sick) {
      G.stats.sick[c.type]++; sat = 0;
      G.rep[c.type] = clamp(G.rep[c.type] - (c.type === "ma" ? S.repMa : S.repNguoi), G.P.repMin, G.P.repMax);
      if (c.type === "nguoi" && S.refund) { G.stats.refund += pay; pay = 0; }
      what += c.type === "ma" ? ", sau đó ma bị trúng độc âm, oán quán" : ", sau đó đau bụng, đòi lại tiền";
    }
    if (c.type === "ma") { G.amTe += pay; G.stats.amTe += pay; } else { G.cash += pay; G.stats.revenue += pay; }
    G.stats.served[c.type]++;
    if (!sick) G.rep[c.type] = clamp(G.rep[c.type] + G.P.repK * (sat - G.P.repSatRef), G.P.repMin, G.P.repMax);
    events.push({ ...c, what, pay, wait: Math.round(waitMin), sat: +sat.toFixed(2), sick });
  }
  G.stats.events = events;
  advance(G, close); G.phase = "close";
  say(G, `Đóng quán lúc ${fmtH(close)}: phục vụ ${G.stats.served.nguoi} khách người, ${G.stats.served.ma} khách ma${G.stats.sick.nguoi + G.stats.sick.ma ? `, ${G.stats.sick.nguoi + G.stats.sick.ma} khách bị ngộ độc` : ""}.`);
  return events;
}

// ---------------------------------------------------------------- closing and summary
/** leftovers go to the fridge, the freezer or the bin; nothing raw is thrown away automatically (the cook decides) */
export function closeShop(G, keep = {}) {
  if (G.phase !== "close") throw new Error("Chưa đóng quán.");
  for (const b of G.batches) {
    if (b.left <= 0) continue;
    const zone = keep[b.id] ?? (b.reheated ? "bo" : "mat");
    const value = b.left * b.costPortion;
    if (zone === "bo") { G.stats.waste += value; G.stats.wasteItems.push({ name: `${b.left} phần ${b.name}`, value: Math.round(value), reason: "Bỏ món thừa", cat: "Món đã nấu" }); continue; }
    const lot = { id: `L${G.nextId++}`, kind: "dish", dishId: b.dishId, name: b.name, portions: b.left, score: b.score, costPortion: b.costPortion, zone, A: 0, frozen: zone === "dong",
      outH: 0, risk: b.risk || 0, code: `MON-${dateOf(G, G.day).replaceAll("/", "")}-${String(G.nextId).padStart(4, "0")}`, nsx: G.day, hsd: G.day + Math.floor(dishShelf(G, zone)) };
    if (zoneUse(G, zone) + volumeL(G, lot) > zoneCap(G, zone)) { G.stats.waste += value; G.stats.wasteItems.push({ name: `${b.left} phần ${b.name}`, value: Math.round(value), reason: "Tủ đầy, bỏ", cat: "Món đã nấu" }); continue; }
    G.lots.push(lot);
  }
  G.batches = [];
  const s = G.stats;
  s.invValue = Math.round(G.lots.reduce((t, l) => t + (l.kind === "dish" ? l.costPortion * l.portions : l.unitCostG * l.grams), 0));
  s.spoiled = G.lots.filter((l) => l.kind === "raw" && freshOf(G, l) < G.data.P.thrK).length;
  s.profit = Math.round(s.revenue - s.cogs - s.waste);
  s.cashEnd = G.cash; s.repEnd = { ...G.rep };
  G.days.push(JSON.parse(JSON.stringify({ ...s, events: undefined })));
  G.phase = "summary";
  return s;
}
/** sleep: the night passes (every package ages one more day where it is), then a new day starts at the wake-up hour */
export function nextDay(G) {
  if (G.phase !== "summary") throw new Error("Tổng kết ngày trước đã.");
  advance(G, 24 + G.P.wakeHour); G.day++; G.hour = G.P.wakeHour; G.phase = "day"; G.where = "home";
  startDay(G); say(G, `Ngày ${G.day} (${dateOf(G, G.day)}).`);
}

// ---------------------------------------------------------------- save / load
export function saveGame(G) { const { data, cfg, _refs, _sku, ...rest } = G; return JSON.stringify(rest); }
export function loadGame(data, cfg, P, json) {
  const G = JSON.parse(json);
  if (G.v !== VERSION) throw new Error("Tệp tiến trình của bản cũ, không dùng được với bản này.");
  return Object.assign(G, { data, cfg, P });
}

// ---------------------------------------------------------------- formatting
export const fmtN = (x, d = 0) => Number(x).toLocaleString("vi-VN", { maximumFractionDigits: d });
export const fmtH = (h) => { const hh = Math.floor(h) % 24, mm = Math.round((h - Math.floor(h)) * 60); return `${String(mm === 60 ? (hh + 1) % 24 : hh).padStart(2, "0")}:${String(mm === 60 ? 0 : mm).padStart(2, "0")}`; };
