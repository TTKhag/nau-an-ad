// Build the simulator config object from plain rows (from the workbook sheets or cfg6.json).
export function buildCfg(raw) {
  const classes = {};
  for (const c of raw.classes) {
    const [name, kind, cookReq, unsafe, loss, xfrac, tauX, absorb, tauRel, brownK, tolU, tolO, imp0, ops, desc] = c;
    classes[name] = { name, kind, cookReq: +cookReq, unsafe: !!+unsafe, loss: +loss, xfrac: +xfrac, tauX: +tauX, absorb: +absorb, tauRel: +tauRel,
      brownK: +brownK, tolU: +tolU, tolO: +tolO, imp0: +imp0, overLoss: raw.overLoss?.[name] ?? 70, ops: String(ops || "").split(",").map((s) => s.trim()).filter(Boolean), desc };
  }
  const cuts = {};
  for (const [name, cook, absorb, release, note] of raw.cuts) cuts[name] = { name, cook: +cook, absorb: +absorb, release: +release, note };
  return { classes, cuts, prepOnly: raw.prepOnly || {}, classOf: raw.classOf, scripts: raw.scripts };
}
