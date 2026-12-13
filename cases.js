// Deviation test cases (model v7): each case edits one thing in a reference script ("Kịch bản chuẩn").
// "expect" is the score range a real cook would give the result. Shared by the Node runner and the web page.
// Countable ingredients are taken by count (quả, con, củ...), so quantity edits are in those units.
import { buildRef, judge, roleMapper } from "./judge.js?v=8.0";
import { runScript } from "./sim.js?v=8.0";

export function buildCases(cfg) {
  const out = [];
  const T = (d, name, expect, s, fresh) => { if (cfg.scripts[d]) out.push({ d, name, expect, script: s, fresh }); };
  const S = (d) => (cfg.scripts[d] || []).map((a) => JSON.parse(JSON.stringify(a)));
  const idx = (s, pred) => s.findIndex(pred);
  // ---- script editing helpers (semantic, robust to added cookUntil steps)
  const setQty = (s, alias, q, size) => { s.forEach((a) => { if (a[0] === "take" && a[1] === alias) { a[3] = q; if (size) { a[4] = a[4] ?? 100; a[5] = size; } } }); return s; };
  const setSeason = (s, ing, q, all = false) => {
    if (q === null) return s.filter((a, i) => !(a[0] === "season" && a[2] === ing && (all || i === idx(s, (b) => b[0] === "season" && b[2] === ing))));
    for (const a of s) if (a[0] === "season" && a[2] === ing) { a[3] = q; if (!all) break; }
    return s;
  };
  const scaleSeason = (s, ing, f) => { for (const a of s) if (a[0] === "season" && a[2] === ing) a[3] = +(a[3] * f).toFixed(2); return s; };
  const setWater = (s, v, q) => { const i = idx(s, (a) => a[0] === "water" && a[1] === v); s[i][2] = q; return s; };
  const dropAlias = (s, alias) => s.filter((a) => !(a[1] === alias && ["take", "prep", "marinate", "discard"].includes(a[0])) && !(["add", "remove"].includes(a[0]) && a[2] === alias))
    .map((a) => (a[0] === "serve" ? [a[0], Array.isArray(a[1]) ? a[1].filter((x) => x !== alias) : a[1], a[2].filter((x) => x !== alias), a[3], a[4]] : a));
  const setSprinkle = (s, ing, q) => s.map((a) => (a[0] === "serve" ? [a[0], a[1], a[2], q === null ? a[3].filter((x) => x[0] !== ing) : a[3].map((x) => (x[0] === ing ? [ing, q] : x)), a[4]] : a));
  /** set the minutes of the first plain "cook" after the n-th action matching pred */
  const cookAfter = (s, pred, m, n = 1) => { let c = 0, i = -1; for (let j = 0; j < s.length; j++) if (pred(s[j]) && ++c === n) { i = j; break; }
    if (i < 0) throw new Error("cookAfter: không tìm thấy bước"); for (let j = i + 1; j < s.length; j++) if (s[j][0] === "cook") { s[j][1] = m; return s; } throw new Error("cookAfter: không có bước đun"); };
  const insertAfter = (s, pred, acts) => { const i = idx(s, pred); if (i < 0) throw new Error("insertAfter: không tìm thấy bước"); s.splice(i + 1, 0, ...acts); return s; };
  const remove = (s, pred) => s.filter((a) => !pred(a));
  const fireTo = (s, v, from, to, n = 1) => { let c = 0; for (const a of s) if (a[0] === "fire" && a[1] === v && a[2] === from && ++c === n) { a[2] = to; break; } return s; };
  const allFire = (s, v, from, to) => { for (const a of s) if (a[0] === "fire" && a[1] === v && a[2] === from) a[2] = to; return s; };
  const add = (v, it) => (a) => a[0] === "add" && a[1] === v && a[2] === it;
  const fire = (v, l) => (a) => a[0] === "fire" && a[1] === v && a[2] === l;
  const lidOn = (v) => (a) => a[0] === "lid" && a[1] === v && a[2] === 1;
  const prepOp = (it, op) => (a) => a[0] === "prep" && a[1] === it && a[2] === op;

  // ================= 14 món cũ
  T("M01", "Chuẩn", [100, 100], S("M01"));
  T("M01", "Nước gấp 1,5", [55, 85], setWater(S("M01"), "N1", 3500));
  T("M01", "Nước 0,7 lần", [40, 80], setWater(S("M01"), "N1", 1630));
  T("M01", "Lửa lớn suốt (không hạ lửa, không ủ)", [0, 60], allFire(S("M01"), "N1", 1, 4));
  T("M02", "Chuẩn", [100, 100], S("M02"));
  T("M02", "Thiếu tiêu", [97, 100], setSprinkle(S("M02"), "Tiêu trắng", null));
  T("M02", "Thiếu rau răm", [94, 99.5], dropAlias(S("M02"), "rr"));
  T("M02", "Thiếu tiêu, rau răm, hành lá", [88, 96], dropAlias(dropAlias(setSprinkle(S("M02"), "Tiêu trắng", null), "rr"), "hl"));
  T("M02", "Gà nhỏ 1,1 kg thay 1,2 kg", [95, 100], setQty(S("M02"), "ga", 1, 1100));
  T("M02", "Nửa con gà (thịt gà giảm 50%)", [70, 86], setQty(S("M02"), "ga", 0.5));
  T("M02", "Không có gà", [25, 55], dropAlias(S("M02"), "ga"));
  T("M02", "Nước gấp rưỡi (9 lít)", [60, 85], setWater(S("M02"), "N1", 9000));
  T("M02", "Nước 4,5 lít (ít hơn 25%)", [75, 95], setWater(S("M02"), "N1", 4500));
  T("M02", "Gạo gấp đôi", [65, 85], setQty(S("M02"), "gao", 1200));
  // gà bỏ vào nước lạnh: 25 phút đun cho sôi đã làm gà gần chín, nên thử trường hợp thả gà vào nước đang sôi rồi vớt sau 8 phút
  T("M02", "Thả gà vào nước sôi, luộc 8 phút rồi vớt (chưa chín)", [0, 0], (() => { let s = S("M02"); const i = idx(s, add("N1", "ga")); const [ad] = s.splice(i, 1);
    s = insertAfter(s, (a) => a[0] === "cookUntil" && a[1] === "N1", [ad]); s = cookAfter(s, fire("N1", 1), 8); return remove(s, lidOn("N1")); })());
  T("M02", "Luộc gà 50 phút thay vì 20", [78, 94], cookAfter(S("M02"), fire("N1", 1), 50));
  T("M02", "Hầm cháo 20 phút thay vì 45", [82, 97], cookAfter(S("M02"), fire("N1", 1), 20, 2));
  T("M02", "Lửa lớn suốt lúc hầm cháo", [70, 92], fireTo(S("M02"), "N1", 1, 4, 2));
  T("M02", "Gạo không vo", [95, 100], remove(S("M02"), prepOp("gao", "Vo")));
  T("M02", "Muối gấp đôi", [60, 85], setSeason(S("M02"), "Muối", 40));
  T("M02", "Quên cả muối và nước mắm", [30, 70], setSeason(setSeason(S("M02"), "Muối", null), "Nước mắm", null));
  T("M02", "Thêm 50 ml chanh vào nồi", [50, 85], insertAfter(S("M02"), (a) => a[0] === "season" && a[2] === "Bột ngọt", [["season", "N1", "Chanh", 50]]));
  T("M02", "Gà quá hạn (độ tươi 35): vẫn nấu được, điểm giảm", [40, 80], S("M02"), { ga: 35 });
  T("M02", "Gà hư thối (độ tươi 8)", [0, 0], S("M02"), { ga: 8 });
  T("M03", "Chuẩn", [100, 100], S("M03"));
  T("M03", "Quên nước tương", [20, 45], setSeason(S("M03"), "Nước tương (xì dầu)", null));
  T("M03", "Kho 45 phút thay vì 90 (thịt còn dai)", [72, 92], cookAfter(S("M03"), lidOn("N1"), 45));
  T("M03", "Thịt giảm 30%", [75, 92], setQty(S("M03"), "thit", 910));
  T("M04", "Chuẩn", [100, 100], S("M04"));
  T("M04", "Đường gấp đôi", [55, 88], setSeason(S("M04"), "Đường cát", 210));
  T("M04", "Thắng đường lửa lớn 8 phút (cháy)", [0, 50], (() => { const s = S("M04"); const i = idx(s, fire("N1", 3)); s[i][2] = 4; s[i + 1][1] = 8; return s; })());
  T("M04", "Thả trứng vào nước sôi, luộc 3 phút rồi bóc (lòng trắng chưa đông, bị từ chối)", [0, 0], (() => { let s = S("M04"); const i = idx(s, add("N0", "trung")); const [ad] = s.splice(i, 1);
    s = insertAfter(s, (a) => a[0] === "cookUntil" && a[1] === "N0" && s.indexOf(a) > idx(s, (b) => b[0] === "water" && b[2] === 1500), [ad]); return cookAfter(s, fire("N0", 2), 3); })());
  T("M05", "Chuẩn", [100, 100], S("M05"));
  T("M05", "Kho 60 phút thay vì 25", [70, 92], cookAfter(S("M05"), fire("N1", 1), 60));
  T("M06", "Chuẩn", [100, 100], S("M06"));
  T("M06", "Thiếu húng quế", [85, 97], dropAlias(S("M06"), "hq"));
  T("M07", "Chuẩn", [100, 100], S("M07"));
  T("M07", "Hầm 30 phút thay vì 75 (bò dai)", [55, 85], cookAfter(S("M07"), fire("N1", 1), 30));
  T("M07", "Quên bột cà ri khi ướp", [75, 95], S("M07").map((a) => (a[0] === "marinate" ? [a[0], a[1], a[2].filter((x) => x[0] !== "Bột cà ri"), a[3]] : a)));
  T("M08", "Chuẩn", [100, 100], S("M08"));
  T("M08", "Thiếu húng quế và ngò", [94, 99.5], dropAlias(dropAlias(S("M08"), "hq"), "ngo"));
  T("M08", "Ninh 60 phút thay vì 150", [60, 90], cookAfter(S("M08"), (a) => a[0] === "remove" && a[2] === "bap", 0));
  T("M08", "Chanh gấp 4", [55, 85], setSprinkle(S("M08"), "Chanh", 272));
  T("M08", "Thịt bò giảm 50%", [70, 88], setQty(setQty(S("M08"), "than", 200), "bap", 200));
  T("M09", "Chuẩn", [100, 100], S("M09"));
  T("M09", "Chần mì 3 phút (nát)", [65, 90], cookAfter(S("M09"), add("N2", "mi"), 3));
  T("M09", "Không có xá xíu", [20, 45], dropAlias(S("M09"), "xx"));
  T("M10", "Chuẩn", [100, 100], S("M10"));
  T("M10", "Luộc gà 50 phút thay vì 20", [75, 92], cookAfter(S("M10"), fire("N1", 2), 50));
  T("M10", "Luộc gà 10 phút, không ngâm (chưa an toàn)", [0, 0], remove(cookAfter(S("M10"), fire("N1", 2), 10), lidOn("N1")));
  T("M10", "Quên muối tiêu chanh chấm", [70, 92], S("M10").map((a) => (a[0] === "serve" ? [a[0], a[1], a[2], [], a[4]] : a)));
  T("M11", "Chuẩn", [100, 100], S("M11"));
  T("M11", "Xào 8 phút mỗi mẻ (rau nhũn)", [50, 85], cookAfter(cookAfter(S("M11"), add("C1", "rau"), 8), add("C1", "rau2"), 8));
  T("M12", "Chuẩn", [100, 100], S("M12"));
  T("M12", "Luộc rau 10 phút", [50, 82], cookAfter(S("M12"), add("N1", "rau"), 10));
  T("M13", "Chuẩn", [100, 100], S("M13"));
  T("M13", "Không làm sạch cá", [85, 97], remove(S("M13"), prepOp("ca", "Làm sạch")));
  T("M13", "Nấu cá 20 phút", [65, 92], cookAfter(S("M13"), add("N1", "ca"), 20));
  T("M13", "Quên me", [30, 75], setSeason(S("M13"), "Me", null));
  T("M14", "Chuẩn", [100, 100], S("M14"));
  T("M14", "Chiên lửa lớn 8 phút mỗi mẻ (cháy)", [0, 50], (() => { let s = S("M14"); for (let n = 1; n <= 5; n++) { s = fireTo(s, "C1", 2, 4, 1); s = cookAfter(s, add("C1", `trung${n}`), 8); } return s; })());
  T("M14", "Đổ 20 quả trứng một lần, không lật", [0, 60], (() => { let s = S("M14").filter((a) => !(/^trung[2-5]$/.test(a[1]) || /^trung[2-5]$/.test(a[2]))); s = setQty(s, "trung1", 20);
    s = remove(s, (a) => a[0] === "flip"); return s.map((a) => (a[0] === "serve" ? [a[0], ["trung1"], a[2], a[3], a[4]] : a)); })());

  // ================= 20 món mới
  T("M15", "Chuẩn", [100, 100], S("M15"));
  T("M15", "Quên mắm ruốc", [45, 80], setSeason(S("M15"), "Mắm ruốc", null));
  T("M15", "Mắm ruốc gấp 3", [30, 75], setSeason(S("M15"), "Mắm ruốc", 150));
  T("M15", "Không có bắp bò", [20, 50], dropAlias(S("M15"), "bap"));
  T("M15", "Bắp bò luộc 20 phút (an toàn vì thái mỏng, chan nước sôi; nhưng dai)", [50, 88], cookAfter(S("M15"), add("N1", "bap"), 20));
  T("M15", "Không chần xương, giò", [80, 97], remove(S("M15"), (a) => (a[0] === "add" || a[0] === "remove") && a[1] === "N0"));
  T("M16", "Chuẩn", [100, 100], S("M16"));
  T("M16", "Nướng mỗi mặt 1 phút (sườn sống)", [0, 0], S("M16").map((a, i, s) => (a[0] === "cook" && s.slice(0, i).some((b) => b[0] === "add" && b[1] === "G1") && !s.slice(0, i).some((b) => b[0] === "remove" && b[1] === "G1") ? ["cook", 0.5] : a)));
  T("M16", "Nướng lửa lớn 16 phút (cháy khô)", [0, 55], S("M16").map((a, i, s) => (a[0] === "fire" && a[1] === "G1" && a[2] === 2 ? ["fire", "G1", 4] : a[0] === "cook" && s.slice(0, i).some((b) => b[0] === "add" && b[1] === "G1") && !s.slice(0, i).some((b) => b[0] === "remove" && b[1] === "G1") ? ["cook", 4] : a)));
  T("M16", "Không ướp sườn", [45, 85], remove(S("M16"), (a) => a[0] === "marinate" && a[1] === "suon"));
  T("M16", "Cơm tấm nước gấp đôi (nhão)", [40, 80], setWater(S("M16"), "N1", 2700));
  T("M17", "Chuẩn", [100, 100], S("M17"));
  T("M17", "Chiên tổng cộng 2 phút (nhân thịt xay chưa đủ 71 °C)", [0, 0], (() => { const s = cookAfter(S("M17"), add("F1", "nhan"), 2); const i = idx(s, (a) => a[0] === "cookUntil" && a[1] === "F1" && a[3] === 180);
    s.splice(i, 2); return s; })());
  T("M17", "Không có tôm, mộc nhĩ", [85, 98], dropAlias(dropAlias(S("M17"), "tom"), "mn").map((a) => (a[0] === "mix" ? [a[0], a[1], a[2].filter((x) => x !== "tom" && x !== "mn")] : a)));
  T("M18", "Chuẩn", [100, 100], S("M18"));
  T("M18", "Bò xào chung một mẻ 1,2 kg (chảo nguội, không đủ 3 phút trên 63 °C)", [0, 60], (() => { let s = S("M18"); s = dropAlias(dropAlias(s, "bo2"), "bo3"); s = setQty(s, "bo1", 1200); return s; })());
  T("M18", "Quên dầu hào", [60, 90], S("M18").map((a) => (a[0] === "marinate" ? [a[0], a[1], a[2].filter((x) => x[0] !== "Dầu hào"), a[3]] : a)));
  T("M19", "Chuẩn", [100, 100], S("M19"));
  T("M19", "Nấu rau ngót 15 phút (nhũn, đen)", [50, 85], cookAfter(S("M19"), add("N1", "rau"), 15));
  T("M19", "Nước gấp đôi (canh nhạt)", [40, 80], setWater(S("M19"), "N1", 5600));
  T("M20", "Chuẩn", [100, 100], S("M20"));
  T("M20", "Không chiên đậu, cho thẳng vào sốt", [70, 95], remove(S("M20"), (a) => (a[0] === "add" || a[0] === "remove") && a[1] === "C1"));
  T("M20", "Quên đường", [65, 92], setSeason(S("M20"), "Đường cát", null));
  T("M21", "Chuẩn", [100, 100], S("M21"));
  T("M21", "Hấp 8 phút (lõi trứng thịt chưa chín)", [0, 0], cookAfter(S("M21"), add("X1", "tr"), 8));
  T("M21", "Hấp 60 phút", [60, 95], cookAfter(S("M21"), add("X1", "tr"), 60));
  T("M22", "Chuẩn", [100, 100], S("M22"));
  T("M22", "Quên đường", [65, 92], setSeason(S("M22"), "Đường cát", null));
  T("M22", "Cà chua giảm một nửa", [65, 92], setQty(S("M22"), "cc", 6));
  T("M23", "Chuẩn", [100, 100], S("M23"));
  T("M23", "Quên tương đậu cay", [25, 70], setSeason(S("M23"), "Tương đậu cay (đậu bản tương)", null));
  T("M23", "Quên tiêu Tứ Xuyên", [80, 97], setSeason(S("M23"), "Tiêu Tứ Xuyên", null));
  T("M24", "Chuẩn", [100, 100], S("M24"));
  T("M24", "Xào gà 6 phút mỗi mẻ (khô)", [55, 92], cookAfter(cookAfter(S("M24"), add("C1", "ga1"), 6), add("C1", "ga2"), 6));
  T("M24", "Quên giấm đen", [60, 92], setSeason(S("M24"), "Giấm đen", null));
  T("M25", "Chuẩn", [100, 100], S("M25"));
  T("M25", "Om 5 phút thay vì 25 (sườn dai)", [50, 90], cookAfter(S("M25"), lidOn("N1"), 5));
  T("M25", "Quên giấm đen", [40, 85], setSeason(S("M25"), "Giấm đen", null));
  T("M26", "Chuẩn", [100, 100], S("M26"));
  T("M26", "Không có xá xíu, tôm", [45, 85], dropAlias(dropAlias(dropAlias(dropAlias(S("M26"), "xx1"), "xx2"), "tom1"), "tom2"));
  T("M27", "Chuẩn", [100, 100], S("M27"));
  T("M27", "Quên hành phi", [65, 95], setSeason(S("M27"), "Hành phi", null));
  T("M27", "Kho 15 phút thay vì 60", [60, 92], cookAfter(cookAfter(S("M27"), lidOn("N1"), 8), add("N1", "tr"), 7));
  T("M28", "Chuẩn", [100, 100], S("M28"));
  T("M28", "Om 40 phút thay vì 120 (gân dai)", [45, 85], cookAfter(S("M28"), lidOn("N1"), 40));
  T("M28", "Luộc mì 10 phút (nát)", [60, 90], cookAfter(S("M28"), add("N2", "mi"), 10));
  T("M29", "Chuẩn", [100, 100], S("M29"));
  T("M29", "Không đập nứt vỏ (trứng không thấm)", [55, 92], remove(S("M29"), prepOp("tr", "Đập nứt vỏ")));
  T("M29", "Đập nứt vỏ trứng sống (bị từ chối)", [0, 0], (() => { const s = S("M29"); const i = idx(s, prepOp("tr", "Đập nứt vỏ")); const [p] = s.splice(i, 1); s.splice(1, 0, p); return s; })());
  T("M30", "Chuẩn", [100, 100], S("M30"));
  T("M30", "Hấp 8 phút (cá chưa tới 63 °C ở giữa)", [0, 0], cookAfter(S("M30"), add("X1", "gung1"), 8));
  T("M30", "Hấp 30 phút (cá khô, bở)", [45, 90], cookAfter(S("M30"), add("X1", "gung1"), 30));
  T("M31", "Chuẩn", [100, 100], S("M31"));
  T("M31", "Ninh cháo 20 phút thay vì 60", [55, 92], cookAfter(S("M31"), (a) => a[0] === "stir" && a[1] === "N1" && a[2] === 1, 20));
  T("M31", "Không có trứng bắc thảo (thiếu thành phần chính theo tên món: trần 40)", [30, 55], dropAlias(dropAlias(S("M31"), "btt1"), "btt2"));
  T("M32", "Chuẩn", [100, 100], S("M32"));
  T("M32", "Luộc gà sôi bùng 45 phút thay vì liu riu 30", [55, 92], (() => { let s = fireTo(S("M32"), "N1", 1, 4); s = cookAfter(s, fire("N1", 4), 45, 2); return s; })());
  T("M32", "Luộc gà 10 phút rồi vớt (chưa an toàn)", [0, 0], remove(cookAfter(S("M32"), fire("N1", 1), 10), (a) => a[0] === "lid" && a[1] === "N1"));
  T("M32", "Nấu cơm bằng nước thường, không mỡ gà, không lá dứa", [70, 95], dropAlias(setSeason(S("M32"), "Mỡ gà", null), "ld"));
  T("M33", "Chuẩn", [100, 100], S("M33"));
  T("M33", "Quên nước cốt me", [40, 85], setSeason(S("M33"), "Nước cốt me", null, true));
  T("M33", "Không ngâm bánh phở khô", [0, 70], S("M33").filter((a) => !(a[0] === "prep" && a[2] === "Ngâm" && /^bp/.test(a[1]))));
  T("M34", "Chuẩn", [100, 100], S("M34"));
  T("M34", "Quên chanh", [30, 75], setSeason(S("M34"), "Chanh", null));
  T("M34", "Nấu tôm 15 phút (dai)", [55, 92], S("M34").map((a) => (a[0] === "cookUntil" && a[1] === "tom" ? ["cook", 15] : a)));
  T("M34", "Không có sả, riềng, lá chanh", [35, 80], dropAlias(dropAlias(dropAlias(S("M34"), "sa"), "rieng"), "lc"));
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
    } catch (e) {
      // a refused action (peeling a raw egg, shredding raw chicken...) is a valid outcome for "cannot be served" cases
      const [lo, hi] = c.expect;
      return { d: c.d, name: c.name, expect: c.expect, error: e.message, ok: lo === 0 && hi === 0, total: 0, grade: "Bị từ chối", S: {}, reasons: e.message, top: e.message, bowls: 0, cost: 0 };
    }
  });
}
