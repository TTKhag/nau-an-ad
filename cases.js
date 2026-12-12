// Deviation test cases (model v6): each case edits one thing in a reference script.
// "expect" is the score range a real cook would give the result. Shared by the Node runner and the web page.
import { buildRef, judge, roleMapper } from "./judge.js";
import { runScript } from "./sim.js";

export function buildCases(cfg) {
  const out = [];
  const T = (d, name, expect, s, fresh) => out.push({ d, name, expect, script: s, fresh });
  const S = (d) => cfg.scripts[d].map((a) => JSON.parse(JSON.stringify(a)));
  // script helpers
  const idx = (s, pred) => s.findIndex(pred);
  const setQty = (s, alias, q) => { s.forEach((a) => { if (a[0] === "take" && a[1] === alias) a[3] = q; }); return s; };
  const setSeason = (s, ing, q) => { const i = idx(s, (a) => a[0] === "season" && a[2] === ing); if (q === null) s.splice(i, 1); else s[i][3] = q; return s; };
  const setWater = (s, v, q) => { const i = idx(s, (a) => a[0] === "water" && a[1] === v); s[i][2] = q; return s; };
  const dropAlias = (s, alias) => s.filter((a) => !(a.includes(alias) && ["take", "prep", "add", "remove", "discard", "marinate"].includes(a[0]))).map((a) => a[0] === "serve" ? [a[0], a[1], a[2].filter((x) => x !== alias), a[3], a[4]] : a);
  const setSprinkle = (s, ing, q) => s.map((a) => a[0] === "serve" ? [a[0], a[1], a[2], q === null ? a[3].filter((x) => x[0] !== ing) : a[3].map((x) => x[0] === ing ? [ing, q] : x), a[4]] : a);
  const nthCook = (s, n, m) => { let c = 0; for (const a of s) if (a[0] === "cook" && ++c === n) a[1] = m; return s; };
  const cookAfter = (s, pred, m) => { const i = idx(s, pred); for (let j = i + 1; j < s.length; j++) if (s[j][0] === "cook") { s[j][1] = m; break; } return s; };
  const insertAfter = (s, pred, acts) => { const i = idx(s, pred); s.splice(i + 1, 0, ...acts); return s; };
  const remove = (s, pred) => s.filter((a) => !pred(a));
  const ga = (a) => a[0] === "remove" && a[2] === "ga";
  // ---------------- Cháo gà
  T("M02", "Chuẩn", [100, 100], S("M02"));
  T("M02", "Thiếu tiêu", [97, 100], setSprinkle(S("M02"), "Tiêu trắng", null));
  T("M02", "Thiếu rau răm", [94, 99.5], dropAlias(S("M02"), "rr"));
  T("M02", "Thiếu tiêu và rau răm", [93, 99], dropAlias(setSprinkle(S("M02"), "Tiêu trắng", null), "rr"));
  T("M02", "Thiếu tiêu, rau răm, hành lá", [88, 96], dropAlias(dropAlias(setSprinkle(S("M02"), "Tiêu trắng", null), "rr"), "hl"));
  T("M02", "Gà giảm 25% (10 bát)", [85, 95], setQty(S("M02"), "ga", 900));
  T("M02", "Gà giảm 50% (10 bát)", [70, 86], setQty(S("M02"), "ga", 600));
  T("M02", "Không có gà", [25, 55], dropAlias(S("M02"), "ga"));
  T("M02", "Gà gấp đôi", [96, 100], setQty(S("M02"), "ga", 2400));
  T("M02", "600 g gạo + 600 ml nước + 1200 g gà (số bát tự tính)", [0, 35], setWater(S("M02"), "N1", 600).map((a) => a[0] === "serve" ? [...a.slice(0, 4), 0] : a));
  T("M02", "600 g gạo + 600 ml nước + 1200 g gà, gia vị nêm theo 600 ml (số bát tự tính)", [0, 35], setWater(S("M02"), "N1", 600).map((a) => a[0] === "season" ? [a[0], a[1], a[2], +(a[3] * 0.1).toFixed(1)] : a[0] === "serve" ? [...a.slice(0, 4), 0] : a));
  T("M02", "Nước gấp rưỡi (9 lít)", [60, 85], setWater(S("M02"), "N1", 9000));
  T("M02", "Nước 4,5 lít (ít hơn 25%)", [80, 95], setWater(S("M02"), "N1", 4500));
  T("M02", "Gạo gấp đôi", [65, 85], setQty(S("M02"), "gao", 1200));
  T("M02", "Luộc gà 50 phút (gấp đôi)", [80, 94], cookAfter(S("M02"), (a) => a[0] === "fire" && a[1] === "N1" && a[2] === 1, 50));
  T("M02", "Luộc gà 8 phút (chưa chín)", [0, 0], cookAfter(S("M02"), (a) => a[0] === "fire" && a[1] === "N1" && a[2] === 1, 8).map((a) => a[0] === "prep" && a[2] === "Xé" ? ["prep", "ga", "Chặt miếng"] : a));
  T("M02", "Hầm cháo 20 phút thay vì 45", [82, 95], nthCook(S("M02"), 4, 20));
  T("M02", "Hầm cháo 90 phút", [85, 99], nthCook(S("M02"), 4, 90));
  T("M02", "Lửa lớn suốt lúc hầm cháo", [75, 92], (() => { const s = S("M02"); let c = 0; s.forEach((a, i) => { if (a[0] === "fire" && a[1] === "N1" && a[2] === 1 && ++c === 2) a[2] = 4; }); return s; })());
  T("M02", "Gạo không vo", [95, 100], remove(S("M02"), (a) => a[0] === "prep" && a[2] === "Vo"));
  T("M02", "Muối gấp đôi", [65, 85], setSeason(S("M02"), "Muối", 40));
  T("M02", "Quên muối (vẫn có nước mắm)", [75, 93], setSeason(S("M02"), "Muối", null));
  T("M02", "Quên cả muối và nước mắm", [30, 70], setSeason(setSeason(S("M02"), "Muối", null), "Nước mắm", null));
  T("M02", "Chỉ nêm muối (quên nước mắm và bột ngọt)", [35, 65], setSeason(setSeason(S("M02"), "Nước mắm", null), "Bột ngọt", null));
  T("M02", "Thêm 50 ml chanh vào nồi", [50, 85], insertAfter(S("M02"), (a) => a[0] === "season" && a[2] === "Bột ngọt", [["season", "N1", "Chanh", 50]]));
  T("M02", "Không luộc gà riêng: chặt gà nấu thẳng cùng cháo", [72, 92], (() => {
    let s = S("M02"); s = s.filter((a) => !((a[0] === "add" && a[2] === "ga") || ga(a) || (a[0] === "prep" && a[1] === "ga" && a[2] === "Xé")));
    s = insertAfter(s, (a) => a[0] === "prep" && a[1] === "ga", [["prep", "ga", "Chặt miếng"]]);
    s = insertAfter(s, (a) => a[0] === "add" && a[2] === "gao", [["add", "N1", "ga"]]);
    return s.map((a) => a[0] === "serve" ? [a[0], a[1], a[2].filter((x) => x !== "ga"), a[3], a[4]] : a); })());
  T("M02", "Rang gạo trước khi nấu (hạt rõ)", [82, 99], insertAfter(S("M02"), (a) => a[0] === "prep" && a[2] === "Ngâm",
    [["prep", "gao", "Vo"], ["vessel", "C9", "Chảo"], ["add", "C9", "gao"], ["fire", "C9", 2], ["cook", 6], ["remove", "C9", "gao"], ["fire", "C9", 0]]));
  T("M02", "Luộc xong xé gà rồi chiên giòn", [78, 95], insertAfter(S("M02"), (a) => a[0] === "prep" && a[2] === "Xé",
    [["vessel", "C9", "Chảo"], ["season", "C9", "Dầu ăn", 100], ["fire", "C9", 4], ["cook", 1], ["add", "C9", "ga"], ["cook", 5], ["remove", "C9", "ga"], ["fire", "C9", 0]]));
  T("M02", "Gà để tủ lạnh 2 ngày (độ tươi 65)", [70, 90], S("M02"), { ga: 65 });
  T("M02", "Gà hết hạn (độ tươi 35)", [0, 0], S("M02"), { ga: 35 });
  // ---------------- Phở bò
  T("M08", "Chuẩn", [100, 100], S("M08"));
  T("M08", "Thiếu húng quế và ngò", [94, 99.5], dropAlias(dropAlias(S("M08"), "hq"), "ngo"));
  T("M08", "Không chần xương", [80, 95], remove(S("M08"), (a) => (a[0] === "add" && a[1] === "N0" && a[2] === "xuong") || (a[0] === "remove" && a[1] === "N0" && a[2] === "xuong")));
  T("M08", "Ninh 60 phút thay vì 150 (90 phút cuối còn 0)", [60, 88], nthCook(S("M08"), 7, 0));
  T("M08", "Ninh sôi bùng lửa lớn 150 phút, không thêm nước", [0, 45], (() => { const s = S("M08"); s.forEach((a) => { if (a[0] === "fire" && a[1] === "N1" && a[2] === 1) a[2] = 4; }); return s; })());
  T("M08", "Không nướng hành gừng", [95, 99.5], remove(S("M08"), (a) => a[0] === "add" && a[1] === "G1" || a[0] === "remove" && a[1] === "G1"));
  T("M08", "Không rang gia vị", [97, 100], remove(S("M08"), (a) => (a[0] === "add" || a[0] === "remove") && a[1] === "C1"));
  T("M08", "Chanh gấp 4", [55, 85], setSprinkle(S("M08"), "Chanh", 272));
  T("M08", "Thiếu bánh phở (400 g)", [55, 85], setQty(S("M08"), "bp", 400));
  T("M08", "Thịt bò giảm 50%", [72, 88], setQty(setQty(S("M08"), "than", 200), "bap", 200));
  T("M08", "Mắm tôm 20 ml vào nồi", [40, 85], insertAfter(S("M08"), (a) => a[0] === "season" && a[2] === "Bột ngọt", [["season", "N1", "Mắm tôm", 20]]));
  T("M08", "Muối gấp đôi", [50, 85], setSeason(S("M08"), "Muối", 62));
  // ---------------- Thịt kho trứng
  T("M04", "Chuẩn", [100, 100], S("M04"));
  T("M04", "Đường gấp đôi", [60, 88], setSeason(S("M04"), "Đường cát", 210));
  T("M04", "Kho 150 phút thay vì 50", [75, 93], cookAfter(S("M04"), (a) => a[0] === "fire" && a[1] === "N1" && a[2] === 1, 150));
  T("M04", "Thắng đường lửa lớn 8 phút", [0, 30], (() => { const s = S("M04"); const i = s.findIndex((a) => a[0] === "fire" && a[1] === "N1" && a[2] === 3); s[i][2] = 4; s[i + 1][1] = 8; return s; })());
  T("M04", "Không chần thịt", [85, 98], remove(S("M04"), (a) => (a[0] === "add" || a[0] === "remove") && a[1] === "N0" && a[2] === "thit"));
  // ---------------- Cơm
  T("M01", "Chuẩn", [100, 100], S("M01"));
  T("M01", "Nước gấp 1,5", [55, 85], setWater(S("M01"), "N1", 3500));
  T("M01", "Nước 0,7 lần", [40, 80], setWater(S("M01"), "N1", 1630));
  T("M01", "Lửa lớn suốt 30 phút", [0, 60], (() => { const s = S("M01"); s.forEach((a) => { if (a[0] === "fire" && a[1] === "N1") a[2] = 4; }); return s; })());
  // ---------------- Canh chua
  T("M13", "Chuẩn", [100, 100], S("M13"));
  T("M13", "Không làm sạch cá", [85, 97], remove(S("M13"), (a) => a[0] === "prep" && a[2] === "Làm sạch"));
  T("M13", "Nấu cá 20 phút", [70, 92], nthCook(S("M13"), 5, 20));
  T("M13", "Quên me", [30, 75], setSeason(S("M13"), "Me", null));
  // ---------------- Các món khác
  const fireAfter = (s, v, lvl, n = 1) => { let c = 0; return s.findIndex((a) => a[0] === "fire" && a[1] === v && a[2] === lvl && ++c === n); };
  const setCookAt = (s, i, m) => { for (let j = i + 1; j < s.length; j++) if (s[j][0] === "cook") { s[j][1] = m; break; } return s; };
  T("M03", "Chuẩn", [100, 100], S("M03"));
  T("M03", "Quên nước tương", [20, 45], setSeason(S("M03"), "Nước tương (xì dầu)", null));
  T("M03", "Kho 45 phút thay vì 90", [75, 92], (() => { const s = S("M03"); return setCookAt(s, s.findIndex((a) => a[0] === "lid" && a[1] === "N1" && a[2] === 1), 45); })());
  T("M03", "Thịt giảm 30%", [78, 92], setQty(S("M03"), "thit", 910));
  T("M05", "Chuẩn", [100, 100], S("M05"));
  T("M05", "Cá không ướp: nêm nước mắm, tiêu thẳng vào nồi", [85, 100], insertAfter(S("M05").filter((a) => a[0] !== "marinate"), (a) => a[0] === "add" && a[2] === "ca", [["season", "N1", "Nước mắm", 107], ["season", "N1", "Tiêu đen", 5.3]]));
  T("M05", "Kho 60 phút thay vì 25", [70, 90], (() => { const s = S("M05"); return setCookAt(s, fireAfter(s, "N1", 1), 60); })());
  T("M06", "Chuẩn", [100, 100], S("M06"));
  T("M06", "Thiếu húng quế", [85, 97], dropAlias(S("M06"), "hq"));
  T("M06", "Om 40 phút thay vì 17", [75, 92], (() => { const s = S("M06"); return setCookAt(s, s.findIndex((a) => a[0] === "lid" && a[2] === 1), 40); })());
  T("M07", "Chuẩn", [100, 100], S("M07"));
  T("M07", "Hầm 30 phút thay vì 75 (bò dai)", [60, 85], (() => { const s = S("M07"); return setCookAt(s, fireAfter(s, "N1", 1), 30); })());
  T("M07", "Quên bột cà ri khi ướp", [75, 95], S("M07").map((a) => a[0] === "marinate" ? [a[0], a[1], a[2].filter((x) => x[0] !== "Bột cà ri"), a[3]] : a));
  T("M09", "Chuẩn", [100, 100], S("M09"));
  T("M09", "Chần mì 3 phút (nát)", [70, 90], (() => { const s = S("M09"); const i = s.findIndex((a) => a[0] === "add" && a[2] === "mi"); s[i + 1][1] = 3; return s; })());
  T("M09", "Không có xá xíu", [20, 45], dropAlias(S("M09"), "xx"));
  T("M10", "Chuẩn", [100, 100], S("M10"));
  T("M10", "Luộc gà 50 phút", [75, 92], (() => { const s = S("M10"); return setCookAt(s, fireAfter(s, "N1", 2), 50); })());
  T("M10", "Quên muối tiêu chanh chấm", [70, 92], S("M10").map((a) => a[0] === "serve" ? [a[0], a[1], a[2], [], a[4]] : a));
  T("M11", "Chuẩn", [100, 100], S("M11"));
  T("M11", "Xào 8 phút (rau nhũn)", [55, 85], (() => { const s = S("M11"); const i = s.findIndex((a) => a[0] === "season" && a[2] === "Bột ngọt"); s[i + 1][1] = 8; return s; })());
  T("M12", "Chuẩn", [100, 100], S("M12"));
  T("M12", "Luộc rau 10 phút", [50, 82], (() => { const s = S("M12"); const i = s.findIndex((a) => a[0] === "add" && a[2] === "rau"); s[i + 1][1] = 10; return s; })());
  T("M14", "Chuẩn", [100, 100], S("M14"));
  T("M14", "Chiên lửa lớn 8 phút (cháy)", [0, 50], (() => { const s = S("M14"); const i = fireAfter(s, "C1", 2); s[i][2] = 4; s[i + 1][1] = 8; return s; })());
  T("M14", "Chiên lửa nhỏ 1,5 phút (chưa chín)", [50, 85], (() => { const s = S("M14"); const i = fireAfter(s, "C1", 2); s[i + 1][1] = 1.5; return s; })());
  return out;
}

/** Run all cases; returns one result row per case (errors become rows with an error message). */
export function runCases(data, cfg, cases = buildCases(cfg)) {
  const refs = {};
  const R = (d) => (refs[d] ||= buildRef(data, cfg, d));
  return cases.map((c) => {
    try {
      const k = runScript(data, cfg, c.script, { roleOf: roleMapper(data, c.d), fresh: c.fresh });
      const j = judge(data, cfg, c.d, k, k.served, R(c.d));
      const [lo, hi] = c.expect;
      return { d: c.d, name: c.name, expect: c.expect, total: j.total, grade: j.grade, ok: j.total >= lo && j.total <= hi, bowls: j.bowl.bowls,
        S: Object.fromEntries(Object.entries(j.S).map(([k2, v]) => [k2, +v.toFixed(1)])), reasons: j.reasons.join(" "),
        top: j.notes.slice(0, 3).map((n) => `${n.text} (-${n.loss.toFixed(1)})`).join("; "), cost: Math.round(j.business.costPortion) };
    } catch (e) { return { d: c.d, name: c.name, expect: c.expect, error: e.message, ok: false, total: null, grade: "Lỗi", S: {}, reasons: "", top: e.message, bowls: 0, cost: 0 }; }
  });
}
