// Read the v6 simulation sheets of the workbook (Nhóm nấu, Cách sơ chế, Kịch bản chuẩn, Tham số mô phỏng, DM column Nhóm nấu)
// and turn them into the simulator config. Also applies the workbook's simulation parameters to the engine constants.
import { buildCfg } from "./cfgload.js";
import { PHYS } from "./sim.js";
import { DIM_W, TASTE_SENS, SIM } from "./judge.js";

const KIND = { "Vật thể": "item", "Gia vị": "season", "Dầu mỡ": "oil", "Nước": "water", "Nước có vị": "liquid" };
const str = (v) => (v === null || v === undefined ? "" : String(v).trim());
const num = (v, d = 0) => { if (v === null || v === undefined || v === "") return d; const n = Number(String(v).replace(",", ".")); return isNaN(n) ? d : n; };
const rows = (XLSX, wb, name) => {
  const ws = wb.Sheets[name]; if (!ws) throw new Error(`Thiếu sheet "${name}" (mô hình v6).`);
  return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
};
const list = (v) => String(v).split(";").map((x) => num(x.trim()));

/** Parse one row of "Kịch bản chuẩn" back into an engine action. */
export function rowToAction(code, obj, ing, qty, par) {
  const J = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { throw new Error(`Tham số JSON sai: ${s}`); } };
  switch (code) {
    case "take": return ["take", obj, ing, num(qty)];
    case "prep": { const [op, m] = String(par).split(":"); return m ? ["prep", obj, op, num(m)] : ["prep", obj, op]; }
    case "marinate": return ["marinate", obj, J(par, []), num(qty)];
    case "vessel": return ["vessel", obj, par];
    case "water": return ["water", obj, num(qty)];
    case "add": case "remove": return [code, obj, ing];
    case "season": return ["season", obj, ing, num(qty)];
    case "fire": case "lid": return [code, obj, num(qty)];
    case "cook": return ["cook", num(qty)];
    case "empty": case "discard": return [code, obj];
    case "serve": return ["serve", obj, ing ? String(ing).split(",").map((s) => s.trim()).filter(Boolean) : [], J(par, []), num(qty)];
    default: throw new Error(`Mã hành động không hợp lệ: ${code}`);
  }
}

export function readSimWorkbook(XLSX, wb) {
  // cooking classes
  const classes = [], overLoss = {};
  for (const r of rows(XLSX, wb, "Nhóm nấu").slice(1)) {
    const name = str(r[0]); if (!name || !KIND[str(r[1])]) continue;
    classes.push([name, KIND[str(r[1])], ...r.slice(2, 12).map((x) => num(x)), num(r[13]), str(r[14]), str(r[15])]);
    overLoss[name] = num(r[12], 70);
  }
  // cuts and prep-only operations
  const cuts = [], prepOnly = {};
  for (const r of rows(XLSX, wb, "Cách sơ chế").slice(1)) {
    const op = str(r[0]); if (!op) continue;
    if (str(r[4]) === "Chỉ sơ chế") prepOnly[op] = str(r[5]);
    else if (str(r[4]) === "Cắt") cuts.push([op, num(r[1], 1), num(r[2], 1), num(r[3], 1), str(r[5])]);
  }
  // ingredient -> class (Danh mục NL column U)
  const classOf = {};
  const dm = rows(XLSX, wb, "Danh mục NL");
  const cU = dm[0].findIndex((h) => str(h) === "Nhóm nấu");
  if (cU < 0) throw new Error('Sheet Danh mục NL thiếu cột "Nhóm nấu".');
  for (const r of dm.slice(1)) if (str(r[1])) classOf[str(r[1])] = str(r[cU]) || "Gia vị";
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
  return buildCfg({ classes, overLoss, cuts, prepOnly, classOf, scripts });
}

export function applySimParams(p) {
  for (const [k, v] of Object.entries(p)) {
    if (k in PHYS) PHYS[k] = Array.isArray(PHYS[k]) ? list(v) : num(v);
    else if (k.startsWith("dimW.")) DIM_W[k.slice(5)] = num(v);
    else if (k.startsWith("sens.")) TASTE_SENS[k.slice(5)] = num(v);
    else if (k in SIM) SIM[k] = num(v);
  }
}
