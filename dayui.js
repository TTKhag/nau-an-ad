// "Quán một ngày" screen: market -> storage -> cooking -> night selling -> summary. Logic lives in day.js.
import * as D from "./day.js?v=7.1";
import { ingredientPicker, CAT_ORDER } from "./picker.js?v=7.1";

const SAVE_KEY = "qad71-game";
const fmt = (x, d = 0) => (x === null || x === undefined || Number.isNaN(x) ? "–" : Number(x).toLocaleString("vi-VN", { maximumFractionDigits: d }));
const money = (x) => fmt(Math.round(x));
function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") e.className = v; else if (k === "text") e.textContent = v;
    else if (k === "on") for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else if (k in e && k !== "list") e[k] = v; else e.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return e;
}
const table = (heads, rows, num = []) => el("div", { class: "tbl-wrap" }, el("table", {}, el("thead", {}, el("tr", {}, heads.map((h, i) => el("th", { class: num.includes(i) ? "n" : "", text: h })))), el("tbody", {}, rows)));
const td = (v, cls) => el("td", { class: cls || "" }, v);
const stat = (label, value, sub) => el("div", { class: "stat" }, el("div", { class: "desc", text: label }), el("b", { text: value }), sub ? el("div", { class: "desc", text: sub }) : null);
const freshCls = (lab) => ({ "Tươi": "good", "Giảm tươi": "", "Kém tươi": "warn", "Hết hạn": "bad" }[lab] || "");
const PHASES = [["market", "1. Đi chợ"], ["store", "2. Cất đồ"], ["cook", "3. Nấu"], ["sell", "4. Đi bán"], ["summary", "5. Tổng kết"]];
const phaseIdx = (p) => (p === "cook" && S.selling ? 3 : { market: 0, store: 1, cook: 2, sell: 3, close: 3, summary: 4 }[p]);

const S = { data: null, cfg: null, P: null, G: null, root: null, msg: "", err: "", pick: null, planDish: "", planSize: 1, planN: 1, cookDish: "", cookSize: 1, dishFilter: "" };

export function initDay(root, data, cfg, P) {
  Object.assign(S, { data, cfg, P, root, G: null, msg: "", err: "" });
  if (!P) { root.replaceChildren(el("p", { class: "err" }, 'File chưa có sheet "Tham số quán" nên chưa chơi được Quán một ngày. Dùng file mặc định mới.')); return; }
  try { const saved = localStorage.getItem(SAVE_KEY); if (saved) S.G = D.loadGame(data, cfg, P, saved); } catch { S.G = null; }
  if (S.G && !S.G.market) S.G = null;
  render();
}
export const dayGame = () => S.G;
function persist() { try { localStorage.setItem(SAVE_KEY, D.saveGame(S.G)); } catch { /* storage blocked: game still runs */ } }
function run(fn, okMsg) {
  S.err = ""; S.msg = "";
  try { const r = fn(); if (okMsg) S.msg = typeof okMsg === "function" ? okMsg(r) : okMsg; persist(); } catch (e) { S.err = e.message; }
  render();
}

// ---------------------------------------------------------------- layout
function render() {
  const G = S.G;
  if (!G) { S.root.replaceChildren(startScreen()); return; }
  const top = el("div", { class: "clock day-bar" },
    el("b", { text: `Ngày ${G.day} · ${D.fmtH(G.hour)}` }),
    el("span", {}, `Tiền: ${money(G.cash)}`), el("span", {}, `Tiền âm: ${money(G.amTe)}`),
    el("span", { title: "Danh tiếng 0,3-2; 1 là bình thường" }, `Danh tiếng: người ${fmt(G.rep.nguoi, 2)} · ma ${fmt(G.rep.ma, 2)}`),
    el("span", { class: "row gap" },
      el("button", { class: "btn ghost small", text: "Tải tiến trình (.json)", on: { click: download } }),
      el("label", { class: "btn ghost small file" }, "Nạp tiến trình", el("input", { type: "file", accept: ".json", hidden: true, on: { change: upload } })),
      el("button", { class: "btn ghost small", text: "Chơi lại", on: { click: () => { if (confirm("Xóa tiến trình hiện tại và chơi lại từ ngày 1?")) { S.G = null; localStorage.removeItem(SAVE_KEY); render(); } } } })));
  const steps = el("ol", { class: "steps" }, PHASES.map(([p, n], i) => el("li", { class: i < phaseIdx(G.phase) ? "done" : i === phaseIdx(G.phase) ? "now" : "" }, n)));
  const note = el("div", {}, S.err ? el("p", { class: "err", role: "alert", text: S.err }) : null, S.msg ? el("p", { class: "good", text: S.msg }) : null);
  if (G.phase !== "cook") S.selling = false;
  const body = (G.phase === "cook" && S.selling ? sellView : { market: marketView, store: storeView, cook: cookView, sell: sellView, close: closeView, summary: summaryView }[G.phase])();
  S.root.replaceChildren(...[top, steps, note, body, historyView(), logView()].filter(Boolean));
}
function startScreen() {
  const seed = el("input", { type: "number", class: "num-in in", value: Math.floor(Math.random() * 9000) + 1000 });
  return el("div", {},
    el("p", {}, "Mỗi ngày: sáng ra chợ mua nguyên liệu (giá đổi theo ngày, đi trễ hết hàng và kém tươi), về cất vào kho khô, ngăn mát, ngăn đông (có sức chứa, hàng già đi theo nơi cất), chiều nấu từ kho, tối mở quán bán cho khách người và khách ma, rồi tổng kết. Tiền, hàng tồn, món thừa và danh tiếng mang sang ngày sau."),
    el("p", { class: "desc" }, `Vốn đầu: ${money(S.P.startCash)}. Nhà có sẵn ít đồ khô (muối, đường, nước mắm, dầu, bột ngọt, hạt nêm, tiêu). Mọi tham số ở sheet Tham số quán.`),
    el("div", { class: "row gap wrap-gap" }, el("label", { class: "inline" }, "Hạt giống (cùng số thì cùng giá chợ, cùng dòng khách)", seed),
      el("button", { class: "btn big", text: "Bắt đầu ngày 1", on: { click: () => { S.G = D.newGame(S.data, S.cfg, S.P, Number(seed.value) || 1); persist(); render(); } } })),
    el("label", { class: "btn ghost small file" }, "Nạp tiến trình (.json)", el("input", { type: "file", accept: ".json", hidden: true, on: { change: upload } })));
}
function download() {
  const blob = new Blob([D.saveGame(S.G)], { type: "application/json" });
  const a = el("a", { href: URL.createObjectURL(blob), download: `quan-am-duong-ngay-${S.G.day}.json` }); a.click(); URL.revokeObjectURL(a.href);
}
async function upload(e) {
  const f = e.target.files[0]; if (!f) return;
  try { S.G = D.loadGame(S.data, S.cfg, S.P, await f.text()); persist(); S.err = ""; } catch (x) { S.err = "Không đọc được tệp tiến trình: " + x.message; }
  render();
}

// ---------------------------------------------------------------- dishes helpers
const dishList = () => S.data.dishes.filter((d) => S.cfg.scripts[d.id]);
function dishSelect(value, onchange) {
  return el("select", { class: "in", on: { change: (e) => onchange(e.target.value) } }, el("option", { value: "", text: "Chọn món" }),
    dishList().map((d) => el("option", { value: d.id, text: `${d.id} ${d.name}`, selected: d.id === value })));
}
const sizeSelect = (value, onchange) => el("select", { class: "in", on: { change: (e) => onchange(Number(e.target.value)) } },
  D.BATCH_SIZES.map((s) => el("option", { value: s, text: s === 1 ? "Một mẻ chuẩn" : "Nửa mẻ", selected: s === value })));
const gOrMl = (ing) => (S.data.dm[ing]?.liquid ? "ml" : "g");

// ---------------------------------------------------------------- 1. market
function marketView() {
  const G = S.G, wrap = el("div", { class: "card-in" });
  if (!G.atMarket) {
    const hour = el("select", { class: "in" }, Array.from({ length: S.P.marketClose - Math.ceil(G.hour) }, (_, i) => Math.ceil(G.hour) + i).map((h) => el("option", { value: h, text: `${h}:00`, selected: h === 6 })));
    wrap.append(el("h3", { text: "Đi chợ" }),
      el("p", { class: "hint" }, `Chợ họp ${S.P.marketOpen}-${S.P.marketClose} giờ. Đi sớm: hàng nhiều, tươi. Từ ${S.P.lateHour} giờ hàng tươi bán xả rẻ hơn ${Math.round((1 - S.P.lateDiscount) * 100)} % nhưng còn ít và kém tươi. Mua xong về nhà mất ${S.P.tripHours * 60} phút, đồ trong túi ở nhiệt độ ngoài trời.`),
      el("div", { class: "row gap wrap-gap" }, el("label", { class: "inline" }, "Ra chợ lúc", hour),
        el("button", { class: "btn", text: "Ra chợ", on: { click: () => run(() => D.goToMarket(G, Number(hour.value))) } }),
        el("button", { class: "btn ghost", text: "Hôm nay không đi chợ", on: { click: () => run(() => D.skipMarket(G)) } })),
      stockBrief());
    return wrap;
  }
  // shopping list from dishes
  const plan = el("div", { class: "panel" }, el("h3", { text: "Lên danh sách theo món" }),
    el("div", { class: "row gap wrap-gap" }, dishSelect(S.planDish, (v) => { S.planDish = v; render(); }), sizeSelect(S.planSize, (v) => { S.planSize = v; render(); }),
      el("label", { class: "inline" }, "Số mẻ", el("input", { type: "number", class: "num-in in", min: 1, max: 6, value: S.planN, on: { change: (e) => { S.planN = Math.max(1, Math.min(6, Number(e.target.value) || 1)); render(); } } }))));
  if (S.planDish) {
    let p; try { p = D.planDish(G, S.planDish, S.planSize); } catch (e) { plan.append(el("p", { class: "err", text: e.message })); }
    if (p) {
      const rows = p.need.map((x) => {
        const need = x.need * S.planN, miss = Math.max(0, need - x.have), s = D.stall(G, x.ing);
        const units = s && miss > 0 ? Math.max(s.step, Math.ceil(miss / s.unitG / s.step) * s.step) : 0;
        return { ...x, need, miss, s, units };
      });
      const cost = rows.reduce((t, r) => t + (r.s ? r.units * r.s.priceUnit : 0), 0);
      plan.append(table(["Nguyên liệu", "Cần", "Đang có", "Thiếu", "Mua", "Tiền"], rows.map((r) => el("tr", {},
        td(r.ing), td(`${fmt(r.need)} ${gOrMl(r.ing)}`, "n"), td(`${fmt(r.have)}`, "n"), td(r.miss > 0 ? fmt(r.miss) : "đủ", r.miss > 0 ? "n warn" : "n good"),
        td(r.units ? `${fmt(r.units, 1)} ${r.s.buyUnit}` : "", "n"), td(r.units ? money(r.units * r.s.priceUnit) : "", "n"))), [1, 2, 3, 4, 5]),
        el("div", { class: "row gap wrap-gap" }, el("span", {}, `Cần mua thêm khoảng ${money(cost)}.`),
          el("button", { class: "btn", text: "Mua đủ danh sách", disabled: !rows.some((r) => r.units), on: { click: () => run(() => {
            const done = []; for (const r of rows) if (r.units) { D.buy(G, r.ing, Math.min(r.units, D.stall(G, r.ing).left)); done.push(r.ing); } return done;
          }, (d) => `Đã mua ${d.length} thứ.`) } })));
    }
  }
  // stall browser
  if (!S.pick) S.pick = { qty: {} };
  const picker = ingredientPicker({ data: S.data, filter: (n) => !!D.stall(G, n), highlight: S.planDish ? D.planDish(G, S.planDish, S.planSize).need.map((x) => x.ing) : [],
    info: (n) => { const s = D.stall(G, n); return `${money(s.priceUnit)}/${s.buyUnit}${Math.abs(s.change) >= 0.03 ? ` (${s.change > 0 ? "+" : ""}${fmt(s.change * 100)} %)` : ""}${s.late ? " xả" : ""} · còn ${fmt(s.left, 1)} · tươi ${fmt(s.fresh)}`; },
    onPick: (n) => { S.pick.ing = n; render(); } });
  const sel = S.pick.ing ? D.stall(G, S.pick.ing) : null;
  const qty = el("input", { type: "number", class: "num-in in", min: sel?.step || 1, step: sel?.step || 1, value: sel?.step || 1 });
  const buyBox = el("div", { class: "panel" }, el("h3", { text: "Sạp" }),
    sel ? el("div", {},
      el("p", {}, el("b", { text: sel.ing }), ` · ${sel.cat}${sel.sub ? " · " + sel.sub : ""}`),
      el("p", { class: "desc" }, `Bán theo ${sel.buyUnit} (${fmt(sel.unitG)} ${gOrMl(sel.ing)}), giá ${money(sel.priceUnit)} mỗi ${sel.buyUnit} (giá chuẩn ${money(sel.base)}${sel.late ? ", đang bán xả" : ""}), còn ${fmt(sel.left, 1)} ${sel.buyUnit}, độ tươi ${fmt(sel.fresh)} (${D.freshLabel(G, sel.fresh)}). Đang có ở nhà: ${fmt(D.stockOf(G, sel.ing))} ${gOrMl(sel.ing)}.`),
      el("div", { class: "row gap" }, qty, el("span", {}, sel.buyUnit), el("button", { class: "btn", text: "Mua", on: { click: () => run(() => D.buy(G, sel.ing, Number(qty.value)), `Đã mua ${qty.value} ${sel.buyUnit} ${sel.ing}.`) } })))
      : el("p", { class: "desc" }, "Chọn một nguyên liệu ở danh mục để xem giá, hàng còn, độ tươi."));
  const bag = G.lots.filter((l) => l.zone === "bag");
  const bagBox = el("div", { class: "panel" }, el("h3", { text: `Túi đi chợ (${bag.length})` }),
    bag.length ? table(["Hàng", "Tiền"], bag.map((l) => el("tr", {}, td(D.lotName(G, l)), td(money(l.cost), "n"))), [1]) : el("p", { class: "desc", text: "Chưa mua gì." }),
    el("p", {}, `Đã chi hôm nay: ${money(G.stats.spend)}`),
    el("button", { class: "btn big", text: "Về nhà", on: { click: () => run(() => D.goHome(G)) } }));
  wrap.append(el("h3", { text: `Ở chợ lúc ${D.fmtH(G.hour)}` }), el("div", { class: "day-grid" }, el("div", {}, plan, el("div", { class: "panel" }, el("h3", { text: "Danh mục hàng" }), picker)), el("div", {}, buyBox, bagBox)));
  return wrap;
}
function stockBrief() {
  const G = S.G; const by = {};
  for (const l of G.lots) if (l.kind === "raw") (by[l.ing] ||= 0), (by[l.ing] += l.grams);
  const dishes = G.lots.filter((l) => l.kind === "dish");
  return el("details", { class: "log" }, el("summary", {}, `Đồ đang có ở nhà (${Object.keys(by).length} nguyên liệu${dishes.length ? `, ${dishes.length} món thừa` : ""})`),
    el("p", { class: "desc" }, Object.entries(by).map(([i, g]) => `${i} ${fmt(g)} ${gOrMl(i)}`).join(" · ") || "Trống"));
}

// ---------------------------------------------------------------- 2. storage
function zoneBars() {
  const G = S.G;
  return el("div", { class: "hero" }, ["kho", "mat", "dong"].map((z) => {
    const used = D.zoneUse(G, z), cap = S.P.capacity?.[z] ?? 1;
    return el("div", { class: "stat" }, el("div", { class: "desc", text: D.ZONES[z] }), el("b", { text: `${fmt(used, 1)} / ${fmt(cap)} lít` }),
      el("div", { class: "bar" }, el("span", { style: `width:${Math.min(100, (used / cap) * 100)}%;background:${used / cap > 0.9 ? "var(--bad)" : "var(--accent)"}` })));
  }));
}
function lotRows(lots, actions = true) {
  const G = S.G;
  return lots.map((l) => {
    const F = D.freshOf(G, l), lab = l.kind === "dish" ? (l.a >= 1 ? "Hết hạn" : "Còn dùng") : D.freshLabel(G, F);
    const safety = l.unsafe ? el("span", { class: "bad", text: "Để ngoài quá giờ an toàn: phải bỏ" }) : l.zone === "kho" || l.zone === "bag" ? (l.kind === "dish" || (S.P.perishable?.[S.data.dm[l.ing]?.group]) ? el("span", { class: "warn", text: `Ngoài tủ ${fmt(l.outH, 1)} giờ` }) : "") : "";
    return el("tr", {},
      td(D.lotName(G, l)), td(D.ZONES[l.zone]), td(l.kind === "dish" ? "" : fmt(F), "n"), td(el("span", { class: freshCls(lab), text: lab })),
      td(fmt(D.daysLeft(G, l), 1), "n"), td(safety), td(money(l.kind === "dish" ? l.costPortion * l.portions : l.unitCostG * l.grams), "n"),
      actions ? td(el("span", { class: "row gap" }, ["kho", "mat", "dong"].filter((z) => z !== l.zone).map((z) => el("button", { class: "btn ghost small", text: `→ ${D.ZONES[z]}`, on: { click: () => run(() => D.store(G, l.id, z)) } })),
        el("button", { class: "btn ghost small", text: "Bỏ", on: { click: () => { if (confirm(`Bỏ ${D.lotName(G, l)}?`)) run(() => D.discard(G, l.id)); } } }))) : null);
  });
}
const LOT_HEADS = ["Lô", "Đang ở", "Độ tươi", "Tình trạng", "Còn (ngày)", "An toàn", "Giá trị", ""];
function inventory(actions = true) {
  const G = S.G; const lots = [...G.lots].sort((a, b) => (a.zone > b.zone ? 1 : -1) || D.daysLeft(G, a) - D.daysLeft(G, b));
  return el("div", {}, zoneBars(), lots.length ? table(actions ? LOT_HEADS : LOT_HEADS.slice(0, 7), lotRows(lots, actions), [2, 4, 6]) : el("p", { class: "desc", text: "Kho trống." }));
}
function storeView() {
  const G = S.G; const bag = G.lots.filter((l) => l.zone === "bag");
  return el("div", {},
    el("h3", { text: `Cất đồ lúc ${D.fmtH(G.hour)}` }),
    el("p", { class: "hint" }, `Thịt, cá, trứng, đậu hũ để ngoài tủ quá ${S.P.dangerHours} giờ (${S.P.dangerHoursHot} giờ khi trời trên 32 °C) phải bỏ (USDA). Rau cồng kềnh chiếm nhiều chỗ; rau lá cho vào ngăn đông sẽ nát (độ tươi tối đa 40). Mỗi lô già đi theo hạn của nơi đang cất.`),
    bag.length ? el("div", { class: "row gap wrap-gap" }, el("b", { text: `Còn ${bag.length} lô trong túi.` }),
      el("button", { class: "btn", text: "Cất tự động", title: "Đồ dễ hỏng vào ngăn mát (đầy thì ngăn đông), đồ khô vào kho", on: { click: () => run(() => D.autoStore(G), (r) => `Đã cất ${r.filter((x) => x.ok).length}/${r.length} lô.`) } })) : null,
    inventory(true),
    el("button", { class: "btn big", text: "Cất xong, đi nấu", on: { click: () => run(() => D.finishStorage(G)) } }));
}

// ---------------------------------------------------------------- 3. cooking
function cookView() {
  const G = S.G, wrap = el("div", {});
  wrap.append(el("h3", { text: `Nấu từ ${D.fmtH(G.hour)} · ${S.P.burners} họng bếp, mở quán ${D.fmtH(S.P.sellOpen)}` }),
    el("p", { class: "hint" }, "Mỗi mẻ theo kịch bản chuẩn của món, lấy nguyên liệu trong kho theo lô sắp hết hạn trước. Độ tươi của lô vào thẳng mô phỏng bếp. Muốn nấu theo cách riêng: sang Bếp thử, chế độ Bếp tự do, nấu xong bấm Đưa mẻ này vào quầy."));
  let plan = null;
  if (S.cookDish) { try { plan = D.planDish(G, S.cookDish, S.cookSize); } catch (e) { S.err = e.message; } }
  const free = G.burners.map((t, i) => `bếp ${i + 1} rảnh lúc ${D.fmtH(Math.max(t, G.hour))}`).join(", ");
  wrap.append(el("div", { class: "panel" },
    el("div", { class: "row gap wrap-gap" }, dishSelect(S.cookDish, (v) => { S.cookDish = v; render(); }), sizeSelect(S.cookSize, (v) => { S.cookSize = v; render(); }),
      el("button", { class: "btn", text: "Nấu mẻ này", disabled: !plan || plan.short.length > 0, on: { click: () => run(() => D.cookDish(G, S.cookDish, S.cookSize), (b) => `${b.name}: ${b.portions} phần, ${fmt(b.score, 1)} điểm, xong ${D.fmtH(b.ready)}.`) } }),
      el("span", { class: "desc", text: free })),
    plan ? el("div", {}, el("p", { class: "desc" }, `Thời gian mẻ: ${fmt(plan.minutes)} phút.`),
      table(["Nguyên liệu", "Cần", "Trong kho dùng được"], plan.need.map((x) => el("tr", {}, td(x.ing), td(`${fmt(x.need)} ${gOrMl(x.ing)}`, "n"), td(fmt(x.have), x.have < x.need - 0.5 ? "n bad" : "n good"))), [1, 2]),
      plan.short.length ? el("p", { class: "err" }, `Thiếu ${plan.short.length} nguyên liệu. Mai đi chợ mua thêm, hoặc chọn món khác.`) : null) : null));
  const left = G.lots.filter((l) => l.kind === "dish");
  if (left.length) wrap.append(el("div", { class: "panel" }, el("h3", { text: "Món thừa hôm trước" }),
    table(["Món", "Phần", "Điểm lúc nấu", "Còn (ngày)", ""], left.map((l) => el("tr", {}, td(l.name), td(l.portions, "n"), td(fmt(l.score, 1), "n"), td(fmt(D.daysLeft(G, l), 1), "n"),
      td(el("button", { class: "btn ghost small", text: `Hâm để bán (−${S.P.reheatLoss} điểm)`, on: { click: () => run(() => D.reheat(G, l.id)) } })))), [1, 2, 3])));
  wrap.append(batchTable(false), el("details", { class: "log" }, el("summary", {}, "Kho hiện tại"), inventory(false)),
    el("button", { class: "btn big", text: "Nấu xong, sang đặt giá và mở quán", disabled: !G.batches.length, on: { click: () => { S.selling = true; render(); } } }));
  return wrap;
}
function batchTable(withPrice) {
  const G = S.G;
  if (!G.batches.length) return el("p", { class: "desc", text: "Chưa nấu mẻ nào." });
  return table(["Món", "Phần", "Còn", "Điểm", "Xong lúc", "Vốn/phần", withPrice ? "Giá bán" : "Giá gợi ý", withPrice ? "Khách quen trả" : ""], G.batches.map((b) => {
    const d = S.data.dishes.find((x) => x.id === b.dishId);
    const price = withPrice ? el("input", { type: "number", class: "num-in in", step: S.data.P.STEP, value: b.price, on: { change: (e) => { D.setPrice(G, b.id, Number(e.target.value)); persist(); render(); } } }) : money(b.price);
    return el("tr", {}, td(b.name + (b.reheated ? " (hâm lại)" : "")), td(b.portions, "n"), td(b.left, "n"), td(el("span", { class: b.score >= 80 ? "good" : b.score >= 50 ? "warn" : "bad", text: fmt(b.score, 1) }), "n"),
      td(D.fmtH(b.ready), b.ready > S.P.sellOpen ? "n warn" : "n"), td(money(b.costPortion), "n"), td(price, "n"), td(withPrice ? money(d.ref) : "", "n"));
  }), [1, 2, 3, 4, 5, 6, 7]);
}

// ---------------------------------------------------------------- 4. selling
function sellView() {
  const G = S.G;
  return el("div", {},
    el("h3", { text: `Đi bán ${D.fmtH(S.P.sellOpen)}-${D.fmtH(S.P.sellClose)}` }),
    el("p", { class: "hint" }, "Đặt giá từng mẻ (mặc định là giá khách quen ở quán ngoài đời). Mỗi khách có mức sẵn sàng trả riêng: giá cao hơn thì ít khách gọi. Khách người đông giờ cơm tối, khách ma tới từ 21 giờ, đông giờ Tý, thích cháo, đồ luộc, ngại cay, trả bằng tiền âm. Một người dọn món: đông quá khách chờ lâu sẽ bỏ về. Giữ nóng lâu thì món kém dần (xào, chiên nhanh hơn kho, hầm)."),
    batchTable(true),
    el("div", { class: "row gap wrap-gap" }, el("button", { class: "btn ghost", text: "Quay lại nấu thêm", on: { click: () => { S.selling = false; render(); } } }),
      el("button", { class: "btn big", text: "Mở cửa và bán tới khuya", on: { click: () => { S.selling = false; run(() => D.runNight(G)); } } })));
}
function closeView() {
  const G = S.G; const st = G.stats;
  const keep = {}; const left = G.batches.filter((b) => b.left > 0);
  const ev = st.events || [];
  const hours = Array.from({ length: S.P.sellClose - S.P.sellOpen }, (_, i) => S.P.sellOpen + i);
  const hourRows = hours.map((h) => { const e = ev.filter((x) => x.t >= h && x.t < h + 1);
    return el("tr", {}, td(`${D.fmtH(h)}`), td(e.filter((x) => x.type === "nguoi").length, "n"), td(e.filter((x) => x.type === "ma").length, "n"), td(e.filter((x) => x.pay).length, "n"),
      td(e.filter((x) => /Bỏ về|đóng/.test(x.what)).length, "n"), td(e.filter((x) => /hết/.test(x.what)).length, "n")); });
  return el("div", {},
    el("h3", { text: "Đêm nay" }),
    el("div", { class: "hero" }, stat("Khách người", `${st.served.nguoi}/${st.customers.nguoi} được phục vụ`, `${st.leftWait.nguoi} bỏ về vì chờ, ${st.leftNoDish.nguoi} hụt món, ${st.notInterested.nguoi} không gọi`),
      stat("Khách ma", `${st.served.ma}/${st.customers.ma} được phục vụ`, `${st.leftWait.ma} bỏ về, ${st.leftNoDish.ma} hụt món, ${st.notInterested.ma} không gọi`),
      stat("Doanh thu", money(st.revenue), `tiền âm ${money(st.amTe)}`), stat("Giá vốn món đã bán", money(st.cogs))),
    table(["Giờ", "Khách người", "Khách ma", "Được phục vụ", "Bỏ về", "Hụt món"], hourRows, [1, 2, 3, 4, 5]),
    el("details", { class: "log" }, el("summary", {}, `Từng khách (${ev.length})`), table(["Giờ", "Khách", "Việc", "Trả", "Chờ (phút)"],
      ev.map((e) => el("tr", {}, td(D.fmtH(e.t)), td(e.type === "ma" ? "Ma" : "Người"), td(e.what), td(e.pay ? money(e.pay) : "", "n"), td(e.wait ?? "", "n"))), [3, 4])),
    el("h3", { text: "Món còn thừa" }),
    left.length ? table(["Món", "Còn", "Xử lý"], left.map((b) => {
      keep[b.id] = b.reheated ? "bo" : "mat";
      return el("tr", {}, td(b.name), td(b.left, "n"), td(el("select", { class: "in", on: { change: (e) => (keep[b.id] = e.target.value) } },
        el("option", { value: "mat", text: `Cất ngăn mát (${S.P.leftoverFridgeDays} ngày)`, selected: !b.reheated }), el("option", { value: "dong", text: "Cất ngăn đông" }),
        el("option", { value: "bo", text: "Bỏ", selected: b.reheated }))));
    }), [1]) : el("p", { class: "desc", text: "Bán hết." }),
    el("p", { class: "desc" }, "Món đã hâm lại một lần thì nên bỏ. Lô hết hạn hoặc để ngoài quá giờ sẽ tự bỏ khi tổng kết."),
    el("button", { class: "btn big", text: "Dọn quán, tổng kết ngày", on: { click: () => run(() => D.closeShop(G, keep)) } }));
}

// ---------------------------------------------------------------- 5. summary
function summaryView() {
  const G = S.G, s = G.days[G.days.length - 1];
  return el("div", {},
    el("h3", { text: `Tổng kết ngày ${s.day}` }),
    el("div", { class: "hero" },
      stat("Lợi nhuận ngày", money(s.profit), "doanh thu − giá vốn món đã bán − hao hụt"),
      stat("Doanh thu", money(s.revenue), `tiền âm ${money(s.amTe)}`), stat("Giá vốn", money(s.cogs)), stat("Hao hụt", money(s.waste), `${s.wasteItems.length} khoản`),
      stat("Chi chợ", money(s.spend)), stat("Tiền mặt", money(s.cashEnd), `đầu ngày ${money(s.cashStart)}`), stat("Hàng tồn", money(s.invValue)),
      stat("Danh tiếng", `người ${fmt(s.repEnd.nguoi, 2)} · ma ${fmt(s.repEnd.ma, 2)}`, `đầu ngày ${fmt(s.repStart.nguoi, 2)} · ${fmt(s.repStart.ma, 2)}`)),
    s.cooked.length ? table(["Mẻ", "Phần", "Điểm", "Vốn", "Đã bán"], s.cooked.map((c) => el("tr", {}, td(c.name), td(c.portions, "n"), td(fmt(c.score, 1), "n"), td(money(c.cost), "n"), td(s.sold[c.id] || 0, "n"))), [1, 2, 3, 4]) : null,
    s.wasteItems.length ? table(["Hao hụt", "Lý do", "Giá trị"], s.wasteItems.map((w) => el("tr", {}, td(w.name), td(w.reason), td(money(w.value), "n"))), [2]) : null,
    el("button", { class: "btn big", text: `Sang ngày ${G.day + 1}`, on: { click: () => run(() => D.nextDay(G)) } }));
}
function historyView() {
  const G = S.G; if (!G.days.length) return null;
  return el("details", { class: "log" }, el("summary", {}, `Các ngày đã qua (${G.days.length})`),
    table(["Ngày", "Doanh thu", "Tiền âm", "Giá vốn", "Hao hụt", "Lợi nhuận", "Khách phục vụ", "Danh tiếng người", "Danh tiếng ma"],
      G.days.map((s) => el("tr", {}, td(s.day, "n"), td(money(s.revenue), "n"), td(money(s.amTe), "n"), td(money(s.cogs), "n"), td(money(s.waste), "n"), td(money(s.profit), "n"),
        td(`${s.served.nguoi + s.served.ma}/${s.customers.nguoi + s.customers.ma}`, "n"), td(fmt(s.repEnd.nguoi, 2), "n"), td(fmt(s.repEnd.ma, 2), "n"))), [0, 1, 2, 3, 4, 5, 6, 7, 8]));
}
function logView() {
  const G = S.G; const items = G.log.slice(-40).reverse();
  return el("details", { class: "log" }, el("summary", {}, "Nhật ký"), el("ol", { reversed: true }, items.map((x) => el("li", {}, `Ngày ${x.day} ${D.fmtH(x.hour)}: ${x.text}`))));
}

/** button for the free kitchen result: put that batch on today's counter, taking its ingredients from stock */
export function offerBatchButton(dishId, script, after) {
  const G = S.G; if (!G || G.phase !== "cook") return null;
  return el("button", { class: "btn", text: "Đưa mẻ này vào quầy Quán một ngày (trừ kho)", on: { click: () => {
    try { const b = D.cookDish(G, dishId, 0, script); persist(); alert(`Đã đưa ${b.portions} phần ${b.name} (${fmt(b.score, 1)} điểm theo độ tươi trong kho) vào quầy.`); after?.(); }
    catch (e) { alert(e.message); } } } });
}
export function refreshDay() { if (S.root && S.G) render(); }
