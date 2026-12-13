// Read the v7 simulation sheets of the workbook (Nhóm nấu, Cách sơ chế, Kịch bản chuẩn, Tham số mô phỏng, Đơn vị và quy cách,
// Danh mục NL column "Nhóm nấu") and turn them into the simulator config. Also applies the workbook's parameters to the engine.
import { buildCfg } from "./cfgload.js?v=8.1";
import { PHYS } from "./sim.js?v=8.1";
import { DIM_W, TASTE_SENS, SIM } from "./judge.js?v=8.1";

const KIND = { "Vật thể": "item", "Gia vị": "season", "Dầu mỡ": "oil", "Nước": "water", "Nước có vị": "liquid" };
const str = (v) => (v === null || v === undefined ? "" : String(v).trim());
const num = (v, d = 0) => { if (v === null || v === undefined || v === "") return d; const n = Number(String(v).replace(",", ".")); return isNaN(n) ? d : n; };
const numOrNull = (v) => (v === null || v === undefined || v === "" ? null : num(v, null));
const rows = (XLSX, wb, name) => {
  const ws = wb.Sheets[name]; if (!ws) throw new Error(`Thiếu sheet "${name}" (mô hình v7).`);
  return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
};
const list = (v) => String(v).split(";").map((x) => num(x.trim()));
const J = (s, d) => { if (!s) return d; try { return JSON.parse(s); } catch { throw new Error(`Tham số JSON sai: ${s}`); } };
const ids = (s) => String(s || "").split(",").map((x) => x.trim()).filter(Boolean);

/** Parse one row of "Kịch bản chuẩn" back into an engine action. */
export function rowToAction(code, obj, ing, qty, par) {
  switch (code) {
    case "take": { const e = J(par, {}); const a = ["take", obj, ing, num(qty)]; if (e.fresh != null || e.size != null || e.T0 != null) a.push(e.fresh ?? 100, e.size ?? null, e.T0 ?? null); return a; }
    case "prep": { const [op, m] = String(par).split(":"); return m ? ["prep", obj, op, num(m)] : ["prep", obj, op]; }
    case "marinate": return ["marinate", obj, J(par, []), num(qty)];
    case "mix": return ["mix", obj, ids(par)];
    case "vessel": return ["vessel", obj, par];
    case "water": return ["water", obj, num(qty)];
    case "add": case "remove": return [code, obj, ing];
    case "season": return ["season", obj, ing, num(qty)];
    case "fire": case "lid": case "stir": return [code, obj, num(qty)];
    case "flip": case "empty": case "discard": return [code, obj];
    case "pour": return ["pour", obj, par];
    case "cook": return ["cook", num(qty)];
    case "cookUntil": { const e = J(par, {}); return ["cookUntil", obj, e.cond || "boil", num(qty), num(e.max, 60)]; }
    case "serve": { const b = ids(obj); return ["serve", b.length > 1 ? b : b[0], ids(ing), J(par, []), num(qty, 10)]; }
    default: throw new Error(`Mã hành động không hợp lệ: ${code}`);
  }
}

export function readSimWorkbook(XLSX, wb) {
  // cooking classes: row 1 Vietnamese headers, row 2 keys, data from row 3
  const cr = rows(XLSX, wb, "Nhóm nấu"); const keys = (cr[1] || []).map(str);
  if (!keys.includes("name")) throw new Error('Sheet "Nhóm nấu" thiếu dòng khóa (mô hình v7).');
  const classes = [];
  for (const r of cr.slice(2)) {
    if (!str(r[0]) || !KIND[str(r[1])]) continue;
    const o = {}; keys.forEach((k, j) => { if (k) o[k] = r[j]; });
    o.name = str(o.name); o.kind = KIND[str(o.kind)]; o.model = str(o.model); o.shape = str(o.shape); o.ops = str(o.ops);
    classes.push(o);
  }
  // cuts and prep-only operations
  const cuts = [], prepOnly = {}, prepRule = {};
  for (const r of rows(XLSX, wb, "Cách sơ chế").slice(1)) {
    const op = str(r[0]); if (!op) continue;
    if (str(r[1]) === "Cắt") cuts.push([op, str(r[2]) || "keep", num(r[3]), str(r[4]) || "any", num(r[5]), num(r[6], 1), num(r[7], 1), str(r[8])]);
    else if (str(r[1]) === "Chỉ sơ chế") { prepOnly[op] = str(r[8]); if (str(r[4]) && str(r[4]) !== "any") prepRule[op] = str(r[4]); }
  }
  // ingredient -> class (Danh mục NL column "Nhóm nấu")
  const classOf = {};
  const dm = rows(XLSX, wb, "Danh mục NL");
  const cU = dm[0].findIndex((h) => str(h) === "Nhóm nấu");
  if (cU < 0) throw new Error('Sheet Danh mục NL thiếu cột "Nhóm nấu".');
  for (const r of dm.slice(1)) if (str(r[1])) classOf[str(r[1])] = str(r[cU]) || "Gia vị";
  // units and piece specs
  const spec = {};
  for (const r of rows(XLSX, wb, "Đơn vị và quy cách").slice(1)) {
    const n = str(r[1]); if (!n || !str(r[0])) continue;
    const countUse = num(r[5]) === 1;
    spec[n] = { name: n, buy: str(r[2]), buyQty: num(r[3]), use: str(r[4]), countUse, countUnit: countUse ? str(r[4]) : "",
      avgG: numOrNull(r[6]), minG: numOrNull(r[7]), maxG: numOrNull(r[8]), pieceMaxG: numOrNull(r[9]), yieldE: num(r[10], 1), usePart: num(r[11]) === 1,
      shape: str(r[12]), thickMm: numOrNull(r[13]), collagen: numOrNull(r[14]), tspG: numOrNull(r[15]), k100: numOrNull(r[16]), tag: str(r[17]).slice(0, 1) };
  }
  // reference scripts
  const scripts = {};
  for (const r of rows(XLSX, wb, "Kịch bản chuẩn").slice(1)) {
    const d = str(r[0]); if (!/^M\d+/.test(d)) continue;
    (scripts[d] ||= []).push({ step: num(r[1]), a: rowToAction(str(r[2]), str(r[4]), str(r[5]), r[6], str(r[7])) });
  }
  for (const d of Object.keys(scripts)) scripts[d] = scripts[d].sort((x, y) => x.step - y.step).map((x) => x.a);
  // simulation parameters
  const params = {};
  for (const r of rows(XLSX, wb, "Tham số mô phỏng").slice(4)) { const k = str(r[0]); if (k && r[1] !== null && r[1] !== "") params[k] = r[1]; }
  applySimParams(params);
  return buildCfg({ classes, cuts, prepOnly, prepRule, classOf, scripts, spec });
}

export function applySimParams(p) {
  for (const [k, v] of Object.entries(p)) {
    if (k in PHYS) PHYS[k] = Array.isArray(PHYS[k]) ? list(v) : num(v);
    else if (k.startsWith("dimW.")) DIM_W[k.slice(5)] = num(v);
    else if (k.startsWith("sens.")) TASTE_SENS[k.slice(5)] = num(v);
    else if (k in SIM) SIM[k] = num(v);
  }
}
