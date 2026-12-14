// "Quán một ngày" screen v8: a free day (supermarket, cupboards, kitchen in any order) -> night shop -> summary. Logic lives in day.js.
import * as D from "./day.js?v=8.2";
import { ingredientPicker, CAT_ORDER } from "./picker.js?v=8.2";

const SAVE_KEY = "qad82-game";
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

const S = { data: null, cfg: null, P: null, G: null, root: null, msg: "", err: "", tab: "", zoneTab: "ngoai", pickIng: "", planDish: "", planSize: 1, planN: 1, cookDish: "", cookSize: 1, selling: false, pick: {} };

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
    el("p", {}, `Ban ngày (từ ${D.fmtH(S.P.wakeHour)} tới ${D.fmtH(S.P.sellOpen)}) bạn tự do: ra siêu thị chọn hàng vào giỏ, thanh toán (mỗi khay, hộp, bó có mã riêng, NSX, HSD), về cất vào tủ khô, ngăn mát, ngăn đông, rã đông, nấu; thiếu gì thì ra siêu thị mua tiếp. Tối mở quán bán cho khách người và khách ma, khuya tổng kết. Tiền, hàng trong tủ, món thừa và danh tiếng mang sang ngày sau.`),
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
      ? el("button", { class: "btn", text: `Về nhà (lựa hàng ${S.P.shopHours * 60} phút, đường ${S.P.tripHours * 60} phút)`, disabled: G.cart.length > 0, title: G.cart.length ? "Thanh toán hoặc bỏ hàng ra khỏi giỏ trước" : "", on: { click: () => run(() => { D.goHome(G); S.tab = "tu"; S.zoneTab = "ngoai"; }) } })
      : el("button", { class: "btn", text: `Ra siêu thị (đi ${S.P.tripHours * 60} phút)`, disabled: !(G.hour + S.P.tripHours < Math.min(S.P.storeClose, S.P.sellOpen)), on: { click: () => run(() => { D.goToMarket(G); S.tab = "market"; }) } }),
    el("span", { class: "row gap" }, el("span", { class: "desc", text: "Chờ" }), waitSel, el("button", { class: "btn ghost", text: "Chờ", disabled: atMarket, on: { click: () => run(() => D.wait(G, Number(waitSel.value))) } })),
    el("button", { class: "btn big", text: `Mở quán (${D.fmtH(S.P.sellOpen)})`, disabled: atMarket, on: { click: () => { S.selling = true; render(); } } }),
    atMarket && G.cart.length ? el("span", { class: "warn", text: `Giỏ còn ${G.cart.length} dòng hàng: thanh toán rồi mới về.` }) : null,
    el("span", { class: "desc", text: `Siêu thị ${D.fmtH(S.P.storeOpen)}-${D.fmtH(S.P.storeClose)}; hàng kém tươi có khuyến mãi. Bếp: ${G.burners.map((t, i) => `họng ${i + 1} rảnh ${D.fmtH(Math.max(t, G.hour))}`).join(", ")}.` }));
  const tabs = el("div", { class: "chips day-tabs", role: "tablist" },
    [["market", "Siêu thị"], ["tu", "Tủ và bàn bếp"], ["bep", "Bếp"]].map(([k, n]) => {
      const off = k === "market" ? !atMarket : atMarket;
      return el("button", { class: "chip" + (S.tab === k ? " on" : ""), type: "button", disabled: off, title: off ? (k === "market" ? "Ra siêu thị trước" : "Về nhà trước") : "", on: { click: () => { S.tab = k; render(); } } }, n);
    }));
  const body = { market: marketView, tu: cupboardView, bep: kitchenView }[S.tab]();
  return el("div", {}, actions, tabs, body);
}

// ---------------------------------------------------------------- shopping list (market) and cooking plan (kitchen)
const pkName = (l) => `${D.UNIT1[l.unit1] || l.unit1} ${fmt(l.q2)} ${D.UNIT2[l.unit2] || l.unit2}`;
const leftTxt = (l) => `${fmt(D.left2(l), 1)} ${D.UNIT2[l.unit2] || l.unit2}`;
function planPanel(forMarket) {
  const G = S.G;
  const id = forMarket ? S.planDish : S.cookDish;
  const wrap = el("div", { class: "panel" }, el("h3", { text: forMarket ? "Danh sách cần mua theo món" : "Nấu" }),
    el("div", { class: "row gap wrap-gap" }, dishSelect(id, (v) => { if (forMarket) S.planDish = v; else { S.cookDish = v; S.pick = {}; } render(); }),
      forMarket ? el("label", { class: "inline", title: "Chỉ để tính danh sách mua: lượng của bao nhiêu nồi chuẩn" }, "Mua cho số nồi chuẩn", el("input", { type: "number", class: "num-in in", min: 1, max: 6, value: S.planN, on: { change: (e) => { S.planN = Math.max(1, Math.min(6, Number(e.target.value) || 1)); render(); } } })) : null));
  if (!id) return wrap;
  if (forMarket) {
    let p; try { p = D.planDish(G, id); } catch (e) { wrap.append(el("p", { class: "err", text: e.message })); return wrap; }
    const cartG = (ing) => G.cart.filter((c) => c.ing === ing).reduce((t, c) => t + c.units * c.pack.g, 0);
    const rows = p.need.map((x) => ({ ...x, need: x.need * S.planN, inCart: cartG(x.ing), miss: Math.max(0, x.need * S.planN - x.have - cartG(x.ing)) }));
    wrap.append(...byCat(rows, (r) => r.cat, (rs) => rs.map((r) => el("tr", {},
      td(r.ing), td(`${fmt(r.need)} ${gOrMl(r.ing)}`, "n"), td(fmt(r.have), "n"), td(r.inCart ? fmt(r.inCart) : "", "n"), td(r.miss > 0 ? fmt(r.miss) : "đủ", r.miss > 0 ? "n warn" : "n good"))),
      ["Nguyên liệu", "Cần", "Có (nhà, túi)", "Trong giỏ", "Thiếu"], [1, 2, 3, 4]),
      el("button", { class: "btn", text: "Thêm phần thiếu vào giỏ", disabled: !rows.some((r) => r.miss > 0), title: "Lô mới nhất trước; khay lớn khi còn thiếu nhiều, khay vừa đủ cho phần cuối",
        on: { click: () => run(() => { let n = 0; for (const r of rows) if (r.miss > 0) n += D.cartFor(G, r.ing, r.miss); return n; }, (n) => `Đã thêm ${n} gói vào giỏ.`) } }));
    return wrap;
  }
  // kitchen: choose packages and amounts
  const pick = S.pick || (S.pick = {});
  const toGrams = () => { const o = {}; for (const [ing, m] of Object.entries(pick)) { o[ing] = {}; for (const [lid, q] of Object.entries(m)) { const l = G.lots.find((x) => x.id === lid); if (l) o[ing][lid] = q * D.gPer2(l); } } return o; };
  let p; try { p = D.planDish(G, id, toGrams()); } catch (e) { wrap.append(el("p", { class: "err", text: e.message })); return wrap; }
  const cap = S.P.maxPortionsDay, done = G.stats.portions || 0;
  wrap.append(el("p", { class: "desc" }, `Lấy nguyên liệu từ các khay như ngoài đời: gõ lượng lấy ở từng khay (mặc định gợi ý lượng của nồi chuẩn, khay hết hạn trước dùng trước). Số phần do lượng nguyên liệu quyết định. Lấy một phần thì phần còn lại ở nguyên trong khay. Trộn nhiều khay: độ tươi vào bếp = trung bình theo khối lượng.`),
    el("div", { class: "hero" }, stat("Ước tính", `${fmt(p.estBowls)} phần`, `nồi chuẩn ${p.stdBowls} phần`), stat("Số nồi", `${p.pots}`, `một nồi tối đa × ${fmt(p.range.hi, 2)} nồi chuẩn`),
      stat("Hôm nay đã nấu", `${done} / ${cap} phần`, "một người nấu tối đa mỗi ngày")),
    p.small ? el("p", { class: "warn" }, `Nồi ít (× ${fmt(p.potF, 2)} nồi chuẩn, dưới mức × ${fmt(p.range.lo, 2)}): nấu theo cách chuẩn dễ cạn, khét hoặc kém ngon.`) : null,
    done + p.estBowls > cap ? el("p", { class: "err" }, `Vượt sức một người trong ngày: còn nấu được khoảng ${Math.max(0, cap - done)} phần.`) : null,
    el("button", { class: "btn ghost small", text: "Gợi ý lại (hết hạn trước dùng trước)", on: { click: () => { S.pick = {}; render(); } } }));
  const sec = byCat(p.need, (x) => x.cat, (xs) => xs.flatMap((x) => {
    const used = Object.fromEntries(x.use.map((u) => [u.lot.id, u.g]));
    const head = el("tr", { class: "ing-row" }, td(el("b", { text: x.ing })), td(`nồi chuẩn ${fmt(x.std)} ${gOrMl(x.ing)}`, "n"), td(`lấy ${fmt(x.got)} (${fmt(x.ratio * 100)} %)`, x.got <= 0.5 ? "n bad" : "n"),
      td(x.Fmix === null ? "" : `độ tươi trung bình ${fmt(x.Fmix, 1)}`), td(x.warn.length ? el("span", { class: x.warn.some((w) => w !== "đang đông") ? "bad" : "warn", text: x.warn.join(", ") }) : ""), td(""));
    const lots = x.all.length ? x.all.map((l) => {
      const F = D.freshOf(G, l), lab = D.freshLabel(G, F);
      const val = pick[x.ing] ? (pick[x.ing][l.id] ?? 0) : +(((used[l.id] || 0) / D.gPer2(l)).toFixed(2));
      const inp = el("input", { type: "number", class: "num-in in", min: 0, max: +D.left2(l).toFixed(2), step: l.unit2 === "g" || l.unit2 === "ml" ? 10 : 1, value: val, "aria-label": `Lấy từ ${l.code}`,
        on: { change: (e) => { const cur = {}; for (const ll of x.all) cur[ll.id] = pick[x.ing] ? (pick[x.ing][ll.id] ?? 0) : (used[ll.id] || 0) / D.gPer2(ll); cur[l.id] = Math.max(0, Math.min(D.left2(l), Number(e.target.value) || 0)); pick[x.ing] = cur; render(); } } });
      return el("tr", { class: "pack-row", "data-ing": x.ing }, td(l.code, "small"), td(`${pkName(l)}, còn ${leftTxt(l)}`), td(`HSD ${D.dateOf(G, l.hsd)} (còn ${D.labelLeft(G, l)} ngày)`, D.labelLeft(G, l) <= 1 ? "warn" : ""),
        td(el("span", { class: freshCls(lab), text: `${fmt(F)} ${lab}${l.ice > 0.05 ? ", " + D.iceLabel(l) : ""}` })), td(D.ZONES[l.zone], "small"), td(el("span", { class: "row gap" }, "Lấy", inp, D.UNIT2[l.unit2] || "")));
    }) : [el("tr", {}, td(el("span", { class: "bad", text: "Không có trong nhà: ra siêu thị mua" })), td(""), td(""), td(""), td(""), td(""))];
    return [head, ...lots];
  }), ["Gói / nguyên liệu", "", "", "Độ tươi", "Ở đâu / cảnh báo", "Lấy"], []);
  wrap.append(...sec, ...[
    p.short.length ? el("p", { class: "err" }, `Chưa lấy: ${p.short.map((x) => x.ing).join(", ")}. Món theo công thức cần đủ các nguyên liệu; thiếu thì ra siêu thị mua.`) : null,
    p.need.some((x) => x.warn.includes("đang đông")) ? el("p", { class: "warn" }, "Có gói đang đông: nấu theo thời gian chuẩn thì trong chưa chín (USDA: nấu đồ đông lâu hơn khoảng 50 %). Nên rã đông trước.") : null,
    el("button", { class: "btn", text: "Nấu", disabled: p.short.length > 0, on: { click: () => run(() => { const b = D.cookDish(G, id, toGrams()); S.pick = {}; return b; },
      (b) => `${b.name}: ${b.portions} phần, ${fmt(b.score, 1)} điểm, xong ${D.fmtH(b.ready)}${b.risk > 0.005 ? `; rủi ro người ăn ${fmt(b.risk * 100)} % mỗi phần` : ""}.`) } })].filter(Boolean));
  return wrap;
}
const dishList = () => S.data.dishes.filter((d) => S.cfg.scripts[d.id]);
function dishSelect(value, onchange) {
  return el("select", { class: "in", on: { change: (e) => onchange(e.target.value) } }, el("option", { value: "", text: "Chọn món" }),
    dishList().map((d) => el("option", { value: d.id, text: `${d.id} ${d.name}`, selected: d.id === value })));
}

// ---------------------------------------------------------------- supermarket
function marketView() {
  const G = S.G;
  const picker = ingredientPicker({ data: S.data, filter: (n) => !!D.stall(G, n),
    highlight: S.planDish ? D.planDish(G, S.planDish).need.map((x) => x.ing) : [],
    info: (n) => { const s = D.stall(G, n), r = s.rows.find((x) => x.left > 0); return r ? `${money(r.price)}/${D.packLabel(r.pack)}${r.promo.label ? ` (${r.promo.label})` : ""} · còn ${fmt(s.left)} gói` : "hết hàng"; },
    onPick: (n) => { S.pickIng = n; render(); } });
  return el("div", { class: "day-grid" },
    el("div", {}, el("div", { class: "panel" }, el("h3", { text: "Kệ hàng theo danh mục" }), picker), planPanel(true)),
    el("div", {}, shelfPanel(), cartPanel(), bagPanel()));
}
function shelfPanel() {
  const G = S.G, s = S.pickIng ? D.stall(G, S.pickIng) : null;
  const box = el("div", { class: "panel" }, el("h3", { text: "Kệ" }));
  if (!s) { box.append(el("p", { class: "desc", text: "Chọn một nguyên liệu ở danh mục để xem các cỡ gói, lô, NSX, HSD, giá, khuyến mãi." })); return box; }
  box.append(el("p", {}, el("b", { text: s.ing }), ` · ${s.item} · ${s.cat}${s.sub ? " · " + s.sub : ""}`),
    el("p", { class: "desc" }, `Giá hôm nay ${s.change >= 0 ? "+" : ""}${fmt(s.change * 100)} % so với giá chuẩn. Nhãn: ${s.label === "mat" ? `bảo quản lạnh 0-${S.P.fridgeT} °C` : "nơi khô ráo, thoáng mát"}. Ở nhà đang có ${fmt(D.stockOf(G, s.ing))} ${gOrMl(s.ing)}. Khuyến mãi khi độ tươi dưới ${S.P.promoFresh?.[0] ?? 70}.`),
    s.rows.length ? table(["Quy cách", "Mã lô", "NSX", "HSD", "Độ tươi", "Giá", "Còn", "Thêm vào giỏ"], s.rows.map((r) => {
      const q = el("input", { type: "number", class: "num-in in", min: 1, step: 1, value: 1, "aria-label": "Số gói" });
      const lab = D.freshLabel(G, r.fresh);
      return el("tr", {}, td(D.packLabel(r.pack)), td(r.code, "small"), td(D.dateOf(G, r.nsx)), td(`${D.dateOf(G, r.hsd)} (còn ${r.hsdLeft} ngày)`, r.hsdLeft <= 1 ? "warn" : ""),
        td(el("span", { class: freshCls(lab), text: `${fmt(r.fresh)} ${lab}` })),
        td(r.promo.label ? el("span", {}, el("s", { class: "desc", text: money(r.base) }), " ", el("b", { class: "good", text: money(r.price) }), ` ${r.promo.label}`) : money(r.price), "n"),
        td(fmt(r.left), "n"), td(r.left > 0 ? el("span", { class: "row gap" }, q, el("button", { class: "btn small", text: "Thêm", on: { click: () => run(() => D.addToCart(G, s.ing, r.i, Number(q.value)), `Đã thêm ${q.value} ${D.UNIT1[r.pack.unit1]} ${s.ing} vào giỏ.`) } })) : "hết"));
    }), [5, 6]) : el("p", { class: "desc", text: "Hết hàng." }));
  return box;
}
function cartPanel() {
  const G = S.G, tot = D.cartTotal(G);
  const box = el("div", { class: "panel cart" }, el("h3", { text: `Giỏ hàng (${G.cart.reduce((t, c) => t + c.units, 0)} gói)` }));
  if (!G.cart.length) { box.append(el("p", { class: "desc", text: "Giỏ trống." })); return box; }
  const items = G.cart.map((c, i) => ({ ...c, i, cat: D.catOf(G, c.ing) }));
  box.append(...byCat(items, (c) => c.cat, (cs) => cs.map((c) => el("tr", {}, td(`${c.ing} ${D.packLabel(c.pack)}`), td(c.code, "small"), td(`${money(c.price)}${c.promo ? ` (${c.promo})` : ""}`, "n"),
    td(el("span", { class: "row gap" }, el("button", { class: "btn ghost small", text: "−", title: "Bớt 1", on: { click: () => run(() => D.removeFromCart(G, c.i, 1)) } }), String(c.units),
      el("button", { class: "btn ghost small", text: "+", title: "Thêm 1", on: { click: () => run(() => D.addToCart(G, c.ing, c.row, 1)) } }))),
    td(money(c.price * c.units), "n"), td(el("button", { class: "btn ghost small", text: "Bỏ", on: { click: () => run(() => D.removeFromCart(G, c.i)) } })))), ["Hàng", "Mã lô", "Đơn giá", "Số gói", "Thành tiền", ""], [2, 4]),
    el("p", {}, el("b", { text: `Tổng: ${money(tot)}` }), ` · Tiền đang có ${money(G.cash)} · Còn lại sau thanh toán ${money(G.cash - tot)}`),
    el("button", { class: "btn big", text: "Thanh toán", on: { click: () => run(() => D.checkout(G), (p) => `Đã thanh toán ${p.length} gói, cho vào túi.`) } }));
  return box;
}
function bagPanel() {
  const G = S.G, bag = G.lots.filter((l) => l.zone === "tui");
  return el("div", { class: "panel" }, el("h3", { text: `Túi đã thanh toán (${bag.length} gói)` }),
    bag.length ? byCat(bag, (l) => D.catOf(G, l.ing), (ls) => ls.map((l) => el("tr", {}, td(l.code, "small"), td(`${l.ing} ${pkName(l)}`), td(D.dateOf(G, l.hsd)), td(money(l.cost), "n"))), ["Mã gói", "Hàng", "HSD", "Tiền"], [3])
      : el("p", { class: "desc", text: "Chưa thanh toán gói nào." }),
    el("p", {}, `Đã chi hôm nay: ${money(G.stats.spend)}`));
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
  const rows = (ls) => ls.sort((x, y) => (x.ing || x.name).localeCompare(y.ing || y.name, "vi") || x.hsd - y.hsd).map((l) => {
    const F = D.freshOf(G, l), lab = l.kind === "dish" ? (l.A >= 1 ? "Hư hỏng" : "Còn dùng") : D.freshLabel(G, F);
    const risk = Math.max(D.lotRisk(G, l), l.risk || 0);
    const watch = l.kind === "dish" || D.perishable(G, l.ing);
    const safety = !watch ? "" : D.unsafe(G, l) ? el("span", { class: "bad", text: `Ngoài tủ ${fmt(l.outH, 1)} giờ: không an toàn` }) : l.outH > 0.05 ? el("span", { class: "warn", text: `Ngoài tủ ${fmt(l.outH, 1)} giờ` }) : "";
    const move = el("select", { class: "in small", "aria-label": "Chuyển tới" }, ["ngoai", "kho", "mat", "dong", ...(l.ice > 0 ? ["nuoc"] : [])].filter((x) => x !== z).map((x) => el("option", { value: x, text: D.ZONES[x] })));
    const value = l.kind === "dish" ? l.costPortion * l.portions : l.unitCostG * l.grams;
    return el("tr", {},
      td(l.code, "small"), td(l.kind === "dish" ? `${l.portions} phần ${l.name}` : l.ing), td(l.kind === "dish" ? "hộp món" : pkName(l)), td(l.kind === "dish" ? "" : l.opened ? el("span", { class: "warn", text: `còn ${leftTxt(l)}` }) : "nguyên", "n"),
      td(l.kind === "dish" ? D.dateOf(G, l.nsx) : `${D.dateOf(G, l.nsx)} (${D.ageDays(G, l)} ngày)`),
      td(`${D.dateOf(G, l.hsd)} (còn ${D.labelLeft(G, l)} ngày)`, D.labelLeft(G, l) < 0 ? "bad" : D.labelLeft(G, l) <= 1 ? "warn" : ""),
      td(el("span", { class: freshCls(lab), text: l.kind === "dish" ? lab : `${fmt(F)} ${lab}` })), td(fmt(D.daysLeft(G, l), 1), "n"),
      td(l.kind === "raw" ? D.iceLabel(l) : l.frozen ? "Đông" : ""), td(el("span", {}, safety, risk > 0.005 ? el("span", { class: "bad", text: ` rủi ro ${fmt(risk * 100)} %` }) : "")),
      td(money(value), "n"),
      td(el("span", { class: "row gap" }, move,
        el("button", { class: "btn ghost small", text: "Chuyển", on: { click: () => run(() => D.storeMany(G, [l.id], move.value), `Đã chuyển ${l.code} tới ${D.ZONES[move.value]}.`) } }),
        l.ice > 0.01 ? el("button", { class: "btn ghost small", text: "Rã vi sóng", title: `Khoảng ${S.P.microMinPer500g} phút mỗi 500 g; rìa hơi chín, phải nấu ngay`, on: { click: () => run(() => D.thawMicrowave(G, l.id), (m) => `Rã đông xong (${fmt(m)} phút).`) } }) : null,
        el("button", { class: "btn ghost small", text: "Bỏ", on: { click: () => { if (confirm(`Bỏ ${l.code}?`)) run(() => D.discard(G, l.id)); } } }))));
  });
  return el("div", {}, bars, el("div", { class: "panel" }, head, hint,
    lots.length ? byCat(lots, (l) => (l.kind === "dish" ? "Món đã nấu" : D.catOf(G, l.ing)), rows, ["Mã gói", "Hàng", "Quy cách", "Còn", "NSX (tuổi)", "HSD", "Độ tươi", "Còn dùng (ngày)", "Đông", "An toàn", "Giá trị", ""], [3, 7, 10])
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
  return table(["Món", "Phần", "Còn", "Điểm", "Xong lúc", "Rủi ro", "Vốn/phần", withPrice ? "Giá bán" : "Giá gợi ý", withPrice ? "Khách quen trả" : ""], G.batches.map((b) => {
    const d = S.data.dishes.find((x) => x.id === b.dishId);
    const price = withPrice ? el("input", { type: "number", class: "num-in in", step: S.data.P.STEP, value: b.price, on: { change: (e) => { D.setPrice(G, b.id, Number(e.target.value)); persist(); render(); } } }) : money(b.price);
    return el("tr", {}, td(b.name + (b.reheated ? " (hâm lại)" : "")), td(b.portions, "n"), td(b.left, "n"), td(el("span", { class: b.score >= 80 ? "good" : b.score >= 50 ? "warn" : "bad", text: fmt(b.score, 1) }), "n"),
      td(D.fmtH(b.ready), b.ready > S.P.sellOpen ? "n warn" : "n"), td(b.risk > 0.005 ? `${fmt(b.risk * 100)} %` : "", "n bad"),
      td(money(b.costPortion), "n"), td(price, "n"), td(withPrice ? money(d.ref) : "", "n"));
  }), [1, 2, 3, 4, 5, 6, 7, 8]);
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
    try { const b = D.cookDish(G, dishId, null, script); persist(); alert(`Đã đưa ${b.portions} phần ${b.name} (${fmt(b.score, 1)} điểm theo độ tươi, nhiệt độ hàng trong tủ) vào quầy.`); S.tab = "bep"; after?.(); }
    catch (e) { alert(e.message); } } } });
}
export function refreshDay() { if (S.root && S.G) render(); }
