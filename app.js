// UI wiring for the v7 kitchen. All cooking physics live in sim.js, all judging in judge.js.
import * as XLSX from "./vendor/xlsx-0.18.5.mjs";
import { parseWorkbook, TAGS } from "./parse.js?v=8.1";
import { readSimWorkbook } from "./simcfg.js?v=8.1";
import { newKitchen, cloneKitchen, act, runScript, vesselState, itemDone, itemMass, itemStats, itemSafe, eggState, FIRE_VN, PHYS } from "./sim.js?v=8.1";
import { buildRef, judge, roleMapper, scaleScript, DIM_W } from "./judge.js?v=8.1";
import { runCases } from "./cases.js?v=8.1";
import { readDayParams } from "./day.js?v=8.1";
import { ingredientPicker } from "./picker.js?v=8.1";
import { initDay, offerBatchButton, refreshDay } from "./dayui.js?v=8.1";

const $ = (s) => document.querySelector(s);
const fmt = (x, d = 0) => (x === null || x === undefined || x === "" || Number.isNaN(x) ? "–" : Number(x).toLocaleString("vi-VN", { maximumFractionDigits: d }));
const money = (x) => (x === null || x === undefined ? "–" : fmt(Math.round(x)));
const pct = (x) => (x === null || x === undefined ? "–" : fmt(x * 100) + "%");

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "text") e.textContent = v;
    else if (k === "on") for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else if (k === "style") e.setAttribute("style", v);
    else if (k in e && k !== "list") e[k] = v;
    else e.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
}
const table = (heads, rows, numCols = []) => el("div", { class: "tbl-wrap" }, el("table", {},
  el("thead", {}, el("tr", {}, heads.map((h, i) => el("th", { class: numCols.includes(i) ? "n" : "", text: h })))),
  el("tbody", {}, rows)));
const td = (v, cls) => el("td", { class: cls || "" }, v);
const gradeClass = (g) => ({ "Hoàn hảo": "g-S", S: "g-S", A: "g-A", B: "g-B", C: "g-C", D: "g-D", F: "g-F" }[g] || "g-bad");
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } },
};
const HIST_KEY = "qad7-history";

const state = {
  data: null, cfg: null, dishId: null, mode: "std", refs: {},
  std: { portions: 10, script: [], skip: new Set() },
  free: { actions: [], k: null },
  ui: { mar: {}, taste: {}, spr: [], tops: new Set(), base: "" },
  last: null, app: "kitchen",
};

// ---------------------------------------------------------------- helpers on data
const dish = () => state.data.dishes.find((d) => d.id === state.dishId);
const refOf = (d = state.dishId) => (state.refs[d] ||= buildRef(state.data, state.cfg, d));
const specOf = (ing) => state.cfg.spec?.[ing] || null;
const unitOf = (ing) => (specOf(ing)?.countUse ? specOf(ing).countUnit : state.data.dm[ing]?.liquid ? "ml" : "g");
const massUnit = (ing) => (state.data.dm[ing]?.liquid ? "ml" : "g");
/** core temperature and safety of a piece, for display */
function heatInfo(k, it) {
  if (!it.geom || it.cls.kind !== "item") return "";
  const st = itemStats(k, it), parts = [`lõi ${fmt(st.core)}°C`];
  if (it.cls.model === "trung" && !it.liquidEgg) { const e = eggState(it); parts.push(e.white < 0.9 ? "lòng trắng còn lỏng" : e.yolk < 1 ? "lòng đỏ chưa đông" : "trứng chín"); }
  if (it.cls.unsafe) parts.push(itemSafe(k, it) ? "đạt an toàn" : `chưa an toàn (cần ${it.cut === "Băm" || it.cut === "Cuốn" || it.ing === "Thịt heo xay" ? 71 : it.cls.Tsafe} °C${it.cls.holdSafe && it.cut !== "Băm" ? `, giữ ${it.cls.holdSafe} phút` : ""})`);
  return parts.join(" · ");
}
const cooks = (c) => c.model && c.model !== "khong";
const clsOf = (ing) => state.cfg.classes[state.cfg.classOf[ing] || "Gia vị"] || state.cfg.classes["Gia vị"];
const refBowls = (d = state.dishId) => { const s = state.cfg.scripts[d].find((a) => a[0] === "serve"); return s ? s[4] : 10; };

function aliasNames(script) {
  const m = {};
  for (const a of script) if (a[0] === "take" && a[1]) m[a[1]] = a[2];
  return m;
}
function describe(a, names = {}) {
  const nm = (id) => (names[id] ? `${names[id]}` : id);
  const u = (ing) => unitOf(ing);
  switch (a[0]) {
    case "take": return `Lấy ${a[2]}${a[5] ? ` (cỡ ${a[5]} g mỗi ${unitOf(a[2])})` : ""}`;
    case "mix": return `Trộn ${(a[2] || []).map(nm).join(", ")} vào ${nm(a[1])}`;
    case "stir": return `${a[1]}: đảo liên tục`;
    case "flip": return `${a[1]}: lật mặt`;
    case "pour": return `Đổ ${a[1]} sang ${a[2]}`;
    case "cookUntil": return a[2] === "boil" ? `Đun ${a[1]} cho tới khi sôi` : a[2] === "T" ? `Đun ${a[1]} tới ${a[3]} °C` : `Đun tới khi lõi ${nm(a[1])} đạt ${a[3]} °C`;
    case "prep": return `Sơ chế ${nm(a[1])}: ${a[2]}${a[3] ? ` ${a[3]} phút` : ""}`;
    case "marinate": return `Ướp ${nm(a[1])}`;
    case "vessel": return `Đặt ${a[2]} (${a[1]})`;
    case "water": return `Đổ nước vào ${a[1]}`;
    case "add": return `Cho ${nm(a[2])} vào ${a[1]}`;
    case "season": return `Nêm ${a[2]} (${u(a[2])}) vào ${a[1]}`;
    case "fire": return `${a[1]}: chỉnh lửa`;
    case "lid": return `${a[1]}: nắp`;
    case "cook": return "Đun / chờ";
    case "remove": return `Vớt ${nm(a[2])} ra khỏi ${a[1]}`;
    case "empty": return `Đổ bỏ nước và cái trong ${a[1]}`;
    case "discard": return `Bỏ ${nm(a[1])}`;
    case "serve": return `Dọn ra bát: nền ${Array.isArray(a[1]) ? a[1].map(nm).join(", ") : nm(a[1])}${a[2]?.length ? ", bày " + a[2].map(nm).join(", ") : ""}`;
    default: return a[0];
  }
}

// ---------------------------------------------------------------- loading
async function loadBuffer(buf, name) {
  const wb = XLSX.read(buf, { type: "array" });
  const data = parseWorkbook(XLSX, wb, name);
  const cfg = readSimWorkbook(XLSX, wb);
  const dayP = readDayParams(XLSX, wb);
  if (!data.dishes.length) throw new Error("File không có món nào ở sheet Món ăn.");
  Object.assign(state, { data, cfg, dishId: null, refs: {}, last: null });
  const checks = dataChecks(data, cfg);
  const st = $("#data-status");
  st.className = "muted";
  st.textContent = `Đã nạp: ${name} · ${data.dishes.length} món · ${Object.keys(data.dm).length} nguyên liệu · ${Object.keys(cfg.classes).length} nhóm nấu · kịch bản chuẩn cho ${Object.keys(cfg.scripts).length} món.`;
  const ul = $("#check-list"); ul.replaceChildren(...checks.map((c) => el("li", { class: c.ok ? "good" : "bad", text: c.text }))); ul.hidden = false;
  fillDatalists();
  fillDishFilters();
  renderDishes();
  initDay($("#day-root"), data, cfg, dayP);
  $("#app-tabs").hidden = false; setApp(state.app || "kitchen");
  ["#sec-std", "#sec-free", "#sec-result"].forEach((s) => ($(s).hidden = true));
  $("#sec-dish").hidden = false; $("#modes").hidden = true; $("#sec-tests").hidden = false;
  renderHistory();
}
async function loadDefault() {
  $("#data-status").className = "muted"; $("#data-status").textContent = "Đang nạp file mặc định...";
  try {
    const res = await fetch("./data/cong-thuc-mac-dinh.xlsx");
    if (!res.ok) throw new Error(`Không tải được file mặc định (${res.status}). Hãy mở trang qua máy chủ web, không mở trực tiếp file.`);
    await loadBuffer(await res.arrayBuffer(), "cong-thuc-mac-dinh.xlsx");
  } catch (e) { showLoadError(e); }
}
function showLoadError(e) { $("#data-status").className = "err"; $("#data-status").textContent = "Lỗi nạp công thức: " + e.message; console.error(e); }

function dataChecks(data, cfg) {
  const out = [];
  const noScript = data.dishes.filter((d) => !cfg.scripts[d.id]).map((d) => d.id);
  out.push({ ok: !noScript.length, text: noScript.length ? `Món chưa có kịch bản chuẩn: ${noScript.join(", ")}` : "Mọi món có kịch bản chuẩn." });
  const miss = new Set();
  for (const s of Object.values(cfg.scripts)) for (const a of s) {
    if (a[0] === "take" || a[0] === "season") if (!data.dm[a[2]]) miss.add(a[2]);
    if (a[0] === "marinate") for (const [i] of a[2]) if (!data.dm[i]) miss.add(i);
  }
  out.push({ ok: !miss.size, text: miss.size ? `Kịch bản dùng nguyên liệu không có trong Danh mục NL: ${[...miss].join(", ")}` : "Nguyên liệu trong kịch bản đều có trong Danh mục NL." });
  const bad = [];
  for (const d of data.dishes) if (cfg.scripts[d.id]) { try { const r = refOf(d.id); if (!r.bowls) bad.push(d.id); } catch (e) { bad.push(`${d.id} (${e.message})`); } }
  out.push({ ok: !bad.length, text: bad.length ? `Kịch bản chuẩn chạy lỗi: ${bad.join("; ")}` : "Kịch bản chuẩn của mọi món chạy được." });
  return out;
}
function fillDatalists() {
  const all = Object.keys(state.data.dm).sort((a, b) => a.localeCompare(b, "vi"));
  $("#dl-all").replaceChildren(...all.map((n) => el("option", { value: n })));
  $("#dl-season").replaceChildren(...all.map((n) => el("option", { value: n })));
}

// ---------------------------------------------------------------- dish & mode
const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
function fillDishFilters() {
  const ds = state.data.dishes;
  const opts = (sel, label, key) => $(sel).replaceChildren(el("option", { value: "", text: label }),
    ...[...new Set(ds.map((d) => d[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b, "vi")).map((v) => el("option", { value: v, text: `${v} (${ds.filter((d) => d[key] === v).length})` })));
  opts("#dish-group", "Mọi nhóm món", "group"); opts("#dish-method", "Mọi cách nấu", "method"); opts("#dish-region", "Mọi vùng miền", "region");
}
function renderDishes() {
  const g = $("#dish-grid");
  const q = norm($("#dish-q").value.trim()), fg = $("#dish-group").value, fm = $("#dish-method").value, fr = $("#dish-region").value;
  const list = state.data.dishes.filter((d) => (!q || norm(`${d.id} ${d.name}`).includes(q)) && (!fg || d.group === fg) && (!fm || d.method === fm) && (!fr || d.region === fr));
  $("#dish-count").textContent = `${list.length}/${state.data.dishes.length} món`;
  if (!list.length) { g.replaceChildren(el("p", { class: "desc", text: "Không có món khớp bộ lọc." })); return; }
  g.replaceChildren(...list.map((d) => el("button", {
    class: "dish" + (d.id === state.dishId ? " on" : ""),
    on: { click: () => selectDish(d.id) },
  }, el("b", { text: `${d.id} · ${d.name}` }), el("small", { text: `${d.group || ""}${d.method ? " · " + d.method : ""}${d.region ? " · " + d.region : ""}` }),
  el("small", { text: `Giá thị trường ${money(d.market)} · Độ khó ${d.difficulty || "–"}` }))));
}
function selectDish(id) {
  if (!state.cfg.scripts[id]) { alert("Món này chưa có kịch bản chuẩn trong file (sheet Kịch bản chuẩn)."); return; }
  try { refOf(id); } catch (e) { alert("Kịch bản chuẩn của món chạy lỗi: " + e.message); return; }
  state.dishId = id; renderDishes();
  $("#modes").hidden = false;
  state.std.portions = refBowls(id); resetStd();
  resetFree();
  buildFreePicker();
  setMode(state.mode);
}
function setMode(m) {
  state.mode = m;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("on", b.dataset.mode === m));
  $("#sec-std").hidden = m !== "std"; $("#sec-free").hidden = m !== "free";
  if (m === "std") renderStd(); else renderFree();
}

// ---------------------------------------------------------------- standard recipe mode
function resetStd() {
  const f = state.std.portions / refBowls();
  state.std.script = scaleScript(state.cfg.scripts[state.dishId], f, state.cfg.spec).map((a) => JSON.parse(JSON.stringify(a)));
  state.std.skip = new Set();
}
function numIn(val, onset, opt = {}) {
  return el("input", { type: "number", class: "num-in in", value: val, min: opt.min ?? 0, step: opt.step ?? "any",
    on: { change: (e) => { const v = Number(e.target.value); if (!Number.isFinite(v) || v < (opt.min ?? 0)) { e.target.value = val; return; } onset(v); } } });
}
function fireSel(val, onset) {
  return el("select", { class: "in", on: { change: (e) => onset(Number(e.target.value)) } },
    FIRE_VN.map((n, i) => el("option", { value: i, text: n, selected: i === Number(val) })));
}
function stdEditors(a) {
  const u = (ing) => unitOf(ing);
  const sp = (x) => el("span", { class: "desc", text: x });
  switch (a[0]) {
    case "take": return [numIn(a[3], (v) => (a[3] = v), { min: specOf(a[2])?.countUse ? 0.5 : 0.1, step: specOf(a[2])?.countUse ? 0.5 : "any" }), sp(` ${u(a[2])}`)];
    case "season": return [numIn(a[3], (v) => (a[3] = v)), sp(` ${clsOf(a[2]).kind === "item" ? u(a[2]) : massUnit(a[2])}`)];
    case "stir": return [el("select", { class: "in", on: { change: (e) => (a[2] = Number(e.target.value)) } },
      el("option", { value: 1, text: "Bắt đầu đảo", selected: a[2] === 1 }), el("option", { value: 0, text: "Thôi đảo", selected: a[2] !== 1 }))];
    case "cookUntil": return a[2] === "boil" ? [sp("tối đa "), numIn(a[4], (v) => (a[4] = v), { min: 1 }), sp(" phút")]
      : [numIn(a[3], (v) => (a[3] = v), { min: 30 }), sp(" °C, tối đa "), numIn(a[4], (v) => (a[4] = v), { min: 1 }), sp(" phút")];
    case "water": return [numIn(a[2], (v) => (a[2] = v)), sp(" ml")];
    case "prep": return a[3] !== undefined ? [numIn(a[3], (v) => (a[3] = v)), sp(" phút")] : [];
    case "marinate": return [numIn(a[3], (v) => (a[3] = v)), sp(" phút với "), ...a[2].flatMap((x) => [sp(` ${x[0]} `), numIn(x[1], (v) => (x[1] = v)), sp(u(x[0]))])];
    case "fire": return [fireSel(a[2], (v) => (a[2] = v))];
    case "lid": return [el("select", { class: "in", on: { change: (e) => (a[2] = Number(e.target.value)) } },
      el("option", { value: 1, text: "Đậy nắp", selected: a[2] === 1 }), el("option", { value: 0, text: "Mở nắp", selected: a[2] !== 1 }))];
    case "cook": return [numIn(a[1], (v) => (a[1] = v), { min: 0 }), sp(" phút")];
    case "serve": return [numIn(a[4], (v) => (a[4] = Math.max(1, Math.round(v))), { min: 1, step: 1 }), sp(" bát"),
      ...(a[3] || []).flatMap((x) => [sp(` · ${x[0]} `), numIn(x[1], (v) => (x[1] = v)), sp(u(x[0]))])];
    default: return [];
  }
}
function renderStd() {
  const d = dish();
  $("#std-title").textContent = `${d.id} ${d.name}`;
  $("#std-portions").value = state.std.portions;
  const names = aliasNames(state.std.script);
  let t = 0;
  const rows = state.std.script.map((a, i) => {
    const off = state.std.skip.has(i);
    const r = el("tr", { class: off ? "muted" : "" },
      td(el("input", { type: "checkbox", checked: !off, on: { change: (e) => { e.target.checked ? state.std.skip.delete(i) : state.std.skip.add(i); renderStd(); } } })),
      td(String(i + 1), "n"), td(off || Number.isNaN(t) ? "" : `${fmt(t, 1)}′`, "n nowrap"), td(describe(a, names)), td(el("span", { class: "inline" }, stdEditors(a))));
    if (!off && a[0] === "cook") t += Number(a[1]);
    if (!off && a[0] === "cookUntil") t = NaN; // the time depends on the pot: shown after cooking
    return r;
  });
  $("#std-steps").replaceChildren(table(["", "#", "Phút", "Thao tác", "Lượng, lửa, thời gian"], rows, [1, 2]));
  $("#std-err").textContent = "";
}
function cookStd() {
  $("#std-err").textContent = "";
  const script = state.std.script.filter((_, i) => !state.std.skip.has(i));
  const sv = script.find((a) => a[0] === "serve");
  if (!sv) { $("#std-err").textContent = "Cần giữ bước Dọn ra bát."; return; }
  let k;
  try { k = runScript(state.data, state.cfg, script, { roleOf: roleMapper(state.data, state.dishId) }); }
  catch (e) { $("#std-err").textContent = "Không nấu được: " + e.message; return; }
  finish(k, k.served, "Công thức chuẩn", script);
}
function stdToFree() {
  const script = state.std.script.filter((_, i) => !state.std.skip.has(i));
  const sv = script.find((a) => a[0] === "serve");
  state.free.actions = script.filter((a) => a[0] !== "serve").map((a) => JSON.parse(JSON.stringify(a)));
  try { state.free.k = replay(state.free.actions); } catch (e) { alert("Không mở được: " + e.message); return; }
  if (sv) { state.ui.base = sv[1]; state.ui.tops = new Set(sv[2]); state.ui.spr = (sv[3] || []).map((x) => [...x]); $("#sv-bowls").value = sv[4]; }
  setMode("free");
}

// ---------------------------------------------------------------- free kitchen mode
function replay(actions) {
  const k = newKitchen(state.data, state.cfg);
  k.roleOf = roleMapper(state.data, state.dishId);
  actions.forEach((a, i) => { try { act(k, a); } catch (e) { throw new Error(`Bước ${i + 1}: ${e.message}`); } });
  return k;
}
function resetFree() {
  state.free.actions = []; state.free.k = replay([]);
  state.ui = { mar: {}, taste: {}, spr: [], tops: new Set(), base: "" };
  $("#sv-bowls").value = "";
}
function doAct(a) {
  const err = $("#free-err"); err.textContent = "";
  const k2 = cloneKitchen(state.free.k); k2.roleOf = state.free.k.roleOf;
  try { act(k2, a); } catch (e) { err.textContent = e.message; return false; }
  state.free.k = k2; state.free.actions.push(a);
  renderFree(); return true;
}
function undo() {
  if (!state.free.actions.length) return;
  state.free.actions.pop(); state.free.k = replay(state.free.actions); $("#free-err").textContent = ""; renderFree();
}
const itemLabel = (it) => `${it.ing}${/#\d+$/.test(it.id) ? "" : ` (${it.id})`}`;
const boardItems = () => Object.values(state.free.k.items).filter((it) => it.loc === "board");

function renderFree() {
  const d = dish(), k = state.free.k;
  $("#free-title").textContent = `${d.id} ${d.name}`;
  $("#clock").textContent = fmt(k.t, 1);
  // dish ingredients (names only: the cook decides amounts and order)
  const ings = new Set();
  for (const a of state.cfg.scripts[state.dishId]) {
    if (a[0] === "take" || a[0] === "season") ings.add(a[2]);
    if (a[0] === "marinate") a[2].forEach(([i]) => ings.add(i));
    if (a[0] === "serve") (a[3] || []).forEach(([i]) => ings.add(i));
  }
  $("#dish-ings").replaceChildren(...[...ings].map((n) => el("button", { class: "chip", text: n, on: { click: () => { $("#buy-ing").value = n; buyInfo(); $("#buy-qty").focus(); } } })));
  renderBoard(); renderStove(); renderLog(); renderServe();
}
function dishIngs() {
  const ings = new Set();
  for (const a of state.cfg.scripts[state.dishId]) {
    if (a[0] === "take" || a[0] === "season") ings.add(a[2]);
    if (a[0] === "marinate") a[2].forEach(([i]) => ings.add(i));
    if (a[0] === "serve") (a[3] || []).forEach(([i]) => ings.add(i));
  }
  return [...ings];
}
function buildFreePicker() {
  $("#free-picker").replaceChildren(ingredientPicker({ data: state.data, highlight: dishIngs(), compact: true,
    info: (n) => { const sp = specOf(n), dm = state.data.dm[n]; return `${money(dm.priceG * (sp?.buyQty || 1000))}/${sp?.buy || "kg"}${sp?.countUse ? ` · đếm theo ${sp.countUnit}` : ""}`; },
    onPick: (n) => { $("#buy-ing").value = n; buyInfo(); $("#buy-qty").focus(); } }));
}
function setApp(a) {
  state.app = a;
  document.body.dataset.app = a;
  document.querySelectorAll(".app-tab").forEach((b) => b.classList.toggle("on", b.dataset.app === a));
  $("#sec-day").hidden = a !== "day";
  if (a === "day") refreshDay();
}
function buyInfo() {
  const n = $("#buy-ing").value.trim(), dm = state.data.dm[n], info = $("#buy-info");
  if (!dm) { info.textContent = n ? "Không có nguyên liệu này trong danh mục." : ""; return; }
  const c = clsOf(n);
  const sp = specOf(n);
  const unitTxt = sp?.countUse ? `đếm theo ${sp.countUnit} (${fmt(sp.avgG)} g, từ ${fmt(sp.minG)} đến ${fmt(sp.maxG)} g; ô Cỡ để chọn khối lượng mỗi ${sp.countUnit})` : `cân theo ${unitOf(n)}`;
  info.textContent = `${c.name} · ${unitTxt} · bán theo ${sp?.buy || "kg"} · giá ${money(dm.priceG * (sp?.buyQty || 1000) * (sp?.usePart ? sp.yieldE : 1))} mỗi ${sp?.buy || "kg"}` +
    (sp?.countUse ? ` (${money(dm.priceG * sp.avgG)} mỗi ${sp.countUnit})` : "") + (sp && sp.yieldE < 1 && !sp.usePart ? ` · ăn được khoảng ${pct(sp.yieldE)} sau sơ chế` : "") +
    (c.kind !== "item" ? " · là gia vị/chất lỏng: nêm thẳng vào nồi, dùng để ướp hoặc rắc khi dọn." : "");
}
function buy() {
  const ing = $("#buy-ing").value.trim(), qty = Number($("#buy-qty").value), fresh = Number($("#buy-fresh").value), size = Number($("#buy-size").value) || null;
  if (!state.data.dm[ing]) { $("#free-err").textContent = "Chọn nguyên liệu có trong danh mục."; return; }
  if (!(qty > 0)) { $("#free-err").textContent = "Nhập lượng lớn hơn 0."; return; }
  if (!(fresh >= 0 && fresh <= 100)) { $("#free-err").textContent = "Độ tươi từ 0 đến 100."; return; }
  if (doAct(size && specOf(ing)?.countUse ? ["take", null, ing, qty, fresh, size] : ["take", null, ing, qty, fresh])) { $("#buy-qty").value = ""; $("#buy-size").value = ""; }
}

function vesselOptions(exclude) {
  return Object.values(state.free.k.vessels).filter((v) => v.id !== exclude).map((v) => el("option", { value: v.id, text: v.id }));
}
function renderBoard() {
  const items = boardItems();
  if (!items.length) { $("#board").replaceChildren(el("p", { class: "desc", text: "Thớt trống. Lấy nguyên liệu ở cột bên trái, hoặc vớt từ nồi ra." })); return; }
  $("#board").replaceChildren(...items.map((it) => itemCard(it)));
}
function itemCard(it) {
  const k = state.free.k, c = it.cls;
  const done = itemDone(k, it);
  const ops = c.ops || [];
  const opSel = el("select", {}, ops.map((o) => el("option", { value: o, text: o })));
  const minIn = el("input", { type: "number", class: "num-in", value: 30, min: 1, step: 1, title: "Phút ngâm", hidden: ops[0] !== "Ngâm" });
  opSel.addEventListener("change", () => (minIn.hidden = opSel.value !== "Ngâm"));
  const vSel = el("select", {}, vesselOptions());
  const mar = state.ui.mar[it.id];
  const st = [`${fmt(itemMass(k, it))} g${it.n > 1 ? ` (${it.n} ${specOf(it.ing)?.countUse && it.cut === "Nguyên" ? specOf(it.ing).countUnit : "miếng"})` : ""}`, it.cut !== "Nguyên" ? it.cut : "nguyên miếng",
    cooks(c) && c.model !== "thit" ? `chín ${pct(done)}` : "", heatInfo(k, it), it.brown > 0.05 ? `xém ${fmt(it.brown, 1)}` : "",
    it.fresh < 100 ? `tươi ${fmt(it.fresh)}` : "", it.ops.filter((o) => !state.cfg.cuts[o]).join(", ")].filter(Boolean).join(" · ");
  return el("div", { class: "item" },
    el("div", { class: "hd" }, el("span", { text: itemLabel(it) }), el("span", { class: "badge", text: c.name })),
    el("div", { class: "st", text: st }),
    el("div", { class: "acts" },
      ops.length ? [opSel, minIn, el("button", { class: "btn small", text: "Làm", on: { click: () => doAct(opSel.value === "Ngâm" ? ["prep", it.id, "Ngâm", Number(minIn.value) || 15] : ["prep", it.id, opSel.value]) } })] : null,
      el("button", { class: "btn ghost small", text: "Ướp", on: { click: () => { state.ui.mar[it.id] = mar ? null : { rows: [["", ""]], min: 30 }; renderBoard(); } } }),
      boardItems().length > 1 ? (() => { const mSel = el("select", {}, boardItems().filter((x) => x.id !== it.id).map((x) => el("option", { value: x.id, text: itemLabel(x) })));
        return [mSel, el("button", { class: "btn ghost small", text: "Trộn vào", title: "Trộn nguyên liệu đã chọn vào miếng này (nhân, hỗn hợp)", on: { click: () => doAct(["mix", it.id, [mSel.value]]) } })]; })() : null,
      Object.keys(k.vessels).length ? [vSel, el("button", { class: "btn small", text: "Cho vào", on: { click: () => doAct(["add", vSel.value, it.id]) } })] : null,
      el("button", { class: "btn icon", text: "Bỏ", title: "Bỏ đi", on: { click: () => { if (confirm(`Bỏ ${it.ing}?`)) doAct(["discard", it.id]); } } })),
    mar ? marinateForm(it, mar) : null);
}
function marinateForm(it, mar) {
  const rows = mar.rows.map((r, i) => el("div", { class: "row gap" },
    el("input", { list: "dl-season", class: "in", placeholder: "Gia vị", value: r[0], on: { change: (e) => (r[0] = e.target.value.trim()) } }),
    el("input", { type: "number", class: "num-in in", placeholder: "lượng", value: r[1], min: 0, step: "any", on: { change: (e) => (r[1] = e.target.value) } }),
    el("button", { class: "btn icon", text: "×", on: { click: () => { mar.rows.splice(i, 1); renderBoard(); } } })));
  return el("div", { class: "sub" }, rows,
    el("div", { class: "acts" },
      el("button", { class: "btn ghost small", text: "+ gia vị", on: { click: () => { mar.rows.push(["", ""]); renderBoard(); } } }),
      el("input", { type: "number", class: "num-in in", value: mar.min, min: 1, step: 1, on: { change: (e) => (mar.min = Number(e.target.value)) } }), "phút",
      el("button", { class: "btn small", text: "Ướp", on: { click: () => {
        const list = mar.rows.filter((r) => r[0] && Number(r[1]) > 0).map((r) => [r[0], Number(r[1])]);
        const bad = list.find(([n]) => !state.data.dm[n]);
        if (bad) { $("#free-err").textContent = `Không có "${bad[0]}" trong danh mục.`; return; }
        if (!list.length) { $("#free-err").textContent = "Nhập ít nhất một gia vị và lượng."; return; }
        if (doAct(["marinate", it.id, list, mar.min])) { state.ui.mar[it.id] = null; renderBoard(); }
      } } })));
}

function renderStove() {
  const k = state.free.k;
  const vs = Object.values(k.vessels);
  if (!vs.length) {
    $("#stove").replaceChildren(el("p", { class: "desc", text: "Chưa bắc nồi, chảo nào. Luộc, ninh, nấu cháo: nồi có nước. Chiên, xào, phi, rang: chảo (có hoặc không dầu). Nướng: vỉ. Hấp: xửng. Ngâm, rửa: thau." }));
    return;
  }
  $("#stove").replaceChildren(...vs.map((v) => vesselCard(v)));
}
function vesselCard(v) {
  const k = state.free.k, s = vesselState(k, v.id);
  const fire = el("span", { class: "fire" }, FIRE_VN.map((n, i) => el("button", { class: i === v.fire ? "on" : "", text: n, on: { click: () => doAct(["fire", v.id, i]) } })));
  const wIn = el("input", { type: "number", class: "num-in in", placeholder: "ml", min: 1, step: 1 });
  const sIng = el("input", { list: "dl-season", class: "in", placeholder: "Gia vị, dầu, nước dùng..." });
  const sQty = el("input", { type: "number", class: "num-in in", placeholder: "lượng", min: 0, step: "any" });
  const facts = [`${fmt(s.T)}°C`, s.water > 0.5 ? `nước ${fmt(s.water)} ml` : "khô", s.oil > 0.5 ? `dầu ${fmt(s.oil)} ml` : "",
    `tổng ${fmt(s.mass)} g`, s.boil ? "đang sôi" : "", s.rice ? `gạo chín ${pct(s.rice.gel)}, nhừ ${pct(s.rice.bd)}` : "",
    s.scorch > 0.3 ? `khê ${fmt(s.scorch, 1)}` : "", s.cloud > 0.2 ? `đục ${fmt(s.cloud, 1)}` : "", s.caramel > 0.3 ? `nước màu ${fmt(s.caramel, 1)}` : ""].filter(Boolean).join(" · ");
  const taste = state.ui.taste[v.id];
  return el("div", { class: "vessel" + (v.fire ? " hot" : "") },
    el("div", { class: "hd" }, el("b", { text: v.id }), fire,
      el("button", { class: "btn ghost small", text: v.lid ? "Mở nắp" : "Đậy nắp", on: { click: () => doAct(["lid", v.id, v.lid ? 0 : 1]) } }),
      el("button", { class: "btn ghost small", text: v.stir ? "Thôi đảo" : "Đảo liên tục", on: { click: () => doAct(["stir", v.id, v.stir ? 0 : 1]) } }),
      el("button", { class: "btn ghost small", text: "Lật", on: { click: () => doAct(["flip", v.id]) } }),
      el("button", { class: "btn ghost small", text: "Đun tới khi sôi", title: "Đun cho tới khi sôi (tối đa 60 phút)", on: { click: () => doAct(["cookUntil", v.id, "boil", 0, 60]) } }),
      el("button", { class: "btn ghost small", text: "Nếm", on: { click: () => { state.ui.taste[v.id] = tasteVessel(v.id); renderStove(); } } }),
      el("button", { class: "btn icon", text: "Đổ bỏ", title: "Đổ bỏ nước và mọi thứ trong nồi", on: { click: () => { if (confirm(`Đổ bỏ toàn bộ nước và mọi thứ trong ${v.id}?`)) doAct(["empty", v.id]); } } })),
    el("div", { class: "state", text: facts }),
    s.items.length ? el("ul", {}, s.items.map((x) => { const it = k.items[x.id]; return el("li", {},
      `${itemLabel(it)} · ${fmt(x.mass)} g` + (cooks(it.cls) && it.cls.model !== "thit" ? ` · chín ${pct(x.done)}` : "") + (heatInfo(k, it) ? ` · ${heatInfo(k, it)}` : "") + (x.brown > 0.05 ? ` · xém ${fmt(x.brown, 1)}` : "") + " ",
      el("button", { class: "btn icon", text: "Vớt ra", on: { click: () => doAct(["remove", v.id, x.id]) } })); })) : null,
    taste ? el("div", { class: "taste" }, el("span", { class: "desc", text: "Vị nước trong nồi:" }), taste.map((t) => el("span", { class: "badge " + (t.cls || ""), text: `${t.tag} ${t.word}` }))) : null,
    el("div", { class: "acts row wrap-gap" },
      el("span", { class: "inline" }, wIn, el("button", { class: "btn small", text: "Đổ nước", on: { click: () => { const q = Number(wIn.value); if (q > 0) doAct(["water", v.id, q]); } } })),
      Object.keys(k.vessels).length > 1 ? (() => { const pSel = el("select", {}, vesselOptions(v.id));
        return el("span", { class: "inline" }, el("button", { class: "btn ghost small", text: "Đổ sang", on: { click: () => doAct(["pour", v.id, pSel.value]) } }), pSel); })() : null,
      el("span", { class: "inline" }, sIng, sQty, el("button", { class: "btn small", text: "Cho vào nồi", on: { click: () => {
        const n = sIng.value.trim(), q = Number(sQty.value);
        if (!state.data.dm[n]) { $("#free-err").textContent = "Chọn gia vị có trong danh mục."; return; }
        if (!(q > 0)) { $("#free-err").textContent = "Nhập lượng lớn hơn 0."; return; }
        doAct(["season", v.id, n, q]);
      } } }))));
}
// What a cook perceives when tasting the liquid: coarse words relative to the standard dish (no numbers, no instructions).
function tasteVessel(vid) {
  const k = state.free.k, v = k.vessels[vid], ref = refOf();
  const s = vesselState(k, vid);
  if (s.mass < 1) return [{ tag: "Nồi", word: "trống" }];
  const target = dish().target;
  const out = [];
  TAGS.forEach((t, i) => {
    if (t === "Thơm") return;
    const f = state.data.P.minThr[t] ?? 100;
    const r = ((v.sol[i] / s.mass) * ref.bowl.totalPer + f) / (ref.taste[i] + f);
    if (target[i] < 2 && r < 1.4) return;
    const word = r < 0.6 ? "rất nhạt" : r < 0.85 ? "hơi nhạt" : r <= 1.2 ? "vừa" : r <= 1.6 ? "hơi đậm" : "rất đậm";
    out.push({ tag: t, word, cls: word === "vừa" ? "g-S" : word.startsWith("hơi") ? "g-B" : "g-F" });
  });
  return out.length ? out : [{ tag: "Vị", word: "chưa rõ" }];
}
function renderLog() {
  const names = {};
  for (const it of Object.values(state.free.k.items)) names[it.id] = it.ing;
  $("#log-n").textContent = state.free.actions.length;
  $("#log").replaceChildren(...state.free.k.log.map((x) => el("li", { text: `[${fmt(x.t, 1)}′] ${x.text}` })));
}
function renderServe() {
  const k = state.free.k, ref = refOf();
  const opts = [];
  for (const v of Object.values(k.vessels)) if (v.items.length || v.water > 1) opts.push([v.id, `${v.id} (múc cả nồi)`]);
  for (const it of boardItems()) if (it.cls.kind === "item") opts.push([it.id, `${itemLabel(it)} trên thớt`]);
  if (!opts.some(([id]) => id === state.ui.base)) state.ui.base = opts[0]?.[0] || "";
  const sel = $("#sv-base");
  sel.replaceChildren(...(opts.length ? opts : [["", "Chưa có gì để dọn"]]).map(([id, t]) => el("option", { value: id, text: t, selected: id === state.ui.base })));
  // hint: bowls by the standard amount of base per bowl
  let hint = "";
  if (state.ui.base) {
    let m = 0;
    if (k.vessels[state.ui.base]) { const v = k.vessels[state.ui.base]; m = v.water + v.oil * 0.5 + v.items.reduce((s, id) => s + itemMass(k, k.items[id]), 0); }
    else if (k.items[state.ui.base]) m = itemMass(k, k.items[state.ui.base]);
    hint = `Nền hiện có ${fmt(m)} g; bát chuẩn khoảng ${fmt(ref.baseMass)} g nền mỗi bát → khoảng ${fmt(Math.max(1, Math.round(m / ref.baseMass)))} bát nếu để trống ô Số bát.`;
  }
  $("#sv-hint").textContent = hint;
  const tops = boardItems().filter((it) => it.id !== state.ui.base);
  for (const id of [...state.ui.tops]) if (!tops.some((it) => it.id === id)) state.ui.tops.delete(id);
  $("#sv-tops").replaceChildren(...(tops.length ? tops.map((it) => el("label", { class: "chip" },
    el("input", { type: "checkbox", checked: state.ui.tops.has(it.id), on: { change: (e) => { e.target.checked ? state.ui.tops.add(it.id) : state.ui.tops.delete(it.id); } } }),
    `${itemLabel(it)} ${fmt(itemMass(k, it))} g`)) : [el("span", { class: "desc", text: "Không có gì trên thớt." })]));
  $("#sv-spr").replaceChildren(...state.ui.spr.map((r, i) => el("div", { class: "row gap" },
    el("input", { list: "dl-season", class: "in", placeholder: "Tiêu, hành phi, chanh...", value: r[0], on: { change: (e) => (r[0] = e.target.value.trim()) } }),
    el("input", { type: "number", class: "num-in in", placeholder: "tổng lượng", value: r[1], min: 0, step: "any", on: { change: (e) => (r[1] = Number(e.target.value)) } }),
    el("button", { class: "btn icon", text: "×", on: { click: () => { state.ui.spr.splice(i, 1); renderServe(); } } }))));
}
function serveFree() {
  const err = $("#free-err"); err.textContent = "";
  if (!state.ui.base) { err.textContent = "Chưa có gì để dọn."; return; }
  const spr = state.ui.spr.filter((r) => r[0] && Number(r[1]) > 0);
  const bad = spr.find(([n]) => !state.data.dm[n]);
  if (bad) { err.textContent = `Không có "${bad[0]}" trong danh mục.`; return; }
  const bowls = Number($("#sv-bowls").value) || null;
  const served = { base: state.ui.base, toppings: [...state.ui.tops], sprinkles: spr.map(([n, q]) => [n, Number(q)]), bowls };
  const k = cloneKitchen(state.free.k);
  // sprinkles are bought too (cost)
  for (const [n, q] of served.sprinkles) k.bought[n] = (k.bought[n] || 0) + q;
  finish(k, served, "Bếp tự do", [...state.free.actions, ["serve", served.base, served.toppings, served.sprinkles, bowls || 0]]);
}

// ---------------------------------------------------------------- judging & results
function finish(k, served, mode, script) {
  let j;
  try { j = judge(state.data, state.cfg, state.dishId, k, served, refOf()); }
  catch (e) { (mode === "Bếp tự do" ? $("#free-err") : $("#std-err")).textContent = "Không dọn được: " + e.message; return; }
  state.last = { k, served, mode, script, dishId: state.dishId, price: null, traffic: null, j };
  const h = store.get(HIST_KEY, []);
  h.unshift({ t: new Date().toISOString(), dish: `${j.dish.id} ${j.dish.name}`, mode, total: j.total, grade: j.grade, bowls: j.bowl.bowls,
    cost: Math.round(j.business.costPortion), profit: Math.round(j.business.profit), top: j.notes[0]?.text || "" });
  store.set(HIST_KEY, h.slice(0, 60));
  renderResult(); renderHistory();
  $("#sec-result").hidden = false; $("#sec-result").scrollIntoView({ behavior: "smooth", block: "start" });
}
function rejudge() {
  const L = state.last; if (!L) return;
  L.j = judge(state.data, state.cfg, L.dishId, L.k, L.served, refOf(L.dishId), { price: L.price || undefined, traffic: L.traffic ?? undefined });
  renderResult();
}
let resTab = "notes";
function renderResult() {
  const L = state.last, j = L.j, b = j.business, ref = refOf(L.dishId);
  $("#res-title").textContent = `${j.dish.id} ${j.dish.name} · ${L.mode}`;
  const blocked = j.reasons.length > 0;
  const hero = el("div", { class: "hero" },
    el("div", { class: "stat main" + (blocked ? " block" : "") }, el("div", { class: "k", text: "Độ ngon" }), el("div", { class: "v" }, fmt(j.total, 1), " ", el("span", { class: "badge " + gradeClass(j.grade), text: j.grade }))),
    el("div", { class: "stat" }, el("div", { class: "k", text: "Số bát (người ăn)" }), el("div", { class: "v", text: fmt(j.bowl.bowls) }), el("div", { class: "desc", text: `nền ${fmt(j.bowl.basePer)} g/bát, chuẩn ${fmt(ref.baseMass)} g` })),
    el("div", { class: "stat" }, el("div", { class: "k", text: "Chi phí mỗi bát" }), el("div", { class: "v", text: money(b.costPortion) }), el("div", { class: "desc", text: `cả mẻ ${money(b.costTotal)}` })),
    el("div", { class: "stat" }, el("div", { class: "k", text: "Giá thị trường" }), el("div", { class: "v", text: money(b.market) }), el("div", { class: "desc", text: `khách sẵn sàng trả ${money(b.wtp)}` })),
    el("div", { class: "stat" }, el("div", { class: "k", text: "Lợi nhuận đêm" }), el("div", { class: "v " + (b.profit >= 0 ? "good" : "bad"), text: money(b.profit) }), el("div", { class: "desc", text: `bán ${b.sold}/${j.bowl.bowls} bát ở giá ${money(b.price)}` })));
  const reasons = blocked ? el("div", { class: "reasons" }, el("b", { text: "Không phục vụ được: " }), j.reasons.join(" ")) : null;
  const dims = [["comp", "Thành phần mỗi bát"], ["taste", "Vị"], ["texture", "Kết cấu và độ chín"], ["aroma", "Hương"]].map(([k2, n]) =>
    el("div", { class: "dim" }, el("span", { text: `${n} (${fmt(DIM_W[k2] * 100)}%)` }),
      el("div", { class: "bar" }, el("div", { class: "fill", style: `width:${Math.max(0, Math.min(100, j.S[k2]))}%;background:${j.S[k2] >= 85 ? "var(--ok)" : j.S[k2] >= 60 ? "var(--warn)" : "var(--bad)"}` })),
      el("b", { class: "n", text: fmt(j.S[k2], 1) })));
  const tabs = [["notes", "Vì sao mất điểm"], ["comp", "Thành phần"], ["taste", "Vị và hương"], ["tex", "Kết cấu"], ["biz", "Kinh doanh"], ["log", "Nhật ký nấu"]];
  const tabBar = el("div", { class: "tabs" }, tabs.map(([id, n]) => el("button", { class: "tab" + (resTab === id ? " on" : ""), text: n, on: { click: () => { resTab = id; renderResult(); } } })));
  $("#res").replaceChildren(...[hero, reasons, ...dims, tabBar, resultTab(j, L, ref)].filter(Boolean),
    el("div", { class: "row wrap-gap" }, el("button", { class: "btn ghost", text: "Tải kết quả (.xlsx)", on: { click: exportResult } }),
      el("button", { class: "btn ghost", text: "Tải kịch bản (.json)", on: { click: () => download(`kich-ban-${j.dish.id}.json`, JSON.stringify({ dish: j.dish.id, actions: L.script }, null, 1), "application/json") } }),
      j.total > 0 ? offerBatchButton(L.dishId, L.script, () => setApp("day")) : null));
}
function resultTab(j, L, ref) {
  const b = j.business;
  if (resTab === "notes") {
    if (!j.notes.length) return el("p", { class: "good", text: "Không mất điểm ở đâu: bát này giống bát chuẩn." });
    return table(["Mặt", "Nguyên nhân", "Điểm mất"], j.notes.slice(0, 20).map((n) => el("tr", {}, td(n.dim), td(n.text), td(n.loss > 0 ? "-" + fmt(n.loss, 1) : n.loss < 0 ? "+" + fmt(-n.loss, 1) : "trần", "n"))), [2]);
  }
  if (resTab === "comp") return table(["Thành phần", "Mỗi bát", "Tỉ lệ so chuẩn", "Điểm", "Hệ số k"],
    j.comp.map((x) => el("tr", {}, td(x.name), td(x.text), td(fmt(x.r * 100) + "%", "n"), td(fmt(x.s, 1), "n"), td(fmt(x.k, 2), "n"))), [2, 3, 4]);
  if (resTab === "taste") {
    const rows = j.tastes.map((x) => {
      const max = 2.2, pos = (v) => `${Math.min(100, (v / max) * 100)}%`;
      return el("tr", {}, td(x.tag), td(String(x.v), "n"), td(fmt(x.rp, 2), "n"), td(`${fmt(x.lo, 2)}-${fmt(x.hi, 2)}`, "n"),
        td(el("div", { class: "bar" }, el("div", { class: "win", style: `left:${pos(x.lo)};width:calc(${pos(x.hi)} - ${pos(x.lo)})` }), el("div", { class: "dot", style: `left:${pos(x.rp)}` }))),
        td(el("span", { class: "st-" + x.status, text: x.status })), td(fmt(x.s, 1), "n"));
    });
    const a = j.tastes.find((x) => x.tag === "Thơm").parts;
    return el("div", {}, table(["Vị", "Mức mục tiêu", "Tỉ lệ so chuẩn", "Khoảng tối ưu", "", "", "Điểm"], rows, [1, 2, 3, 6]),
      el("p", { class: "hint", text: `Hương nấu ${fmt(a.base.r, 2)} lần chuẩn (${fmt(a.base.s, 1)} điểm)` + (a.hasTop ? `; hương tươi ${fmt(a.top.r, 2)} lần chuẩn (${fmt(a.top.s, 1)} điểm).` : ".") }),
      j.extras.length ? table(["Nguyên liệu ngoài công thức", "Mỗi bát", "Điểm tương thích", "Cộng/trừ"], j.extras.map((e) => el("tr", {}, td(e.ing), td(fmt(e.dose, 1), "n"), td(String(e.score), "n"), td(fmt(e.adj, 1), "n"))), [1, 2, 3]) : null);
  }
  if (resTab === "tex") return j.tex.length ? table(["Mục", "Chi tiết", "Điểm", "Hệ số k"], j.tex.map((x) => el("tr", {}, td(x.name), td(x.text), td(fmt(x.s, 1), "n"), td(fmt(x.k, 2), "n"))), [2, 3])
    : el("p", { class: "muted", text: "Không có mục kết cấu." });
  if (resTab === "biz") {
    const pIn = el("input", { type: "number", class: "num-in wide in", value: b.price, min: 1000, step: 1000, on: { change: (e) => { L.price = Number(e.target.value) || null; rejudge(); } } });
    const tIn = el("input", { type: "number", class: "num-in in", value: b.traffic, min: 0, step: 1, on: { change: (e) => { L.traffic = Number(e.target.value); rejudge(); } } });
    const rows = [["Chi phí cả mẻ (mọi nguyên liệu đã lấy)", money(b.costTotal)], ["Chi phí mỗi bát", money(b.costPortion)], ["Chi phí mỗi bát của món chuẩn", money(sumCost(ref.bought) / ref.bowls)],
      ["Giá thị trường (chi phí chuẩn x 2)", money(b.market)], ["Giá khách quen", money(b.ref)], ["Giá khách sẵn sàng trả (theo độ ngon)", money(b.wtp)],
      ["Điểm giá", fmt(b.priceScore, 2)], ["Độ hút khách", pct(b.attract)], ["Khách gọi", fmt(b.orders)], ["Bán được", `${b.sold} / ${j.bowl.bowls} bát`],
      ["Doanh thu", money(b.revenue)], ["Lợi nhuận", money(b.profit)], ["Biên lợi nhuận", b.margin === null ? "–" : pct(b.margin)]];
    return el("div", {}, el("div", { class: "row wrap-gap" }, el("label", { class: "inline" }, "Giá bán", pIn), el("label", { class: "inline" }, "Khách quan tâm mỗi đêm", tIn)),
      table(["Chỉ số", "Giá trị"], rows.map(([a, v]) => el("tr", {}, td(a), td(v, "n"))), [1]),
      el("h3", { text: "Thử giá" }),
      table(["Giá", "Điểm giá", "Độ hút khách", "Khách gọi", "Bán", "Doanh thu", "Lợi nhuận"], b.sweep.map((x) => el("tr", { class: x.price === b.best.price ? "ok-row" : "" },
        td(money(x.price), "n"), td(fmt(x.priceScore, 2), "n"), td(pct(x.attract), "n"), td(fmt(x.orders), "n"), td(fmt(x.sold), "n"), td(money(x.revenue), "n"), td(money(x.profit), "n"))), [0, 1, 2, 3, 4, 5, 6]));
  }
  return el("ol", { class: "log" }, L.k.log.map((x) => el("li", { text: `[${fmt(x.t, 1)}′] ${x.text}` })));
}
const sumCost = (bought) => Object.entries(bought).reduce((s, [n, q]) => s + q * (state.data.dm[n]?.priceG || 0), 0);

function exportResult() {
  const L = state.last, j = L.j, b = j.business;
  const wb = XLSX.utils.book_new();
  const sum = [["Món", `${j.dish.id} ${j.dish.name}`], ["Chế độ", L.mode], ["Độ ngon", j.total], ["Hạng", j.grade], ["Không phục vụ được vì", j.reasons.join(" ")],
    ["Thành phần", +j.S.comp.toFixed(1)], ["Vị", +j.S.taste.toFixed(1)], ["Kết cấu và độ chín", +j.S.texture.toFixed(1)], ["Hương", +j.S.aroma.toFixed(1)],
    ["Số bát", j.bowl.bowls], ["Nền mỗi bát (g)", Math.round(j.bowl.basePer)], ["Chi phí cả mẻ", Math.round(b.costTotal)], ["Chi phí mỗi bát", Math.round(b.costPortion)],
    ["Giá thị trường", b.market], ["Giá bán", b.price], ["Khách gọi", b.orders], ["Bán", b.sold], ["Doanh thu", b.revenue], ["Lợi nhuận", Math.round(b.profit)]];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sum), "Kết quả");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Mặt", "Nguyên nhân", "Điểm mất"], ...j.notes.map((n) => [n.dim, n.text, +n.loss.toFixed(2)])]), "Vì sao mất điểm");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Phút", "Thao tác"], ...L.k.log.map((x) => [x.t, x.text])]), "Nhật ký nấu");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Nguyên liệu", "Lượng", "Đơn vị", "Thành tiền"], ...Object.entries(L.k.bought).map(([n, q]) => [n, q, unitOf(n), Math.round(q * (state.data.dm[n]?.priceG || 0))])]), "Nguyên liệu đã dùng");
  const out = XLSX.write(wb, { bookType: "xlsx", type: "array" });
  download(`ket-qua-${j.dish.id}.xlsx`, out, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
}
function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = el("a", { href: url, download: name }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function loadScriptFile(file) {
  file.text().then((t) => {
    const o = JSON.parse(t);
    if (!Array.isArray(o.actions)) throw new Error("File không có danh sách actions.");
    if (o.dish && o.dish !== state.dishId) selectDish(o.dish);
    const sv = o.actions.find((a) => a[0] === "serve");
    state.free.actions = o.actions.filter((a) => a[0] !== "serve");
    state.free.k = replay(state.free.actions);
    if (sv) { state.ui.base = sv[1]; state.ui.tops = new Set(sv[2] || []); state.ui.spr = (sv[3] || []).map((x) => [...x]); $("#sv-bowls").value = sv[4] || ""; }
    setMode("free");
  }).catch((e) => { $("#free-err").textContent = "Không nạp được kịch bản: " + e.message; });
}

function renderHistory() {
  const h = store.get(HIST_KEY, []);
  $("#sec-hist").hidden = !h.length;
  $("#hist").replaceChildren(table(["Lúc", "Món", "Chế độ", "Điểm", "Hạng", "Bát", "Chi phí/bát", "Lợi nhuận", "Mất điểm nhiều nhất"],
    h.slice(0, 20).map((x) => el("tr", {}, td(new Date(x.t).toLocaleString("vi-VN")), td(x.dish), td(x.mode), td(fmt(x.total, 1), "n"),
      td(el("span", { class: "badge " + gradeClass(x.grade), text: x.grade })), td(fmt(x.bowls), "n"), td(money(x.cost), "n"), td(money(x.profit), "n"), td(x.top))), [3, 5, 6, 7]));
}

function runTests() {
  const box = $("#tests"); box.replaceChildren(el("p", { class: "muted", text: "Đang chạy..." }));
  setTimeout(() => {
    let res;
    try { res = runCases(state.data, state.cfg); } catch (e) { box.replaceChildren(el("p", { class: "err", text: "Lỗi: " + e.message })); return; }
    const order = [];
    for (const d of [...new Set(res.map((r) => r.d))]) {
      const rs = res.filter((r) => r.d === d);
      order.push(...rs.filter((r) => r.name === "Chuẩn"), ...rs.filter((r) => r.name !== "Chuẩn").sort((a, b) => a.expect[0] + a.expect[1] - b.expect[0] - b.expect[1]));
    }
    const pass = res.filter((r) => r.ok).length;
    box.replaceChildren(el("p", { class: pass === res.length ? "good" : "warn", text: `${pass}/${res.length} kịch bản nằm trong khoảng kỳ vọng của người nấu thật.` }),
      table(["Món", "Tình huống", "Kỳ vọng", "Điểm", "Hạng", "TP/Vị/KC/Hương", "Nguyên nhân chính"], order.map((r) => el("tr", { class: r.ok ? "ok-row" : "bad-row" },
        td(r.d), td(r.name), td(`${r.expect[0]}-${r.expect[1]}`, "n"), td(r.total === null ? "lỗi" : fmt(r.total, 1), "n"), td(r.grade),
        td(Object.values(r.S).map((x) => fmt(x)).join(" / "), "nowrap"), td((r.reasons ? r.reasons + " " : "") + r.top))), [2, 3]));
  }, 30);
}

// ---------------------------------------------------------------- wiring
$("#file").addEventListener("change", async (e) => {
  const f = e.target.files[0]; if (!f) return;
  $("#data-status").className = "muted"; $("#data-status").textContent = "Đang đọc " + f.name + "...";
  try { await loadBuffer(await f.arrayBuffer(), f.name); } catch (err) { showLoadError(err); }
  e.target.value = "";
});
$("#btn-default").addEventListener("click", loadDefault);
document.querySelectorAll(".app-tab").forEach((b) => b.addEventListener("click", () => setApp(b.dataset.app)));
["#dish-q", "#dish-group", "#dish-method", "#dish-region"].forEach((s) => $(s).addEventListener("input", renderDishes));
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
$("#std-portions").addEventListener("change", (e) => {
  const v = Math.round(Number(e.target.value));
  if (!(v >= 1 && v <= 200)) { e.target.value = state.std.portions; return; }
  state.std.portions = v; resetStd(); renderStd();
});
$("#std-reset").addEventListener("click", () => { resetStd(); renderStd(); });
$("#std-cook").addEventListener("click", cookStd);
$("#std-to-free").addEventListener("click", stdToFree);
document.querySelectorAll("[data-cook]").forEach((b) => b.addEventListener("click", () => doAct(["cook", Number(b.dataset.cook)])));
$("#cook-go").addEventListener("click", () => { const n = Number($("#cook-n").value); if (n > 0 && n <= 600) doAct(["cook", n]); else $("#free-err").textContent = "Số phút từ 0,5 đến 600."; });
$("#undo").addEventListener("click", undo);
$("#free-reset").addEventListener("click", () => { if (!state.free.actions.length || confirm("Bỏ hết thao tác và làm lại từ đầu?")) { resetFree(); renderFree(); } });
$("#buy").addEventListener("click", buy);
$("#buy-ing").addEventListener("change", buyInfo);
$("#buy-qty").addEventListener("keydown", (e) => { if (e.key === "Enter") buy(); });
document.querySelectorAll("[data-vessel]").forEach((b) => b.addEventListener("click", () => {
  const kind = b.dataset.vessel, vs = state.free.k.vessels;
  let n = 1; while (vs[`${kind} ${n}`]) n++;
  doAct(["vessel", `${kind} ${n}`, kind]);
}));
$("#sv-base").addEventListener("change", (e) => { state.ui.base = e.target.value; renderServe(); });
$("#sv-add-spr").addEventListener("click", () => { state.ui.spr.push(["", ""]); renderServe(); });
$("#serve").addEventListener("click", serveFree);
$("#save-script").addEventListener("click", () => download(`bep-tu-do-${state.dishId}.json`, JSON.stringify({ dish: state.dishId, actions: state.free.actions }, null, 1), "application/json"));
$("#load-script").addEventListener("change", (e) => { const f = e.target.files[0]; if (f) loadScriptFile(f); e.target.value = ""; });
$("#hist-clear").addEventListener("click", () => { if (confirm("Xóa toàn bộ lịch sử nấu thử?")) { store.set(HIST_KEY, []); renderHistory(); } });
$("#run-tests").addEventListener("click", runTests);
window.addEventListener("error", (e) => console.error(e.error || e.message));
loadDefault();
