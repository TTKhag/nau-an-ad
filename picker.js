// Ingredient browser: the 14 ingredient classes of the workbook (sheet per class) and their sub-groups, with search.
// Used by the free kitchen (pick what to take) and by the market (pick what to buy).
export const CAT_ORDER = ["Thịt", "Hải sản - Cá", "Trứng - Đậu", "Rau lá", "Củ - Quả rau", "Nấm - Rong biển", "Hương liệu tươi", "Tinh bột",
  "Gia vị khô", "Nước chấm - Sốt", "Dầu - Béo - Ngọt", "Dược thiện", "Trái cây", "Nước - Dung môi"];
const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();

function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") e.className = v; else if (k === "text") e.textContent = v;
    else if (k === "on") for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else e.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return e;
}

/**
 * @param {object} o
 * @param {object} o.data parsed workbook (dm with sheet, sub)
 * @param {(ing:string)=>void} o.onPick
 * @param {(ing:string)=>(string|Node)} [o.info] small line under each name
 * @param {(ing:string)=>boolean} [o.filter] which ingredients to show
 * @param {string[]} [o.highlight] ingredients to mark (e.g. used by the selected dish)
 */
export function ingredientPicker(o) {
  const st = { cat: "", sub: "", q: "", onlyHi: false };
  const all = Object.keys(o.data.dm).filter((n) => !o.filter || o.filter(n));
  const hi = new Set(o.highlight || []);
  const root = h("div", { class: "picker" });
  const search = h("input", { class: "in", type: "search", placeholder: "Tìm nguyên liệu (gõ không dấu cũng được)", "aria-label": "Tìm nguyên liệu" });
  search.addEventListener("input", () => { st.q = search.value; render(); });
  const catRow = h("div", { class: "chips cats", role: "tablist", "aria-label": "Danh mục nguyên liệu" });
  const subRow = h("div", { class: "chips subs" });
  const grid = h("div", { class: "pick-grid" });
  const onlyBox = hi.size ? h("label", { class: "inline small" }, h("input", { type: "checkbox", on: { change: (e) => { st.onlyHi = e.target.checked; render(); } } }), " Chỉ nguyên liệu của món đang chọn") : null;
  root.append(h("div", { class: "row gap wrap-gap" }, search, onlyBox), catRow, subRow, grid);
  const catOf = (n) => o.data.dm[n].sheet || "Khác";
  function render() {
    const q = norm(st.q.trim());
    const pool = all.filter((n) => (!st.onlyHi || hi.has(n)) && (!q || norm(n).includes(q) || norm(o.data.dm[n].sub).includes(q)));
    const counts = {}; for (const n of pool) counts[catOf(n)] = (counts[catOf(n)] || 0) + 1;
    const cats = CAT_ORDER.filter((c) => counts[c]).concat(Object.keys(counts).filter((c) => !CAT_ORDER.includes(c)));
    if (st.cat && !counts[st.cat]) st.cat = "";
    if (o.compact) {
      const cs = h("select", { class: "in", "aria-label": "Danh mục", on: { change: (e) => { st.cat = e.target.value; st.sub = ""; render(); } } },
        h("option", { value: "" }, `Mọi danh mục (${pool.length})`), ...cats.map((c) => { const op = h("option", { value: c }, `${c} (${counts[c]})`); op.selected = c === st.cat; return op; }));
      catRow.replaceChildren(cs);
    } else catRow.replaceChildren(
      h("button", { class: "chip" + (st.cat === "" ? " on" : ""), type: "button", on: { click: () => { st.cat = ""; st.sub = ""; render(); } } }, `Tất cả (${pool.length})`),
      ...cats.map((c) => h("button", { class: "chip" + (st.cat === c ? " on" : ""), type: "button", on: { click: () => { st.cat = c; st.sub = ""; render(); } } }, `${c} (${counts[c]})`)));
    const inCat = pool.filter((n) => !st.cat || catOf(n) === st.cat);
    const subs = [...new Set(inCat.map((n) => o.data.dm[n].sub).filter(Boolean))];
    subRow.hidden = !st.cat || subs.length < 2;
    if (o.compact) {
      const ss = h("select", { class: "in", "aria-label": "Nhóm con", on: { change: (e) => { st.sub = e.target.value; render(); } } },
        h("option", { value: "" }, "Mọi nhóm con"), ...subs.map((x) => { const op = h("option", { value: x }, x); op.selected = x === st.sub; return op; }));
      subRow.replaceChildren(ss);
    } else subRow.replaceChildren(h("span", { class: "desc" }, "Nhóm con:"),
      h("button", { class: "chip small" + (st.sub === "" ? " on" : ""), type: "button", on: { click: () => { st.sub = ""; render(); } } }, "Tất cả"),
      ...subs.map((s) => h("button", { class: "chip small" + (st.sub === s ? " on" : ""), type: "button", on: { click: () => { st.sub = s; render(); } } }, s)));
    const list = inCat.filter((n) => !st.sub || o.data.dm[n].sub === st.sub)
      .sort((a, b) => (hi.has(b) - hi.has(a)) || CAT_ORDER.indexOf(catOf(a)) - CAT_ORDER.indexOf(catOf(b)) || a.localeCompare(b, "vi"));
    const shown = list.slice(0, 240);
    grid.replaceChildren(...shown.map((n) => h("button", { class: "pick" + (hi.has(n) ? " hi" : ""), type: "button", title: `${catOf(n)} · ${o.data.dm[n].sub || ""}`, on: { click: () => o.onPick(n) } },
      h("b", {}, n), h("small", {}, o.info ? o.info(n) : `${catOf(n)}${o.data.dm[n].sub ? " · " + o.data.dm[n].sub : ""}`))),
      list.length > shown.length ? h("p", { class: "desc" }, `Còn ${list.length - shown.length} nguyên liệu, gõ tìm để thu hẹp.`) : null,
      list.length === 0 ? h("p", { class: "desc" }, "Không có nguyên liệu khớp.") : null);
  }
  root.refresh = render;
  root.setHighlight = (arr) => { hi.clear(); for (const x of arr) hi.add(x); render(); };
  render();
  return root;
}
