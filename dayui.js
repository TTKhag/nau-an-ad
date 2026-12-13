// "Quán một ngày" screen v8: a free day (supermarket, cupboards, kitchen in any order) -> night shop -> summary. Logic lives in day.js.
import * as D from "./day.js?v=8.0";
import { ingredientPicker, CAT_ORDER } from "./picker.js?v=8.0";

const SAVE_KEY = "qad8-game";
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
const freshCls = (lab) => ({ "Tươi": "good", "Giảm tươi": "", "Kém tươi": "warn", "Hư hỏng": "bad" }[lab] || "");
const gOrMl = (ing) => (S.data.dm[ing]?.liquid ? "ml" : "g");
const ZONE_TABS = ["ngoai", "kho", "mat", "dong", "nuoc"];

const S = { data: null, cfg: null, P: null, G: null, root: null, msg: "", err: "", tab: "", zoneTab: "ngoai", pickIng: "", planDish: "", planSize: 1, planN: 1, cookDish: "", cookSize: 1, selling: false };

export function initDay(root, data, cfg, P) {
  Object.assign(S, { data, cfg, P, root, G: null, msg: "", err: "" });
  if (!P) { root.replaceChildren(el("p", { class: "err" }, 'File này chưa có tham số siêu thị của bản 8 (sheet "Tham số quán"). Dùng file mặc định mới.')); return; }
  try { const saved = localStorage.getItem(SAVE_KEY); if (saved) S.G = D.loadGame(data, cfg, P, saved); } catch { S.G = null; }
  render();
}
export const dayGame = () => S.G;
function persist() { try { localStorage.setItem(SAVE_KEY, D.saveGame(S.G)); } catch { /* storage blocked: game still runs */ } }
function run(fn, okMsg) {
  S.err = ""; S.msg = "";
  try { const r = fn(); if (okMsg) S.msg = typeof okMsg === "function" ? okMsg(r) : okMsg; persist(); } catch (e) { S.err = e.message; }
  render();
}
/** sections by ingredient category, in the order of the 14 classes */
function byCat(items, catOf, renderRows, heads, num, open = true) {
  const groups = {};
  for (const it of items) (groups[catOf(it)] ||= []).push(it);
  const cats = Object.keys(groups).sort((a, b) => ((CAT_ORDER.indexOf(a) + 1) || 99) - ((CAT_ORDER.indexOf(b) + 1) || 99));
  return cats.map((c) => el("details", { class: "cat-sec", open }, el("summary", {}, el("b", { text: c }), ` (${groups[c].length})`), table(heads, renderRows(groups[c]), num)));
}

// ---------------------------------------------------------------- layout
function render() {
  const G = S.G;
  if (!G) { S.root.replaceChildren(startScreen()); return; }
  const where = G.phase === "day" ? (G.where === "market" ? "Ở siêu thị" : "Ở nhà") : G.phase === "close" ? "Đã đóng quán" : "Tổng kết";
  const top = el("div", { class: "clock day-bar" },
    el("b", { text: `Ngày ${G.day} (${D.dateOf(G, G.day)}) · ${D.fmtH(G.hour)} · ${where}` }),
    el("span", {}, `Tiền: ${money(G.cash)}`), el("span", {}, `Tiền âm: ${money(G.amTe)}`),
    el("span", { title: "Danh tiếng 0,3-2; 1 là bình thường" }, `Danh tiếng: người ${fmt(G.rep.nguoi, 2)} · ma ${fmt(G.rep.ma, 2)}`),
    el("span", { class: "row gap" },
      el("button", { class: "btn ghost small", text: "Tải tiến trình (.json)", on: { click: download } }),
      el("label", { class: "btn ghost small file" }, "Nạp tiến trình", el("input", { type: "file", accept: ".json", hidden: true, on: { change: upload } })),
      el("button", { class: "btn ghost small", text: "Chơi lại", on: { click: () => { if (confirm("Xóa tiến trình hiện tại và chơi lại từ ngày 1?")) { S.G = null; localStorage.removeItem(SAVE_KEY); render(); } } } })));
  const note = el("div", {}, S.err ? el("p", { class: "err", role: "alert", text: S.err }) : null, S.msg ? el("p", { class: "good", text: S.msg }) : null);
  let body;
  if (G.phase === "day") body = S.selling ? sellView() : dayView();
  else if (G.phase === "close") body = closeView();
  else body = summaryView();
  S.root.replaceChildren(...[top, note, body, historyView(), logView()].filter(Boolean));
}
function startScreen() {
  const seed = el("input", { type: "number", class: "num-in in", value: Math.floor(Math.random() * 9000) + 1000 });
  return el("div", {},
    el("p", {}, `Ban ngày (từ ${D.fmtH(S.P.wakeHour)} tới ${D.fmtH(S.P.sellOpen)}) bạn tự do: ra siêu thị mua hàng đóng gói (mỗi gói có mã, NSX, HSD), về cất vào tủ khô, ngăn mát, ngăn đông, rã đông, nấu; thiếu gì thì ra siêu thị mua tiếp. Tối mở quán bán cho khách người và khách ma, khuya tổng kết. Tiền, hàng trong tủ, món thừa và danh tiếng mang sang ngày sau.`),
    el("p", { class: "desc" }, `Vốn đầu: ${money(S.P.startCash)}. Tủ khô có sẵn ít đồ khô. Siêu thị mở ${D.fmtH(S.P.storeOpen)}-${D.fmtH(S.P.storeClose)}. Mọi tham số ở sheet Tham số quán.`),
    el("div", { class: "row gap wrap-gap" }, el("label", { class: "inline" }, "Hạt giống (cùng số thì cùng giá, cùng hàng, cùng dòng khách)", seed),
      el("button", { class: "btn big", text: "Bắt đầu ngày 1", on: { click: () => { S.G = D.newGame(S.data, S.cfg, S.P, Number(seed.value) || 1); S.tab = ""; persist(); render(); } } })),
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

// ---------------------------------------------------------------- the free day
function dayView() {
  const G = S.G, atMarket = G.where === "market";
  if (atMarket) S.tab = "market";
  else if (!S.tab || S.tab === "market") S.tab = "tu";
  const waitSel = el("select", { class: "in", "aria-label": "Chờ bao lâu" }, [0.5, 1, 2, 3, 4].map((h) => el("option", { value: h, text: `${fmt(h, 1)} giờ` })));
  const actions = el("div", { class: "panel day-actions" },
    atMarket
      ? el("button", { class: "btn", text: `Về nhà (tính tiền ${S.P.shopHours * 60} phút, đường ${S.P.tripHours * 60} phút)`, on: { click: () => run(() => { D.goHome(G); S.tab = "tu"; S.zoneTab = "ngoai"; }) } })
      : el("button", { class: "btn", text: `Ra siêu thị (đi ${S.P.tripHours * 60} phút)`, disabled: !(G.hour + S.P.tripHours < Math.min(S.P.storeClose, S.P.sellOpen)), on: { click: () => run(() => { D.goToMarket(G); S.tab = "market"; }) } }),
    el("span", { class: "row gap" }, el("span", { class: "desc", text: "Chờ" }), waitSel, el("button", { class: "btn ghost", text: "Chờ", disabled: atMarket, on: { click: () => run(() => D.wait(G, Number(waitSel.value))) } })),
    el("button", { class: "btn big", text: `Mở quán (${D.fmtH(S.P.sellOpen)})`, disabled: atMarket, on: { click: () => { S.selling = true; render(); } } }),
    el("span", { class: "desc", text: `Siêu thị ${D.fmtH(S.P.storeOpen)}-${D.fmtH(S.P.storeClose)}; từ ${D.fmtH(S.P.eveningHour)} thịt, cá, rau giảm ${Math.round((1 - S.P.eveningDiscount) * 100)} %, từ ${D.fmtH(S.P.nightHour)} giảm ${Math.round((1 - S.P.nightDiscount) * 100)} %. Bếp: ${G.burners.map((t, i) => `họng ${i + 1} rảnh ${D.fmtH(Math.max(t, G.hour))}`).join(", ")}.` }));
  const tabs = el("div", { class: "chips day-tabs", role: "tablist" },
    [["market", "Siêu thị"], ["tu", "Tủ và bàn bếp"], ["bep", "Bếp"]].map(([k, n]) => {
      const off = k === "market" ? !atMarket : atMarket;
      return el("button", { class: "chip" + (S.tab === k ? " on" : ""), type: "button", disabled: off, title: off ? (k === "market" ? "Ra siêu thị trước" : "Về nhà trước") : "", on: { click: () => { S.tab = k; render(); } } }, n);
    }));
  const body = { market: marketView, tu: cupboardView, bep: kitchenView }[S.tab]();
  return el("div", {}, actions, tabs, body);
}

// ---------------------------------------------------------------- shopping list (market) and cooking plan (kitchen)
function planPanel(forMarket) {
  const G = S.G;
  const id = forMarket ? S.planDish : S.cookDish, size = forMarket ? S.planSize : S.cookSize;
  const wrap = el("div", { class: "panel" }, el("h3", { text: forMarket ? "Danh sách cần mua theo món" : "Nấu" }),
    el("div", { class: "row gap wrap-gap" }, dishSelect(id, (v) => { if (forMarket) S.planDish = v; else S.cookDish = v; render(); }),
      sizeSelect(size, (v) => { if (forMarket) S.planSize = v; else S.cookSize = v; render(); }),
      forMarket ? el("label", { class: "inline" }, "Số mẻ", el("input", { type: "number", class: "num-in in", min: 1, max: 6, value: S.planN, on: { change: (e) => { S.planN = Math.max(1, Math.min(6, Number(e.target.value) || 1)); render(); } } })) : null));
  if (!id) return wrap;
  let p; try { p = D.planDish(G, id, size); } catch (e) { wrap.append(el("p", { class: "err", text: e.message })); return wrap; }
  const n = forMarket ? S.planN : 1;
  const rows = p.need.map((x) => {
    const need = x.need * n, miss = Math.max(0, need - x.have), s = forMarket ? D.stall(G, x.ing) : null;
    const units = s && miss > 0 ? Math.min(s.left, Math.max(s.step, Math.ceil(miss / s.unitG / s.step) * s.step)) : 0;
    return { ...x, need, miss, s, units };
  });
  if (forMarket) {
    const cost = rows.reduce((t, r) => t + (r.units ? r.units * (r.s.rows.find((q) => q.left > 0)?.priceUnit || 0) : 0), 0);
    wrap.append(...byCat(rows, (r) => r.cat, (rs) => rs.map((r) => el("tr", {},
      td(r.ing), td(`${fmt(r.need)} ${gOrMl(r.ing)}`, "n"), td(fmt(r.have), "n"), td(r.miss > 0 ? fmt(r.miss) : "đủ", r.miss > 0 ? "n warn" : "n good"),
      td(r.units ? `${fmt(r.units, 1)} ${r.s.buyUnit}` : r.miss > 0 ? "hết hàng" : "", "n"))), ["Nguyên liệu", "Cần", "Có ở nhà", "Thiếu", "Mua"], [1, 2, 3, 4]),
      el("div", { class: "row gap wrap-gap" }, el("span", {}, `Mua thêm khoảng ${money(cost)} (lô NSX mới nhất trước).`),
        el("button", { class: "btn", text: "Mua đủ danh sách", disabled: !rows.some((r) => r.units), on: { click: () => run(() => { let k = 0; for (const r of rows) if (r.units) { D.buyFresh(G, r.ing, r.units); k++; } return k; }, (k) => `Đã mua ${k} thứ, để trong túi.`) } })));
  } else {
    const d = S.data.dishes.find((x) => x.id === id);
    wrap.append(...[el("p", { class: "desc" }, `Thời gian mẻ: ${fmt(p.minutes)} phút. Nấu xong giữ nóng tới lúc bán thì mất ${fmt(S.P.holdLoss?.[d?.method] ?? S.P.holdLossDefault, 1)} điểm mỗi giờ (cách nấu ${d?.method}), nên nấu gần giờ mở quán.`),
      ...byCat(rows, (r) => r.cat, (rs) => rs.map((r) => el("tr", {},
        td(r.ing), td(`${fmt(r.need)} ${gOrMl(r.ing)}`, "n"), td(fmt(r.have), r.have < r.need - 0.5 ? "n bad" : "n good"),
        td(r.use.map((u) => `${u.lot.code} (${fmt(u.g)} ${gOrMl(r.ing)}, ${D.ZONES[u.lot.zone]})`).join("; ") || "–", "small"),
        td(r.warn.length ? el("span", { class: r.warn.some((w) => w !== "đang đông") ? "bad" : "warn", text: r.warn.join(", ") }) : ""))),
      ["Nguyên liệu", "Cần", "Có", "Gói sẽ lấy (hết hạn trước dùng trước)", "Cảnh báo"], [1, 2]),
      p.short.length ? el("p", { class: "err" }, `Thiếu ${p.short.map((x) => x.ing).join(", ")}. Ra siêu thị mua thêm.`) : null,
      rows.some((r) => r.warn.includes("đang đông")) ? el("p", { class: "warn" }, "Có gói đang đông: nấu theo thời gian chuẩn thì trong chưa chín (USDA: nấu đồ đông lâu hơn khoảng 50 %). Nên rã đông trước.") : null,
      el("button", { class: "btn", text: "Nấu mẻ này", disabled: p.short.length > 0, on: { click: () => run(() => D.cookDish(G, id, size), (b) => `${b.name}: ${b.portions} phần, ${fmt(b.score, 1)} điểm, xong ${D.fmtH(b.ready)}${b.risk > 0.005 ? `; rủi ro người ăn ${fmt(b.risk * 100)} % mỗi phần` : ""}.`) } })].filter(Boolean));
  }
  return wrap;
}
const dishList = () => S.data.dishes.filter((d) => S.cfg.scripts[d.id]);
function dishSelect(value, onchange) {
  return el("select", { class: "in", on: { change: (e) => onchange(e.target.value) } }, el("option", { value: "", text: "Chọn món" }),
    dishList().map((d) => el("option", { value: d.id, text: `${d.id} ${d.name}`, selected: d.id === value })));
}
const sizeSelect = (value, onchange) => el("select", { class: "in", on: { change: (e) => onchange(Number(e.target.value)) } },
  D.BATCH_SIZES.map((s) => el("option", { value: s, text: s === 1 ? "Một mẻ chuẩn" : "Nửa mẻ", selected: s === value })));

// ---------------------------------------------------------------- supermarket
function marketView() {
  const G = S.G;
  const picker = ingredientPicker({ data: S.data, filter: (n) => !!D.stall(G, n),
    highlight: S.planDish ? D.planDish(G, S.planDish, S.planSize).need.map((x) => x.ing) : [],
    info: (n) => { const s = D.stall(G, n), r = s.rows.find((x) => x.left > 0); return r ? `${money(r.priceUnit)}/${s.buyUnit}${r.disc < 1 ? ` (−${Math.round((1 - r.disc) * 100)} %)` : ""} · còn ${fmt(s.left, 1)}` : "hết hàng"; },
    onPick: (n) => { S.pickIng = n; render(); } });
  return el("div", { class: "day-grid" },
    el("div", {}, el("div", { class: "panel" }, el("h3", { text: "Kệ hàng theo danh mục" }), picker), planPanel(true)),
    el("div", {}, shelfPanel(), bagPanel()));
}
function shelfPanel() {
  const G = S.G, s = S.pickIng ? D.stall(G, S.pickIng) : null;
  const box = el("div", { class: "panel" }, el("h3", { text: "Kệ" }));
  if (!s) { box.append(el("p", { class: "desc", text: "Chọn một nguyên liệu ở danh mục để xem các lô NSX, HSD, giá, độ tươi." })); return box; }
  box.append(el("p", {}, el("b", { text: s.ing }), ` · mã ${s.sku} · ${s.cat}${s.sub ? " · " + s.sub : ""}`),
    el("p", { class: "desc" }, `Bán theo ${s.buyUnit} (${fmt(s.unitG)} ${gOrMl(s.ing)}); giá chuẩn ${money(s.base)}, hôm nay ${s.change >= 0 ? "+" : ""}${fmt(s.change * 100)} %. Nhãn: ${s.label === "mat" ? `bảo quản lạnh 0-${S.P.fridgeT} °C` : "nơi khô ráo, thoáng mát"}. Ở nhà đang có ${fmt(D.stockOf(G, s.ing))} ${gOrMl(s.ing)}.`),
    table(["NSX", "HSD", "Độ tươi", "Giá", "Còn", "Mua"], s.rows.map((r) => {
      const q = el("input", { type: "number", class: "num-in in", min: s.step, step: s.step, value: s.step, "aria-label": "Số lượng" });
      const lab = D.freshLabel(G, r.fresh);
      return el("tr", {}, td(D.dateOf(G, r.nsx)), td(`${D.dateOf(G, r.hsd)} (còn ${r.hsdLeft} ngày)`, r.hsdLeft <= 1 ? "warn" : ""),
        td(el("span", { class: freshCls(lab), text: `${fmt(r.fresh)} ${lab}` })), td(`${money(r.priceUnit)}${r.disc < 1 ? ` (−${Math.round((1 - r.disc) * 100)} %)` : ""}`, "n"),
        td(fmt(r.left, 1), "n"), td(r.left > 0 ? el("span", { class: "row gap" }, q, el("button", { class: "btn small", text: "Mua", on: { click: () => run(() => D.buy(G, s.ing, Number(q.value), r.i), (p) => `Đã mua ${p.length} gói ${s.ing} (NSX ${D.dateOf(G, r.nsx)}).`) } })) : "hết"));
    }), [3, 4]));
  return box;
}
function bagPanel() {
  const G = S.G, bag = G.lots.filter((l) => l.zone === "tui");
  return el("div", { class: "panel" }, el("h3", { text: `Túi đi chợ (${bag.length} gói)` }),
    bag.length ? byCat(groupPacks(bag), (g) => g.cat, (gs) => gs.map((g) => el("tr", {}, td(g.name), td(g.codes, "small"), td(D.dateOf(G, g.hsd)), td(money(g.cost), "n"))), ["Hàng", "Mã gói", "HSD", "Tiền"], [3])
      : el("p", { class: "desc", text: "Chưa mua gì." }),
    el("p", {}, `Đã chi hôm nay: ${money(G.stats.spend)}`));
}
/** identical packages (same ingredient, production date, place, frozen state) shown on one row */
function groupPacks(lots) {
  const G = S.G, m = new Map();
  for (const l of lots) {
    const key = l.kind === "dish" ? l.id : `${l.ing}|${l.nsx}|${l.zone}|${Math.round((l.ice || 0) * 10)}|${l.boughtDay}`;
    let g = m.get(key);
    if (!g) { g = { key, lots: [], cat: l.kind === "dish" ? "Món đã nấu" : D.catOf(G, l.ing), hsd: l.hsd, grams: 0, cost: 0 }; m.set(key, g); }
    g.lots.push(l); g.grams += l.grams || 0; g.cost += l.kind === "dish" ? l.costPortion * l.portions : l.unitCostG * l.grams;
  }
  for (const g of m.values()) {
    const l = g.lots[0];
    g.name = l.kind === "dish" ? D.lotName(G, l) : `${g.lots.length > 1 ? g.lots.length + " gói " : ""}${l.ing} ${fmt(g.grams)} ${gOrMl(l.ing)}`;
    g.codes = g.lots.length > 1 ? `${l.code} … +${g.lots.length - 1}` : l.code;
  }
  return [...m.values()];
}

// ---------------------------------------------------------------- cupboards
function cupboardView() {
  const G = S.G;
  const tabsZ = ["ngoai", "kho", "mat", "dong", ...(G.lots.some((l) => l.zone === "nuoc") ? ["nuoc"] : [])];
  if (!tabsZ.includes(S.zoneTab)) S.zoneTab = "ngoai";
  const bars = el("div", { class: "hero zones" }, tabsZ.map((z) => {
    const used = D.zoneUse(G, z), cap = D.zoneCap(G, z), n = G.lots.filter((l) => l.zone === z).length;
    return el("button", { class: "stat zone-stat" + (S.zoneTab === z ? " on" : ""), type: "button", on: { click: () => { S.zoneTab = z; render(); } } },
      el("div", { class: "desc", text: `${D.ZONES[z]} · ${n} gói` }), el("b", { text: `${fmt(used, 1)} / ${fmt(cap)} lít` }),
      el("div", { class: "bar" }, el("span", { style: `width:${Math.min(100, (used / cap) * 100)}%;background:${used / cap > 0.9 ? "var(--bad)" : "var(--accent)"}` })));
  }));
  const z = S.zoneTab, lots = G.lots.filter((l) => l.zone === z);
  const head = el("div", { class: "row gap wrap-gap" }, el("h3", { text: D.ZONES[z] }),
    z === "ngoai" && lots.some((l) => l.kind === "raw") ? el("button", { class: "btn", text: "Cất tự động theo nhãn", title: "Đồ nhãn ghi bảo quản lạnh vào ngăn mát (đầy thì ngăn đông), đồ khô vào tủ khô", on: { click: () => run(() => D.autoStore(G), (r) => `Đã cất ${r.filter((x) => x.ok).length}/${r.length} gói.`) } }) : null);
  const hint = el("p", { class: "hint" }, {
    ngoai: `Đồ trên bàn bếp ở ${S.P.ambientDay} °C ban ngày: thịt, cá, trứng, đậu hũ quá ${S.P.dangerHours} giờ (${S.P.dangerHoursHot} giờ khi trên 32 °C) thì không an toàn; đồ khô để ngoài hút ẩm, nhanh hỏng. Cất vào tủ thì gói rời khỏi bàn.`,
    kho: "Tủ khô ở nhiệt độ phòng, khô, tối: hợp đồ khô, gia vị, gạo, củ hành tỏi. Thịt cá để đây vẫn tính giờ ngoài tủ lạnh.",
    mat: `Ngăn mát ${S.P.fridgeT} °C. Mỗi nguyên liệu một hạn (thịt bò vài ngày, ớt hai tuần). Rã đông đồ đông ở đây mất khoảng một ngày.`,
    dong: `Ngăn đông ${S.P.freezerT} °C. Mới cho vào thì chưa đông: gói thịt dày 3 cm cần khoảng 9-11 giờ mới đông cứng. Đồ đông giữ lâu nhưng trần độ tươi giảm (rau lá nát). Nấu đồ chưa rã đông thì trong lâu chín.`,
    nuoc: "Ngâm túi kín trong nước lạnh, thay nước 30 phút một lần (USDA): gói 0,5-1 kg tan trong khoảng 1-2 giờ. Tan rồi phải nấu ngay.",
  }[z]);
  const rows = (gs) => gs.map((g) => {
    const l = g.lots[0], F = D.freshOf(G, l), lab = l.kind === "dish" ? (l.A >= 1 ? "Hư hỏng" : "Còn dùng") : D.freshLabel(G, F);
    const risk = Math.max(...g.lots.map((x) => D.lotRisk(G, x)), l.risk || 0);
    const watch = l.kind === "dish" || D.perishable(G, l.ing);
    const safety = !watch ? "" : D.unsafe(G, l) ? el("span", { class: "bad", text: `Ngoài tủ ${fmt(l.outH, 1)} giờ: không an toàn` }) : l.outH > 0.05 ? el("span", { class: "warn", text: `Ngoài tủ ${fmt(l.outH, 1)} giờ` }) : "";
    const move = el("select", { class: "in small", "aria-label": "Chuyển tới" }, ["ngoai", "kho", "mat", "dong", ...(l.ice > 0 ? ["nuoc"] : [])].filter((x) => x !== z).map((x) => el("option", { value: x, text: D.ZONES[x] })));
    return el("tr", {},
      td(g.name), td(g.codes, "small"), td(l.kind === "dish" ? D.dateOf(G, l.nsx) : `${D.dateOf(G, l.nsx)} (${D.ageDays(G, l)} ngày)`),
      td(D.dateOf(G, l.hsd), D.labelLeft(G, l) < 0 ? "bad" : D.labelLeft(G, l) <= 1 ? "warn" : ""),
      td(el("span", { class: freshCls(lab), text: l.kind === "dish" ? lab : `${fmt(F)} ${lab}` })), td(fmt(D.daysLeft(G, l), 1), "n"),
      td(l.kind === "raw" ? D.iceLabel(l) : l.frozen ? "Đông" : ""), td(el("span", {}, safety, risk > 0.005 ? el("span", { class: "bad", text: ` rủi ro ${fmt(risk * 100)} %` }) : "")),
      td(money(g.cost), "n"),
      td(el("span", { class: "row gap" }, move,
        el("button", { class: "btn ghost small", text: "Chuyển", on: { click: () => run(() => D.storeMany(G, g.lots.map((x) => x.id), move.value), `Đã chuyển ${g.lots.length} gói tới ${D.ZONES[move.value]}.`) } }),
        l.ice > 0.01 ? el("button", { class: "btn ghost small", text: "Rã vi sóng", title: `Khoảng ${S.P.microMinPer500g} phút mỗi 500 g; rìa hơi chín, phải nấu ngay`, on: { click: () => run(() => { let m = 0; for (const x of g.lots) m += D.thawMicrowave(G, x.id); return m; }, (m) => `Rã đông xong (${fmt(m)} phút).`) } }) : null,
        el("button", { class: "btn ghost small", text: "Bỏ", on: { click: () => { if (confirm(`Bỏ ${g.name}?`)) run(() => { for (const x of g.lots) D.discard(G, x.id); }); } } }))));
  });
  return el("div", {}, bars, el("div", { class: "panel" }, head, hint,
    lots.length ? byCat(groupPacks(lots), (g) => g.cat, rows, ["Hàng", "Mã gói", "NSX (tuổi)", "HSD", "Độ tươi", "Còn dùng (ngày)", "Đông", "An toàn", "Giá trị", ""], [5, 8])
      : el("p", { class: "desc", text: z === "ngoai" ? "Bàn bếp trống." : "Trống." })));
}

// ---------------------------------------------------------------- kitchen
function kitchenView() {
  const G = S.G;
  const left = G.lots.filter((l) => l.kind === "dish");
  return el("div", {}, planPanel(false),
    el("div", { class: "panel" }, el("h3", { text: "Mẻ đã nấu hôm nay" }), batchTable(false)),
    left.length ? el("div", { class: "panel" }, el("h3", { text: "Món thừa" }),
      table(["Món", "Phần", "Điểm lúc nấu", "Đang ở", "Còn (ngày)", "Rủi ro", ""], left.map((l) => {
        const rk = Math.max(D.lotRisk(G, l), l.risk || 0);
        return el("tr", {}, td(l.name), td(l.portions, "n"), td(fmt(l.score, 1), "n"), td(D.ZONES[l.zone]), td(fmt(D.daysLeft(G, l), 1), "n"), td(rk > 0.005 ? `${fmt(rk * 100)} %` : "", "n bad"),
          td(el("button", { class: "btn ghost small", text: `Hâm để bán (−${S.P.reheatLoss} điểm)`, on: { click: () => run(() => D.reheat(G, l.id)) } })));
      }), [1, 2, 4, 5])) : null);
}
function batchTable(withPrice) {
  const G = S.G;
  if (!G.batches.length) return el("p", { class: "desc", text: "Chưa nấu mẻ nào." });
  return table(["Món", "Phần", "Còn", "Điểm", "Xong lúc", `Điểm lúc ${D.fmtH(S.P.sellOpen + 1)}`, "Rủi ro", "Vốn/phần", withPrice ? "Giá bán" : "Giá gợi ý", withPrice ? "Khách quen trả" : ""], G.batches.map((b) => {
    const d = S.data.dishes.find((x) => x.id === b.dishId);
    const price = withPrice ? el("input", { type: "number", class: "num-in in", step: S.data.P.STEP, value: b.price, on: { change: (e) => { D.setPrice(G, b.id, Number(e.target.value)); persist(); render(); } } }) : money(b.price);
    const later = D.scoreAt(G, b, S.P.sellOpen + 1);
    return el("tr", {}, td(b.name + (b.reheated ? " (hâm lại)" : "")), td(b.portions, "n"), td(b.left, "n"), td(el("span", { class: b.score >= 80 ? "good" : b.score >= 50 ? "warn" : "bad", text: fmt(b.score, 1) }), "n"),
      td(D.fmtH(b.ready), b.ready > S.P.sellOpen ? "n warn" : "n"), td(fmt(later, 1), later < b.score - 3 ? "n warn" : "n"), td(b.risk > 0.005 ? `${fmt(b.risk * 100)} %` : "", "n bad"),
      td(money(b.costPortion), "n"), td(price, "n"), td(withPrice ? money(d.ref) : "", "n"));
  }), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
}

// ---------------------------------------------------------------- night
function sellView() {
  const G = S.G;
  const counter = G.lots.filter((l) => l.zone === "ngoai" && l.kind === "raw" && D.perishable(G, l.ing));
  return el("div", { class: "panel" },
    el("h3", { text: `Đi bán ${D.fmtH(S.P.sellOpen)}-${D.fmtH(S.P.sellClose)}` }),
    el("p", { class: "hint" }, "Đặt giá từng mẻ (mặc định là giá khách quen ở quán ngoài đời). Mỗi khách có mức sẵn sàng trả riêng. Khách người đông giờ cơm tối, khách ma tới từ 21 giờ, đông giờ Tý, thích cháo, đồ luộc, ngại cay, trả tiền âm. Món có rủi ro thì khách có thể ngộ độc (người đòi lại tiền, danh tiếng giảm)."),
    counter.length ? el("p", { class: "warn" }, `Còn ${counter.length} gói đồ dễ hỏng trên bàn bếp: cất tủ trước khi mở quán, nếu không sẽ để ngoài cả đêm.`) : null,
    batchTable(true),
    el("div", { class: "row gap wrap-gap" }, el("button", { class: "btn ghost", text: "Quay lại ban ngày", on: { click: () => { S.selling = false; render(); } } }),
      el("button", { class: "btn big", text: "Mở cửa và bán tới khuya", disabled: !G.batches.length, on: { click: () => { S.selling = false; run(() => D.runNight(G)); } } })));
}
function closeView() {
  const G = S.G, st = G.stats, keep = {}, left = G.batches.filter((b) => b.left > 0), ev = st.events || [];
  const hours = Array.from({ length: S.P.sellClose - S.P.sellOpen }, (_, i) => S.P.sellOpen + i);
  const hourRows = hours.map((h) => { const e = ev.filter((x) => x.t >= h && x.t < h + 1);
    return el("tr", {}, td(D.fmtH(h)), td(e.filter((x) => x.type === "nguoi").length, "n"), td(e.filter((x) => x.type === "ma").length, "n"), td(e.filter((x) => x.what.startsWith("Ăn")).length, "n"),
      td(e.filter((x) => /Bỏ về|đóng/.test(x.what)).length, "n"), td(e.filter((x) => /hết/.test(x.what)).length, "n"), td(e.filter((x) => x.sick).length, "n")); });
  return el("div", { class: "panel" },
    el("h3", { text: "Đêm nay" }),
    el("div", { class: "hero" }, stat("Khách người", `${st.served.nguoi}/${st.customers.nguoi} được phục vụ`, `${st.leftWait.nguoi} bỏ về vì chờ, ${st.leftNoDish.nguoi} hụt món, ${st.notInterested.nguoi} không gọi, ${st.sick.nguoi} ngộ độc`),
      stat("Khách ma", `${st.served.ma}/${st.customers.ma} được phục vụ`, `${st.leftWait.ma} bỏ về, ${st.leftNoDish.ma} hụt món, ${st.notInterested.ma} không gọi, ${st.sick.ma} trúng độc âm`),
      stat("Doanh thu", money(st.revenue), `tiền âm ${money(st.amTe)}${st.refund ? `; trả lại ${money(st.refund)}` : ""}`), stat("Giá vốn món đã bán", money(st.cogs))),
    table(["Giờ", "Khách người", "Khách ma", "Được phục vụ", "Bỏ về", "Hụt món", "Ngộ độc"], hourRows, [1, 2, 3, 4, 5, 6]),
    el("details", { class: "log" }, el("summary", {}, `Từng khách (${ev.length})`), table(["Giờ", "Khách", "Việc", "Trả", "Chờ (phút)"],
      ev.map((e) => el("tr", { class: e.sick ? "bad" : "" }, td(D.fmtH(e.t)), td(e.type === "ma" ? "Ma" : "Người"), td(e.what), td(e.pay ? money(e.pay) : "", "n"), td(e.wait ?? "", "n"))), [3, 4])),
    el("h3", { text: "Món còn thừa" }),
    left.length ? table(["Món", "Còn", "Xử lý"], left.map((b) => {
      keep[b.id] = b.reheated ? "bo" : "mat";
      return el("tr", {}, td(b.name), td(b.left, "n"), td(el("select", { class: "in", on: { change: (e) => (keep[b.id] = e.target.value) } },
        el("option", { value: "mat", text: `Cất ngăn mát (${S.P.leftoverFridgeDays} ngày)`, selected: !b.reheated }), el("option", { value: "dong", text: "Cất ngăn đông" }),
        el("option", { value: "bo", text: "Bỏ", selected: b.reheated }))));
    }), [1]) : el("p", { class: "desc", text: "Bán hết." }),
    el("button", { class: "btn big", text: "Dọn quán, tổng kết ngày", on: { click: () => run(() => D.closeShop(G, keep)) } }));
}
function summaryView() {
  const G = S.G, s = G.days[G.days.length - 1];
  return el("div", { class: "panel" },
    el("h3", { text: `Tổng kết ngày ${s.day}` }),
    el("div", { class: "hero" },
      stat("Lợi nhuận ngày", money(s.profit), "doanh thu − giá vốn món đã bán − hao hụt"),
      stat("Doanh thu", money(s.revenue), `tiền âm ${money(s.amTe)}${s.refund ? `; đã trả lại ${money(s.refund)}` : ""}`), stat("Giá vốn", money(s.cogs)), stat("Hao hụt", money(s.waste), `${s.wasteItems.length} khoản`),
      stat("Chi siêu thị", money(s.spend), `${s.trips} lần đi`), stat("Tiền mặt", money(s.cashEnd), `đầu ngày ${money(s.cashStart)}`), stat("Hàng trong nhà", money(s.invValue), s.spoiled ? `${s.spoiled} gói đã hư hỏng: xem tủ` : ""),
      stat("Danh tiếng", `người ${fmt(s.repEnd.nguoi, 2)} · ma ${fmt(s.repEnd.ma, 2)}`, `đầu ngày ${fmt(s.repStart.nguoi, 2)} · ${fmt(s.repStart.ma, 2)}`)),
    s.cooked.length ? table(["Mẻ", "Phần", "Điểm", "Vốn", "Rủi ro", "Đã bán"], s.cooked.map((c) => el("tr", {}, td(c.name), td(c.portions, "n"), td(fmt(c.score, 1), "n"), td(money(c.cost), "n"), td(c.risk > 0.005 ? `${fmt(c.risk * 100)} %` : "", "n"), td(s.sold[c.id] || 0, "n"))), [1, 2, 3, 4, 5]) : null,
    s.wasteItems.length ? el("div", {}, el("h3", { text: "Hao hụt theo danh mục" }), ...byCat(s.wasteItems, (w) => w.cat || "Khác", (ws) => ws.map((w) => el("tr", {}, td(w.name), td(w.reason), td(money(w.value), "n"))), ["Hao hụt", "Lý do", "Giá trị"], [2])) : null,
    el("button", { class: "btn big", text: `Đi ngủ, sang ngày ${G.day + 1}`, on: { click: () => run(() => { D.nextDay(G); S.tab = ""; }) } }));
}
function historyView() {
  const G = S.G; if (!G.days.length) return null;
  return el("details", { class: "log" }, el("summary", {}, `Các ngày đã qua (${G.days.length})`),
    table(["Ngày", "Doanh thu", "Tiền âm", "Giá vốn", "Hao hụt", "Lợi nhuận", "Khách phục vụ", "Ngộ độc", "Danh tiếng người", "Danh tiếng ma"],
      G.days.map((s) => el("tr", {}, td(s.day, "n"), td(money(s.revenue), "n"), td(money(s.amTe), "n"), td(money(s.cogs), "n"), td(money(s.waste), "n"), td(money(s.profit), "n"),
        td(`${s.served.nguoi + s.served.ma}/${s.customers.nguoi + s.customers.ma}`, "n"), td(s.sick.nguoi + s.sick.ma, "n"), td(fmt(s.repEnd.nguoi, 2), "n"), td(fmt(s.repEnd.ma, 2), "n"))), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]));
}
function logView() {
  const items = S.G.log.slice(-40).reverse();
  return el("details", { class: "log" }, el("summary", {}, "Nhật ký"), el("ol", { reversed: true }, items.map((x) => el("li", {}, `Ngày ${x.day} ${D.fmtH(x.hour)}: ${x.text}`))));
}

/** button for the Bếp thử result: put that batch on today's counter, taking its ingredients from the packages at home */
export function offerBatchButton(dishId, script, after) {
  const G = S.G; if (!G || G.phase !== "day" || G.where !== "home") return null;
  return el("button", { class: "btn", text: "Đưa mẻ này vào quầy Quán một ngày (trừ hàng trong tủ)", on: { click: () => {
    try { const b = D.cookDish(G, dishId, 0, script); persist(); alert(`Đã đưa ${b.portions} phần ${b.name} (${fmt(b.score, 1)} điểm theo độ tươi, nhiệt độ hàng trong tủ) vào quầy.`); S.tab = "bep"; after?.(); }
    catch (e) { alert(e.message); } } } });
}
export function refreshDay() { if (S.root && S.G) render(); }
