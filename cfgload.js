// Build the simulator config object from plain rows (workbook sheets or a JSON dump). Model v7.
const NUMK = ["rho", "cp", "kc", "Tdone", "Tsafe", "holdSafe", "lossMax", "lossT50", "lossW", "colK95", "colEa", "colLevel", "doseK100", "doseZ", "doseTmin",
  "loss", "xfrac", "tauX", "absorb", "tauRel", "brownK", "tolU", "tolO", "overLoss", "imp0"];
export function buildCfg(raw) {
  const classes = {};
  for (const c of raw.classes) {
    const o = { ...c };
    for (const k of NUMK) o[k] = +(c[k] ?? 0) || 0;
    o.unsafe = !!+c.unsafe;
    o.ops = String(c.ops || "").split(",").map((s) => s.trim()).filter(Boolean);
    classes[o.name] = o;
  }
  const cuts = {};
  for (const c of raw.cuts) {
    const [name, shape, sizeMm, state, debone, absorb, release, note] = Array.isArray(c) ? c : [c.name, c.shape, c.sizeMm, c.state, c.debone, c.absorb, c.release, c.note];
    cuts[name] = { name, shape: shape || "keep", sizeMm: +sizeMm || 0, state: state || "any", debone: !!+debone, absorb: +absorb || 1, release: +release || 1, note };
  }
  return { classes, cuts, prepOnly: raw.prepOnly || {}, prepRule: raw.prepRule || {}, classOf: raw.classOf, scripts: raw.scripts, spec: raw.spec || {} };
}
