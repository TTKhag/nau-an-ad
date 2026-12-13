// Convert a SheetJS workbook (the Quán Âm Dương recipe workbook) into the plain data model used by logic.js.
export const TAGS = ["Ngọt", "Mặn", "Chua", "Cay", "Đắng", "Béo", "Umami", "Thơm", "Nồng/Tanh"];

const col = (s) => { let n = 0; for (const ch of s) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
const num = (v, d = 0) => (v === null || v === undefined || v === "" || isNaN(Number(v)) ? d : Number(v));
const str = (v) => (v === null || v === undefined ? "" : String(v).trim());

function rowsOf(XLSX, wb, name, required = true) {
  const ws = wb.Sheets[name];
  if (!ws) { if (required) throw new Error(`Thiếu sheet "${name}" trong file.`); return null; }
  return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
}

const PARAM_LABELS = {
  W: "Hệ số điểm trừ nguyên liệu thêm", CAPN: "Trần tổng điểm trừ", CAPP: "Trần tổng điểm cộng",
  DEFC: "Điểm tương thích mặc định (nguyên liệu không có trong bảng)", DEFR: "Liều tham chiếu mặc định mỗi phần (g/ml)",
  FLOOR: "Sàn hệ số tương thích", POT: "Số phần tối đa của một nồi", FATAL: "Ngưỡng quan trọng gây Không ăn được", LAMBDA: "Độ khắt khe",
  WT: "Trọng số độ ngon trong độ hút khách", WP: "Trọng số giá trong độ hút khách", MULT: "Hệ số giá thị trường", STEP: "Bước làm tròn giá",
  RMIN: "Tỉ lệ giá bán / giá khách sẵn sàng trả: hút khách tối đa", RMAX: "Tỉ lệ giá bán / giá khách sẵn sàng trả: hết hút khách",
  alpha: "Tỉ trọng điểm định lượng trong điểm nền", lamv: "Độ khắt khe của điểm vị", worst: "Tỉ trọng của vị lệch nặng nhất trong điểm vị",
  phi: "Hệ số ngưỡng cảm nhận φ", overMax: "Dư gấp bao nhiêu lần cận trên thì điểm vị = 0", underMax: "Thiếu còn bao nhiêu phần cận dưới thì điểm vị = 0",
  kappa: "Hệ số giảm khi quá liều nguyên liệu thêm (κ)", tauA: "Thời gian thấm vị τ (phút)", Tevap: "Nhiệt độ bắt đầu bay hơi đáng kể (°C)",
  Text: "Nhiệt độ bắt đầu chiết xuất (°C)", dryMin: "Nước còn lại tối thiểu so với chuẩn trước khi cạn cháy", burn: "Hệ số vị đắng khi cháy",
  aromaCap: "Mất thơm tối đa do thiếu nhiệt ở bước tạo hương", dilLim: "Giới hạn pha loãng để chữa vị dư",
  zf: "Ngưỡng lệch (số lần dung sai) gây lỗi không phục vụ", thrT: "Độ tươi: ngưỡng Tươi", thrG: "Độ tươi: ngưỡng Giảm tươi",
  thrK: "Độ tươi: ngưỡng Kém tươi (dưới là Hết hạn)", decay: "Độ tươi còn lại đúng tại hạn dùng (tỉ lệ)",
  wtp0: "Giá khách sẵn sàng trả khi điểm 0 (x giá khách quen)", wtp1: "Giá khách sẵn sàng trả khi điểm 100 (x giá khách quen)",
  traffic: "Lượng khách quan tâm món mỗi đêm (mặc định)", disc: "Giảm giá combo so với tổng giá từng món",
};

function parseParams(rows) {
  const byLabel = new Map();
  rows.forEach((r) => { if (r && str(r[0])) byLabel.set(str(r[0]), r[1]); });
  const P = {};
  for (const [k, lab] of Object.entries(PARAM_LABELS)) {
    if (!byLabel.has(lab)) throw new Error(`Sheet Tham số thiếu dòng "${lab}".`);
    P[k] = num(byLabel.get(lab));
  }
  // tables located by their header row
  const findHeader = (first, second, from = 0) => rows.findIndex((r, i) => i >= from && r && str(r[0]) === first && str(r[1]).startsWith(second));
  const hb = findHeader("Hạng", "Lệch khi thiếu");
  if (hb < 0) throw new Error("Sheet Tham số thiếu bảng bậc điểm vai trò.");
  P.bands = [];
  for (let i = hb + 1; rows[i] && str(rows[i][0]); i++) P.bands.push({ lab: str(rows[i][0]), below: num(rows[i][1]), above: num(rows[i][2]), pts: num(rows[i][3]) });
  const hd = findHeader("Hạng", "Điểm từ");
  P.dbands = [];
  for (let i = hd + 1; rows[i] && str(rows[i][0]); i++) P.dbands.push({ lab: str(rows[i][0]), min: num(rows[i][1]) });
  const hw = findHeader("Mức vị mục tiêu (0-5)", "Cận dưới");
  P.win = {};
  for (let i = hw + 1; rows[i] && rows[i][0] !== null && rows[i][0] !== ""; i++) P.win[num(rows[i][0])] = { lo: num(rows[i][1]), hi: num(rows[i][2]), w: num(rows[i][3]) };
  const hs = findHeader("Mức lỗi", "Trừ mỗi");
  P.sev = {};
  for (let i = hs + 1; rows[i] && str(rows[i][0]); i++) P.sev[str(rows[i][0])] = { rate: num(rows[i][1]), cap: num(rows[i][2]) };
  const ht = findHeader("Vị", "Cường độ tối thiểu");
  P.minThr = {};
  for (let i = ht + 1; rows[i] && TAGS.includes(str(rows[i][0])); i++) P.minThr[str(rows[i][0])] = num(rows[i][1]);
  return P;
}

export function parseWorkbook(XLSX, wb, fileName = "") {
  const P = parseParams(rowsOf(XLSX, wb, "Tham số"));
  // ---- ingredient master
  const dm = {};
  rowsOf(XLSX, wb, "Danh mục NL").slice(1).forEach((r) => {
    const name = str(r[col("B")]); if (!name) return;
    dm[name] = {
      code: str(r[col("A")]), name, sheet: str(r[col("C")]), group: str(r[col("D")]), pot: num(r[col("E")]),
      flav: TAGS.map((_, i) => num(r[col("F") + i])), lRoom: num(r[col("O")]), lFridge: num(r[col("P")]), lFreeze: num(r[col("Q")]),
      liq: num(r[col("R")]), priceG: num(r[col("S")]),
    };
  });
  // category and sub-group, rarity (Danh mục NL columns found by header, written from the category sheets)
  const dmRows = rowsOf(XLSX, wb, "Danh mục NL"); const dh = (dmRows[0] || []).map(str);
  const cSub = dh.indexOf("Nhóm con"), cRar = dh.indexOf("Độ hiếm (1-5)");
  const rarity = {};
  for (const r of dmRows.slice(1)) { const n = str(r[1]); if (!dm[n]) continue; dm[n].sub = cSub >= 0 ? str(r[cSub]) : ""; rarity[n] = cRar >= 0 ? num(r[cRar], 1) : 1; }
  const prices = {};
  rowsOf(XLSX, wb, "Bảng giá").slice(1).forEach((r) => { const n = str(r[1]); if (n) prices[n] = { unit: str(r[3]), price: num(r[4]), perG: num(r[5]) }; });
  for (const [n, p] of Object.entries(prices)) if (dm[n] && !dm[n].priceG) dm[n].priceG = p.perG || p.price / 1000;
  for (const [n, p] of Object.entries(prices)) if (dm[n]) dm[n].liquid = p.unit === "lít";
  const groups = {};
  rowsOf(XLSX, wb, "Độ tươi").slice(1).forEach((r) => {
    const n = str(r[0]); if (!n || !r[1] && r[1] !== 0) return;
    groups[n] = { beta: num(r[1], 1), freezable: str(r[2]) === "Có", freezeDays: num(r[3]), freezeCap: num(r[4], 100), a: num(r[5]), h: num(r[6]), g: num(r[7]), k: num(r[8]), tau: num(r[9], 240), basis: str(r[10]) };
  });
  // ---- dishes
  const dishes = [];
  rowsOf(XLSX, wb, "Món ăn").slice(1).forEach((r) => {
    const id = str(r[0]); if (!/^M\d+/.test(id)) return;
    dishes.push({
      id, name: str(r[1]), other: str(r[2]), group: str(r[3]), method: str(r[5]), difficulty: num(r[6]), batch: num(r[7], 10),
      kind: str(r[8]), prep: str(r[9]), assembly: num(r[12]), audience: str(r[13]), region: str(r[4]), desc: str(r[14]), target: TAGS.map((_, i) => num(r[15 + i])),
      cost: num(r[col("Z")]), market: num(r[col("AA")]), meal: str(r[col("AB")]), protein: str(r[col("AC")]),
      needBase: str(r[col("AD")]) === "Có", absorb: num(r[col("AE")]) === 1, ref: num(r[col("AF")]), liqCarrier: num(r[col("AG")]) === 1,
    });
  });
  const ids = new Set(dishes.map((d) => d.id));
  // ---- recipe lines
  const recipe = [];
  rowsOf(XLSX, wb, "Công thức").slice(1).forEach((r) => {
    const dish = str(r[0]); if (!ids.has(dish) || !str(r[2])) return;
    const d = dishes.find((x) => x.id === dish);
    recipe.push({ dish, ing: str(r[2]), kind: str(r[4]), qty: num(r[5]), unit: str(r[6]), step: num(r[7]), timing: str(r[8]),
      pp: num(r[9], num(r[5]) / (d.batch || 10)), role: str(r[13]), note: str(r[14]) });
  });
  // ---- steps
  const steps = {};
  rowsOf(XLSX, wb, "Các bước nấu").slice(1).forEach((r) => {
    const dish = str(r[0]); if (!ids.has(dish)) return;
    const blank = (v) => v === null || v === "";
    (steps[dish] ||= []).push({
      k: num(r[2]), name: str(r[3]), method: str(r[4]), fire: str(r[5]), temp: blank(r[6]) ? null : num(r[6]), tolT: num(r[7]), time: num(r[8]), tolM: num(r[9]),
      desc: str(r[10]), over: str(r[11]), under: str(r[12]), stage: str(r[13]), type: str(r[15]), evap: num(r[16]), sevU: str(r[17]), sevO: str(r[18]),
    });
  });
  Object.values(steps).forEach((a) => a.sort((x, y) => x.k - y.k));
  // ---- tasting checkpoints
  const tastes = {};
  rowsOf(XLSX, wb, "Mốc nếm").slice(1).forEach((r) => {
    const dish = str(r[0]); if (!ids.has(dish)) return;
    (tastes[dish] ||= []).push({ step: num(r[2]), time: str(r[3]), text: str(r[4]), expected: str(r[5]), fixUp: str(r[6]), fixDown: str(r[7]), note: str(r[8]), tag: str(r[10]) || "Mặn" });
  });
  // ---- roles
  const roles = {};
  rowsOf(XLSX, wb, "Vai trò món").slice(1).forEach((r) => {
    const dish = str(r[0]); if (!ids.has(dish) || !str(r[2])) return;
    (roles[dish] ||= []).push({ role: str(r[2]), type: str(r[3]), imp: num(r[4]), sens: num(r[5], 1), unit: str(r[6]), std: num(r[7]), min: num(r[8]),
      stdIngs: str(r[18]), chia: str(r[20]) || "Nồi", carrier: num(r[21]) === 1, func: str(r[22]) });
  });
  // fill std per portion if cache missing
  for (const [dish, list] of Object.entries(roles)) for (const ro of list) if (!ro.std) ro.std = recipe.filter((l) => l.dish === dish && l.role === ro.role).reduce((s, l) => s + l.pp, 0);
  const funcs = {};
  rowsOf(XLSX, wb, "Nhóm chức năng").slice(1).forEach((r) => { if (str(r[0]) && r[1] !== null) funcs[str(r[0])] = { u: num(r[1], 1), o: num(r[2], 1), desc: str(r[3]) }; });
  // ---- compatibility
  const compat = {};
  rowsOf(XLSX, wb, "Tương thích").slice(1).forEach((r) => {
    const dish = str(r[0]), ing = str(r[1]); if (!ids.has(dish) || !ing) return;
    compat[`${dish}|${ing}`] = { dish, ing, role: str(r[2]), score: num(r[3]), ref: r[4] === null ? null : num(r[4]), kind: str(r[5]), conv: num(r[7], 1) || 1 };
  });
  // ---- flavour profile
  const hsv = {};
  rowsOf(XLSX, wb, "Hồ sơ vị món").slice(1).forEach((r) => {
    const dish = str(r[0]), tag = str(r[2]); if (!ids.has(dish) || !TAGS.includes(tag)) return;
    hsv[`${dish}|${tag}`] = { v: num(r[3]), Ts: num(r[5]), f: num(r[6]), lo: num(r[7]), hi: num(r[8], 9), w: num(r[9], 1), fix: str(r[10]), strength: num(r[11]) };
  });
  // recompute standard intensity and threshold (robust if the cache is stale)
  for (const d of dishes) {
    const Ts = TAGS.map((_, i) => recipe.filter((l) => l.dish === d.id).reduce((s, l) => { const g = dm[l.ing]; return s + (g ? l.pp * g.pot * g.flav[i] : 0); }, 0));
    const avg = Ts.reduce((a, b) => a + b, 0) / 9;
    TAGS.forEach((t, i) => {
      const h = (hsv[`${d.id}|${t}`] ||= { v: d.target[i], lo: P.win[d.target[i]]?.lo ?? 0, hi: P.win[d.target[i]]?.hi ?? 1.5, w: P.win[d.target[i]]?.w ?? 1, fix: "", strength: 0 });
      h.Ts = Ts[i]; h.f = Math.max(P.phi * avg, P.minThr[t] ?? 0);
      if (h.fix && dm[h.fix]) h.strength = dm[h.fix].pot * dm[h.fix].flav[i];
    });
  }
  // ---- interaction matrix (rows = source, cols = target)
  const it = rowsOf(XLSX, wb, "Tương tác vị");
  const inter = TAGS.map((_, u) => TAGS.map((__, t) => num(it[2 + u]?.[1 + t])));
  // ---- lots
  const kr = rowsOf(XLSX, wb, "Kho nguyên liệu", false) || [];
  const today = num(kr[1]?.[1], 0);
  const lots = kr.slice(4).filter((r) => r && str(r[0]) && str(r[1])).map((r) => ({
    id: str(r[0]), ing: str(r[1]), qty: num(r[2]), unit: str(r[3]), dayIn: num(r[4]), hoursOut: num(r[5]), mode: str(r[6]) || "Tủ lạnh",
  }));
  return { meta: { file: fileName, loadedAt: new Date().toISOString() }, P, dm, rarity, groups, dishes, recipe, steps, tastes, roles, funcs, compat, hsv, inter, lots, today };
}
