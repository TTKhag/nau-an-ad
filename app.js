// UI wiring. All calculations live in logic.js (pure functions).
import * as XLSX from "./vendor/xlsx-0.18.5.mjs";
import { parseWorkbook, TAGS } from "./parse.js";
import { simulate, defaultLines, roleOptions, compatOf, dishRoles, freshness, lotFreshness, dataChecks } from "./logic.js";

const $ = (s) => document.querySelector(s);
const fmt = (x, d = 0) => (x === null || x === undefined || x === "" || Number.isNaN(x) ? "–" : Number(x).toLocaleString("vi-VN", { maximumFractionDigits: d, minimumFractionDigits: 0 }));
const money = (x) => (x === null || x === undefined ? "–" : fmt(Math.round(x)));
const pct = (x) => (x === null || x === undefined ? "–" : fmt(x * 100, 1) + "%");
let uid = 1;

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
const gradeClass = (g) => ({ "Hoàn hảo": "g-S", S: "g-S", A: "g-A", B: "g-B", C: "g-C", D: "g-D", F: "g-F" }[g] || "g-bad");
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ } },
};

const state = { data: null, dishId: null, portions: 10, lines: [], proc: {}, today: 0, result: null, cp: {}, tab: "tong" };

// ---------------------------------------------------------------- loading
async function loadBuffer(buf, name) {
  const wb = XLSX.read(buf, { type: "array" });
  const data = parseWorkbook(XLSX, wb, name);
  if (!data.dishes.length) throw new Error("File không có món nào ở sheet Món ăn.");
  state.data = data; state.today = data.today; state.dishId = null; state.result = null;
  $("#today").value = data.today;
  $("#data-status").className = "muted";
  $("#data-status").textContent = `Đã nạp: ${name} · ${data.dishes.length} món · ${Object.keys(data.dm).length} nguyên liệu · ${data.recipe.length} dòng công thức · ${data.lots.length} lô trong kho.`;
  renderChecks(); renderDishes();
  ["#sec-prep", "#sec-proc", "#sec-sell", "#sec-result"].forEach((s) => ($(s).hidden = true));
  $("#sec-dish").hidden = false;
}
async function loadDefault() {
  $("#data-status").textContent = "Đang nạp file mặc định...";
  try {
    const res = await fetch("./data/cong-thuc-mac-dinh.xlsx");
    if (!res.ok) throw new Error("Không tải được file mặc định (" + res.status + "). Hãy mở trang qua máy chủ web, không mở trực tiếp file.");
    await loadBuffer(await res.arrayBuffer(), "cong-thuc-mac-dinh.xlsx");
  } catch (e) { showLoadError(e); }
}
function showLoadError(e) {
  $("#data-status").className = "err";
  $("#data-status").textContent = "Lỗi nạp công thức: " + e.message;
}
$("#file").addEventListener("change", async (ev) => {
  const f = ev.target.files[0]; if (!f) return;
  $("#data-status").textContent = "Đang đọc " + f.name + "...";
  try { await loadBuffer(await f.arrayBuffer(), f.name); } catch (e) { showLoadError(e); }
  ev.target.value = "";
});
$("#btn-default").addEventListener("click", loadDefault);
$("#today").addEventListener("change", () => { state.today = Number($("#today").value) || 0; if (state.dishId) { renderPrep(); state.result && cook(); } });

function renderChecks() {
  const list = $("#check-list"); list.replaceChildren();
  const cs = dataChecks(state.data);
  const errs = cs.filter((c) => c.count > 0).length;
  cs.forEach((c) => list.append(el("li", { class: c.count ? "bad" : "good" }, `${c.name}: ${c.count ? c.count + " lỗi" : "OK"}`, c.count ? el("div", { class: "desc", text: c.items.join("; ") }) : null)));
  $("#checks").hidden = false;
  $("#checks").querySelector("summary").textContent = errs ? `Kiểm tra dữ liệu: ${errs} mục cần xem` : "Kiểm tra dữ liệu: tất cả OK";
}

// ---------------------------------------------------------------- dishes
function renderDishes() {
  const g = $("#dish-grid"); g.replaceChildren();
  for (const d of state.data.dishes) {
    g.append(el("button", { class: "dish" + (d.id === state.dishId ? " on" : ""), on: { click: () => selectDish(d.id) } },
      el("b", { text: d.name }), el("small", { text: `${d.id} · ${d.group}` }), el("small", { text: d.prep }),
      el("small", { text: `Giá thị trường ${money(d.market)} · khách quen ${money(d.ref)}` })));
  }
}
function selectDish(id) {
  state.dishId = id; state.result = null; state.cp = {}; state.proc = {};
  const d = dish();
  state.portions = d.batch || 10;
  $("#portions").value = state.portions;
  fillStandard();
  $("#prep-title").textContent = d.name;
  $("#dish-desc").textContent = [d.desc, d.audience && "Khách: " + d.audience].filter(Boolean).join(" · ");
  $("#target").value = ""; $("#price").value = ""; $("#traffic").value = state.data.P.traffic;
  ["#sec-prep", "#sec-proc", "#sec-sell"].forEach((s) => ($(s).hidden = false));
  $("#sec-result").hidden = true;
  renderDishes(); renderPrep(); renderProc();
  $("#sec-prep").scrollIntoView({ behavior: "smooth", block: "start" });
}
const dish = () => state.data.dishes.find((d) => d.id === state.dishId);
function fillStandard() {
  state.lines = defaultLines(state.data, state.dishId, state.portions).map((l) => ({ id: uid++, ing: l.ing, qty: l.qty, step: "", src: "new", mode: "Tủ lạnh", days: 1, hours: 1 }));
}
$("#btn-fill").addEventListener("click", () => {
  state.portions = Math.max(1, Number($("#portions").value) || 1);
  fillStandard(); state.cp = {}; renderPrep(); renderProc();
});
$("#btn-clear").addEventListener("click", () => {
  if (!confirm("Xóa toàn bộ nguyên liệu đã chọn?")) return;
  state.lines = []; state.cp = {}; renderPrep(); renderProc();
});

// ---------------------------------------------------------------- freshness of a line
function lineFresh(l) {
  const data = state.data;
  if (l.src === "new") return { value: 100, status: "Tươi", text: "Mới mua" };
  if (l.src === "manual") {
    const f = freshness(data, l.ing, { mode: l.mode, days: Number(l.days) || 0, hoursOut: Number(l.hours) || 0 });
    return { ...f, text: `Tự nhập: ${l.days} ngày ${l.mode.toLowerCase()}` };
  }
  const lot = data.lots.find((x) => x.id === l.src);
  if (!lot) return { value: 100, status: "Tươi", text: "Mới mua" };
  const f = lotFreshness(data, lot, state.today);
  return { ...f, text: `Lô ${lot.id}` };
}
const unitOf = (ing) => {
  const r = state.data.recipe.find((x) => x.dish === state.dishId && x.ing === ing);
  if (r) return r.unit;
  return state.data.dm[ing]?.liq ? "ml" : "g";
};

// ---------------------------------------------------------------- ingredient tables
function stepSelect(l) {
  const steps = state.data.steps[state.dishId] || [];
  const std = state.data.recipe.find((x) => x.dish === state.dishId && x.ing === l.ing);
  const s = el("select", { class: "in", on: { change: (e) => { l.step = e.target.value; onChange(); } } },
    el("option", { value: "", text: std ? `Theo công thức (bước ${std.step})` : "Mặc định (bước cuối)" }),
    steps.map((st) => el("option", { value: String(st.k), text: `Bước ${st.k}: ${st.name}` })));
  s.value = l.step ? String(l.step) : "";
  return s;
}
function freshCell(l) {
  const lots = state.data.lots.filter((x) => x.ing === l.ing);
  const s = el("select", { class: "in", on: { change: (e) => { l.src = e.target.value; renderPrep(); onChange(); } } },
    el("option", { value: "new", text: "Mới mua" }),
    lots.map((lot) => { const f = lotFreshness(state.data, lot, state.today); return el("option", { value: lot.id, text: `${lot.id}: ${Math.max(0, state.today - lot.dayIn)} ngày ${lot.mode.toLowerCase()} · ${fmt(f.value, 1)} ${f.status}` }); }),
    el("option", { value: "manual", text: "Tự nhập thời gian bảo quản" }));
  s.value = l.src;
  const f = lineFresh(l);
  const box = el("div", {}, s);
  if (l.src === "manual") {
    box.append(el("div", { class: "fresh-box" },
      el("input", { type: "number", min: 0, step: 0.5, value: l.days, title: "Số ngày", on: { change: (e) => { l.days = e.target.value; renderPrep(); onChange(); } } }), "ngày",
      el("select", { on: { change: (e) => { l.mode = e.target.value; renderPrep(); onChange(); } } }, ["Thường", "Tủ lạnh", "Đông lạnh"].map((m) => el("option", { value: m, text: m, selected: m === l.mode }))),
      el("input", { type: "number", min: 0, step: 1, value: l.hours, title: "Giờ để ngoài trước khi cất", on: { change: (e) => { l.hours = e.target.value; renderPrep(); onChange(); } } }), "giờ ngoài"));
  }
  const cls = f.status === "Tươi" ? "g-S" : f.status === "Giảm tươi" ? "g-A" : f.status === "Kém tươi" ? "g-B" : "g-bad";
  box.append(el("div", {}, el("span", { class: "badge " + cls, text: `${fmt(f.value, 1)} · ${f.status}` })));
  return box;
}
function qtyInput(l) {
  return el("input", { type: "number", class: "in num-in", min: 0, step: "any", value: l.qty, on: { change: (e) => { l.qty = Number(e.target.value) || 0; onChange(); } } });
}
function delBtn(l) {
  return el("button", { class: "btn icon", title: "Bỏ dòng này", text: "✕", on: { click: () => { state.lines = state.lines.filter((x) => x !== l); renderPrep(); onChange(); } } });
}
function lineRole(l) { const c = compatOf(state.data, state.dishId, l.ing); return c && c.role !== "(thêm vào)" ? c.role : null; }

function renderPrep() {
  const data = state.data, roles = dishRoles(data, state.dishId);
  const rows = [];
  for (const ro of roles) {
    const opts = roleOptions(data, state.dishId, ro.role);
    const mine = state.lines.filter((l) => lineRole(l) === ro.role);
    const add = el("button", { class: "btn ghost small", text: "+ Thêm", title: "Thêm nguyên liệu cho vai trò này", on: { click: () => {
      const used = new Set(mine.map((l) => l.ing));
      const o = opts.find((x) => !used.has(x.ing)) || opts[0];
      if (o) { state.lines.push({ id: uid++, ing: o.ing, qty: 0, step: "", src: "new", mode: "Tủ lạnh", days: 1, hours: 1 }); renderPrep(); }
    } } });
    rows.push(el("tr", { class: "grp" }, el("td", { colSpan: 6 }, el("div", { class: "role-head" }, el("b", { text: ro.role }),
      el("span", { class: "badge " + (ro.type === "Cốt lõi" ? "req" : ro.type === "Tùy chọn" ? "opt" : ""), text: ro.type === "Cốt lõi" ? "Bắt buộc" : ro.type }),
      el("span", { class: "badge", text: ro.func }), el("span", { class: "badge", text: "Quan trọng " + ro.imp }),
      el("span", { class: "badge", text: `Chuẩn ${fmt(ro.std, 2)} ${ro.unit}/phần` + (ro.min ? ` · tối thiểu ${fmt(ro.min)}` : "") }),
      el("span", { class: "badge", text: ro.chia === "Phần" ? "Chia từng phần" : "Nấu chung cả nồi" }),
      ro.carrier ? el("span", { class: "badge req", text: "Nền nồi" }) : null, add))));
    if (!mine.length) rows.push(el("tr", {}, el("td", { colSpan: 6, class: "muted", text: ro.type === "Tùy chọn" ? "Không dùng (tùy chọn)." : "Chưa có nguyên liệu: vai trò này sẽ bị tính là thiếu." })));
    for (const l of mine) {
      const c = compatOf(data, state.dishId, l.ing);
      const sel = el("select", { class: "in", on: { change: (e) => { l.ing = e.target.value; l.src = "new"; renderPrep(); onChange(); } } },
        opts.map((o) => el("option", { value: o.ing, text: `${o.ing} (${o.score === 10 ? "chuẩn" : "thay thế " + o.score + "/10"})` })));
      sel.value = l.ing;
      const cost = (Number(l.qty) || 0) * (data.dm[l.ing]?.priceG || 0);
      rows.push(el("tr", {}, el("td", {}, sel, c && c.conv !== 1 ? el("div", { class: "desc", text: `Quy đổi: 1 ${unitOf(l.ing)} = ${c.conv} đơn vị chuẩn` }) : null),
        el("td", { class: "nowrap" }, qtyInput(l), " ", unitOf(l.ing)), el("td", {}, stepSelect(l)), el("td", {}, freshCell(l)), el("td", { class: "n", text: money(cost) }), el("td", {}, delBtn(l))));
    }
  }
  $("#role-tables").replaceChildren(table(["Nguyên liệu", "Lượng", "Cho vào ở bước", "Nguồn và độ tươi", "Chi phí", ""], rows, [4]));
  // extras
  const extras = state.lines.filter((l) => !lineRole(l));
  const xrows = extras.map((l) => {
    const c = compatOf(data, state.dishId, l.ing);
    const inp = el("input", { class: "in", list: "ing-list", value: l.ing, placeholder: "Gõ tên nguyên liệu", on: { change: (e) => { l.ing = e.target.value.trim(); l.src = "new"; renderPrep(); onChange(); } } });
    const known = !!data.dm[l.ing];
    const info = !l.ing ? "" : !known ? "Không có trong danh mục" : c ? `Điểm tương thích ${c.score > 0 ? "+" : ""}${c.score} · liều tham chiếu ${fmt(c.ref, 2)} ${unitOf(l.ing)}/phần` : `Không có trong bảng: điểm ${data.P.DEFC}, liều ${data.P.DEFR}/phần`;
    const cost = (Number(l.qty) || 0) * (data.dm[l.ing]?.priceG || 0);
    return el("tr", {}, el("td", {}, inp, el("div", { class: "desc " + (known ? "" : "bad"), text: info })), el("td", {}, qtyInput(l), " ", l.ing ? unitOf(l.ing) : ""),
      el("td", {}, stepSelect(l)), el("td", {}, known ? freshCell(l) : ""), el("td", { class: "n", text: money(cost) }), el("td", {}, delBtn(l)));
  });
  $("#extra-table").replaceChildren(table(["Nguyên liệu", "Lượng", "Cho vào ở bước", "Nguồn và độ tươi", "Chi phí", ""],
    xrows.length ? xrows : [el("tr", {}, el("td", { colSpan: 6, class: "muted", text: "Chưa thêm gì." }))], [4]));
  const dl = $("#ing-list");
  if (!dl.childElementCount) Object.keys(data.dm).sort((a, b) => a.localeCompare(b, "vi")).forEach((n) => dl.append(el("option", { value: n })));
}
$("#btn-add-extra").addEventListener("click", () => { state.lines.push({ id: uid++, ing: "", qty: 0, step: "", src: "new", mode: "Tủ lạnh", days: 1, hours: 1 }); renderPrep(); });

// ---------------------------------------------------------------- process
const WET = new Set(["Chín", "Chiết xuất", "Cô đặc"]);
function firePresets(s) {
  const tol = s.tolT || 5;
  const cap = (t) => (WET.has(s.type) && s.temp <= 100 ? Math.min(100, t) : t);
  return [["std", "Đúng chuẩn", s.temp], ["low", "Nhỏ hơn", s.temp - 2 * tol], ["vlow", "Rất nhỏ", s.temp - 4 * tol],
    ["high", "Lớn hơn", cap(s.temp + 2 * tol)], ["vhigh", "Rất lớn", cap(s.temp + 4 * tol)], ["custom", "Tự nhập", null]];
}
let procRefs = { ings: {}, cps: {} };
function ingsAtStep(k) {
  const data = state.data, steps = data.steps[state.dishId] || [];
  return state.lines.filter((l) => l.ing && Number(l.qty) > 0 && Number(l.step || (data.recipe.find((x) => x.dish === state.dishId && x.ing === l.ing)?.step) || steps.at(-1)?.k) === k)
    .map((l) => `${l.ing} ${fmt(l.qty, 1)} ${unitOf(l.ing)}`).join(", ") || "–";
}
function showCp(j) {
  const ref = procRefs.cps[j]; if (!ref) return;
  const res = state.cp[j], c = ref.c;
  ref.resBox.replaceChildren();
  if (res) {
    ref.resBox.append(el("span", { class: res.rEnd > res.hi || res.rEnd < res.lo ? "bad" : "good", text: res.verdict }),
      ` · tỉ lệ ${c.tag.toLowerCase()} lúc nếm ${fmt(res.rNow, 2)}, khi xong ${fmt(res.rEnd, 2)} (khoảng ${fmt(res.lo, 2)}-${fmt(res.hi, 2)}) · ${res.hint} · ${res.fixable}`,
      res.guide ? el("div", { class: "desc", text: "Hướng dẫn công thức: " + res.guide }) : null);
  }
  ref.fixBtn.disabled = !(res && (res.rEnd < res.lo ? res.addQty > 0 && res.fixIng : res.rEnd > res.hi));
}
function refreshProcInfo() {
  for (const [k, td] of Object.entries(procRefs.ings)) td.textContent = ingsAtStep(Number(k));
  for (const j of Object.keys(procRefs.cps)) showCp(j);
}
function renderProc() {
  const data = state.data, steps = data.steps[state.dishId] || [], cps = data.tastes[state.dishId] || [];
  const rows = [];
  procRefs = { ings: {}, cps: {} };
  for (const s of steps) {
    const p = (state.proc[s.k] ||= { temp: "", time: "", fire: "std" });
    let fireCell = el("span", { class: "muted", text: "Không dùng lửa" }), tempCell = el("span", { class: "muted", text: "–" });
    if (s.temp !== null) {
      const presets = firePresets(s);
      const tempIn = el("input", { type: "number", class: "in num-in", step: 1, value: p.temp === "" ? s.temp : p.temp, on: { change: (e) => {
        p.temp = e.target.value === "" ? "" : Number(e.target.value); p.fire = "custom"; fireSel.value = "custom"; onChange();
      } } });
      const fireSel = el("select", { class: "in", on: { change: (e) => {
        p.fire = e.target.value; const pr = presets.find((x) => x[0] === p.fire);
        if (pr && pr[2] !== null) { p.temp = pr[0] === "std" ? "" : pr[2]; tempIn.value = pr[2]; }
        onChange();
      } } }, presets.map((x) => el("option", { value: x[0], text: x[2] === null ? x[1] : `${x[1]} (${x[2]}°C)` })));
      fireSel.value = p.fire || "std";
      fireCell = fireSel; tempCell = el("span", {}, tempIn, " °C");
    }
    const timeIn = el("input", { type: "number", class: "in num-in", min: 0, step: "any", value: p.time === "" ? s.time : p.time, on: { change: (e) => { p.time = e.target.value === "" ? "" : Number(e.target.value); onChange(); } } });
    rows.push(el("tr", {},
      el("td", { text: s.k }),
      el("td", {}, el("b", { text: s.name }), el("div", { class: "desc", text: s.desc }), el("div", { class: "desc", text: `Nếu quá: ${s.over || "-"} · Nếu thiếu: ${s.under || "-"}` })),
      el("td", {}, s.method, el("div", { class: "desc", text: `${s.type} · ${s.stage}` })),
      el("td", {}, s.temp !== null ? `${s.temp} ± ${s.tolT} °C` : "–", el("div", { class: "desc", text: `${fmt(s.time, 1)} ± ${fmt(s.tolM, 1)} phút` })),
      el("td", {}, fireCell), el("td", {}, tempCell), el("td", {}, timeIn, " phút"),
      (procRefs.ings[s.k] = el("td", { class: "desc", text: ingsAtStep(s.k) }))));
    cps.forEach((c, j) => {
      if (c.step !== s.k) return;
      const resBox = el("div", { class: "cp-res" });
      const fixBtn = el("button", { class: "btn ghost small", text: "Nêm theo gợi ý", disabled: true, on: { click: () => applyFix(j, c) } });
      procRefs.cps[j] = { c, resBox, fixBtn };
      rows.push(el("tr", { class: "cp" }, el("td", { text: "Nếm" }),
        el("td", { colSpan: 5 }, el("b", { text: `Mốc nếm ${c.time}: ${c.text}` }), el("div", { class: "desc", text: `Mong đợi: ${c.expected}. ${c.note}` }), resBox),
        el("td", { colSpan: 2 },
          el("button", { class: "btn small", text: "Nếm thử", on: { click: () => tasteAt(j) } }), " ",
          fixBtn)));
    });
  }
  $("#proc-table").replaceChildren(table(["Bước", "Tên bước", "Phương pháp", "Chuẩn", "Lửa", "Nhiệt độ", "Thời gian", "Cho vào ở bước này"], rows));
  Object.keys(procRefs.cps).forEach(showCp);
}
function tasteAt(j) {
  try { const r = simulate(state.data, buildInput()); state.cp[j] = r.checkpoints[j]; showCp(j); }
  catch (e) { alert("Không tính được: " + e.message); }
}
function applyFix(j, c) {
  const res = state.cp[j]; if (!res) return;
  if (res.rEnd < res.lo && res.fixIng && res.addQty > 0) {
    state.lines.push({ id: uid++, ing: res.fixIng, qty: Math.max(1, Math.round(res.addQty)), step: String(c.step), src: "new", mode: "Tủ lạnh", days: 1, hours: 1 });
  } else if (res.rEnd > res.hi) {
    const water = state.lines.filter((l) => state.data.dm[l.ing]?.liq).reduce((s, l) => s + Number(l.qty || 0), 0) || 1000;
    const dil = res.rEnd / res.hi - 1;
    if (dil > state.data.P.dilLim && !confirm(`Cần pha thêm khoảng ${Math.round(dil * 100)}% nước, vượt giới hạn ${Math.round(state.data.P.dilLim * 100)}%: các vị khác sẽ nhạt theo và món chỉ đỡ một phần. Vẫn pha?`)) return;
    state.lines.push({ id: uid++, ing: "Nước lọc", qty: Math.round(water * dil), step: String(c.step), src: "new", mode: "Tủ lạnh", days: 1, hours: 1 });
  }
  renderPrep(); refreshProcInfo(); tasteAt(j);
  if (state.result) cook(true);
}

// ---------------------------------------------------------------- simulate
function buildInput() {
  const proc = {};
  for (const [k, p] of Object.entries(state.proc)) proc[k] = { temp: p.temp, time: p.time };
  return {
    dishId: state.dishId, proc,
    lines: state.lines.filter((l) => l.ing).map((l) => ({ ing: l.ing, qty: Number(l.qty) || 0, step: l.step ? Number(l.step) : null, fresh: lineFresh(l).value, lot: l.src })),
    target: $("#target").value ? Number($("#target").value) : null,
    price: $("#price").value ? Number($("#price").value) : null,
    traffic: $("#traffic").value !== "" ? Number($("#traffic").value) : null,
  };
}
function onChange() {
  state.cp = {};
  refreshProcInfo();
  if (state.result) cook(true);
}
["#target", "#price", "#traffic"].forEach((s) => $(s).addEventListener("change", () => state.result && cook(true)));
$("#btn-cook").addEventListener("click", () => cook(false));

function cook(silent) {
  try {
    const r = simulate(state.data, buildInput());
    state.result = r;
    renderResult();
    $("#sec-result").hidden = false;
    $("#cook-msg").textContent = silent ? "Kết quả đã cập nhật theo thay đổi." : "";
    if (!silent) $("#sec-result").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (e) { $("#cook-msg").className = "err"; $("#cook-msg").textContent = "Không nấu được: " + e.message; }
}

// ---------------------------------------------------------------- result
function stat(k, v, cls = "") { return el("div", { class: "stat " + cls }, el("div", { class: "k", text: k }), el("div", { class: "v" }, v)); }
function summaryRows(r) {
  const s = r.scores, b = r.business;
  return [
    ["Số phần phục vụ được (cho bao nhiêu người)", fmt(r.Pserv)], ["Số phần của nồi (theo nền nồi)", fmt(r.Npot, 1)], ["Điểm nghẽn", r.bottleneck || "–"],
    ["Điểm tổng (0-100)", fmt(s.total, 1)], ["Hạng món", s.grade], ["Lý do bị chặn", s.reasons.join(" ") || "Không"],
    ["Điểm định lượng (đúng lượng từng vai trò)", fmt(s.roles, 1)], ["Điểm cân bằng vị", fmt(s.taste, 1)], ["Cộng/trừ nguyên liệu thêm", fmt(s.adj, 1)],
    ["Hệ số chế biến K (từ quy trình)", fmt(s.K, 3)], ["Hệ số độ tươi", fmt(s.QF, 3)],
    ["Nước còn lại so với chuẩn", fmt(r.summary.wRatio, 2)], ["Hệ số chiết xuất", fmt(r.summary.Eext, 2)], ["Hệ số nồng độ nước sốt", fmt(r.summary.CF, 2)],
    ["Chi phí nguyên liệu đã bỏ vào nồi", money(b.costTotal)], ["Chi phí mỗi phần phục vụ", money(b.costPortion)],
    ["Giá thị trường (chi phí chuẩn x 2)", money(b.market)], ["Giá khách quen (quán ngoài đời)", money(b.ref)], ["Giá khách sẵn sàng trả (theo điểm)", money(b.wtp)],
    ["Giá bán áp dụng", money(b.price)], ["Điểm giá (0-1)", fmt(b.priceScore, 2)], ["Độ hút khách", pct(b.attract)],
    ["Lượng khách quan tâm", fmt(b.traffic)], ["Khách gọi món", fmt(b.orders)], ["Phần bán được", fmt(b.sold)], ["Doanh thu", money(b.revenue)],
    ["Nguyên liệu sống còn dùng lại được (giá trị)", money(b.leftover)], ["Hao hụt: phần nấu sẵn không bán được", money(b.waste)],
    ["Lợi nhuận đêm", money(b.profit)], ["Biên lợi nhuận", pct(b.margin)], ["Giá cho lãi cao nhất", `${money(b.best.price)} (lãi ${money(b.best.profit)})`],
  ];
}
const TABS = [["tong", "Bảng tổng hợp"], ["vi", "Hồ sơ vị"], ["vaitro", "Vai trò"], ["quytrinh", "Quy trình"], ["nem", "Mốc nếm"], ["nl", "Nguyên liệu"], ["gia", "Thử giá"]];
function renderResult() {
  const r = state.result, s = r.scores, b = r.business;
  $("#hero").replaceChildren(...[
    stat("Phục vụ được", el("span", {}, `${fmt(r.Pserv)} phần`, el("div", { class: "desc", text: `Nồi đủ ${fmt(r.Npot, 1)} phần · nghẽn: ${r.bottleneck || "–"}` })), "main"),
    stat("Độ ngon", el("span", {}, `${fmt(s.total, 1)} `, el("span", { class: "badge " + gradeClass(s.grade), text: s.grade })), s.blocked ? "block" : "main"),
    stat("Chi phí mỗi phần", money(b.costPortion)),
    stat("Giá thị trường", money(b.market)),
    stat("Độ hút khách", pct(b.attract)),
    stat("Lợi nhuận đêm", el("span", { class: b.profit >= 0 ? "good" : "bad", text: money(b.profit) })),
    s.blocked ? stat("Bị chặn vì", el("span", { class: "bad", style: "font-size:15px", text: s.reasons.join(" ") }), "block") : null].filter(Boolean));
  $("#tabs").replaceChildren(...TABS.map(([k, t]) => el("button", { class: "tab" + (state.tab === k ? " on" : ""), text: t, on: { click: () => { state.tab = k; renderResult(); } } })));
  const body = $("#tab-body");
  const tr = (cells, nums = []) => el("tr", {}, cells.map((c, i) => el("td", { class: nums.includes(i) ? "n" : "" }, c)));
  if (state.tab === "tong") body.replaceChildren(table(["Chỉ số", "Giá trị"], summaryRows(r).map(([k, v]) => tr([k, v], [1])), [1]));
  if (state.tab === "vi") {
    const maxR = Math.max(2, ...r.flavour.map((f) => f.rp));
    body.replaceChildren(el("p", { class: "hint", text: "Tỉ lệ cảm nhận so với món chuẩn, sau tương tác giữa các vị. Vạch xanh là khoảng tối ưu; vạch đen là món của bạn." }),
      table(["Vị", "Mức mục tiêu", "Cường độ thực", "Cường độ chuẩn", "Tỉ lệ", "Sau tương tác", "Khoảng tối ưu", "", "Điểm", "Trạng thái"],
        r.flavour.map((f) => {
          const bar = el("div", { class: "bar" }, el("div", { class: "win", style: `left:${(f.lo / maxR) * 100}%;width:${((Math.min(f.hi, maxR) - f.lo) / maxR) * 100}%` }),
            el("div", { class: "dot", style: `left:calc(${(Math.min(f.rp, maxR) / maxR) * 100}% - 2px)` }));
          return tr([f.tag, f.v, fmt(f.actual), fmt(f.std), fmt(f.r, 2), fmt(f.rp, 2), `${fmt(f.lo, 2)} – ${fmt(f.hi, 2)}`, bar, fmt(f.score, 0), el("span", { class: "st-" + f.status, text: f.status })], [2, 3, 4, 5, 8]);
        }), [2, 3, 4, 5, 8]));
  }
  if (state.tab === "vaitro") body.replaceChildren(table(["Vai trò", "Loại", "Nhóm chức năng", "Quan trọng", "Tổng lượng (quy đổi)", "Chuẩn/phần", "Tỉ lệ so chuẩn", "Hạng", "Tương thích TB", "Điểm", "Sức chứa", "Tồn sau bán (không phạt)"],
    r.roles.map((ro) => tr([ro.role, ro.type, ro.func, ro.imp, fmt(ro.L, 1), fmt(ro.std, 2), ro.included ? fmt(ro.ratio, 2) : "không dùng",
      ro.included ? el("span", { class: "badge " + gradeClass(ro.grade), text: ro.grade }) : "–", fmt(ro.compatAvg, 1), fmt(ro.score, 1), ro.cap === null ? "–" : fmt(ro.cap), fmt(ro.left, 1)], [3, 4, 5, 6, 8, 9, 10, 11])), [3, 4, 5, 6, 8, 9, 10, 11]));
  if (state.tab === "quytrinh") body.replaceChildren(
    el("p", { class: "hint", text: `K = ${fmt(r.summary.Kproc, 3)} · nước còn lại ${fmt(r.summary.wRatio, 2)} lần chuẩn · chiết xuất ${fmt(r.summary.Eext, 2)} · hương từ bước tạo hương ${fmt(r.summary.aroma, 2)}` + (r.summary.dry ? " · CẠN CHÁY" : "") }),
    table(["Bước", "Tên", "Kiểu", "Nhiệt dùng", "Phút dùng", "Liều nhiệt", "Lệch thiếu", "Lệch quá", "Phần trừ", "Nhận xét"],
      r.proc.map((p) => tr([p.k, p.name, p.type, p.tempUsed === null ? "–" : fmt(p.tempUsed), fmt(p.timeUsed, 1), fmt(p.dose, 2), fmt(p.zU, 1), fmt(p.zO, 1), pct(p.pen),
        el("span", { class: p.fatal ? "bad" : p.pen > 0 ? "warn" : "good", text: p.comment })], [3, 4, 5, 6, 7, 8])), [3, 4, 5, 6, 7, 8]));
  if (state.tab === "nem") body.replaceChildren(r.checkpoints.length ? table(["Bước", "Thời điểm", "Vị cần nếm", "Tỉ lệ lúc nếm", "Tỉ lệ khi xong", "Khoảng", "Nhận định", "Gợi ý", "Sửa được?"],
    r.checkpoints.map((c) => tr([c.step, c.time, c.text, fmt(c.rNow, 2), fmt(c.rEnd, 2), `${fmt(c.lo, 2)} – ${fmt(c.hi, 2)}`, c.verdict, c.hint, c.fixable], [3, 4]))) : el("p", { class: "muted", text: "Món này không có mốc nếm." }));
  if (state.tab === "nl") body.replaceChildren(table(["Nguyên liệu", "Lượng", "Vai trò", "Điểm TT", "Cách chia", "Bước cho vào", "Liều mỗi phần", "Độ tươi", "Cộng/trừ", "Chi phí"],
    r.lines.map((l) => tr([l.ing, `${fmt(l.qty, 1)} ${l.unit}`, l.role, l.score, l.chia, l.step, fmt(l.dose, 2), `${fmt(l.fresh, 1)} ${l.freshStatus}`, fmt(l.adj, 1), money(l.cost)], [1, 3, 6, 8, 9])), [1, 3, 6, 8, 9]));
  if (state.tab === "gia") body.replaceChildren(el("p", { class: "hint", text: "Cùng nồi này, bán ở các mức giá khác nhau. Giảm giá hút thêm khách nhưng chỉ bán được tối đa số phần đã nấu; giá quá cao so với giá khách sẵn sàng trả thì không ai mua." }),
    table(["Giá / giá thị trường", "Giá bán", "Điểm giá", "Độ hút khách", "Khách gọi", "Bán được", "Doanh thu", "Lợi nhuận"],
      b.sweep.map((x) => el("tr", { style: x.price === b.best.price ? "background:#e7f4ea" : "" }, [fmt(x.rho, 1), money(x.price), fmt(x.priceScore, 2), pct(x.attract), fmt(x.orders), fmt(x.sold), money(x.revenue), money(x.profit)].map((c) => el("td", { class: "n", text: c })))), [0, 1, 2, 3, 4, 5, 6, 7]));
}

// ---------------------------------------------------------------- export & history
$("#btn-export").addEventListener("click", () => {
  const r = state.result; if (!r) return;
  const wb = XLSX.utils.book_new();
  const add = (name, rows) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  add("Tổng hợp", [["Món", r.dish.name], ...summaryRows(r)]);
  add("Hồ sơ vị", [["Vị", "Mức mục tiêu", "Cường độ thực", "Cường độ chuẩn", "Tỉ lệ", "Sau tương tác", "Cận dưới", "Cận trên", "Điểm", "Trạng thái"],
    ...r.flavour.map((f) => [f.tag, f.v, Math.round(f.actual), Math.round(f.std), +f.r.toFixed(3), +f.rp.toFixed(3), f.lo, f.hi, Math.round(f.score), f.status])]);
  add("Vai trò", [["Vai trò", "Loại", "Nhóm chức năng", "Quan trọng", "Tổng lượng", "Chuẩn/phần", "Tỉ lệ", "Hạng", "Điểm", "Tồn"],
    ...r.roles.map((ro) => [ro.role, ro.type, ro.func, ro.imp, ro.L, ro.std, +ro.ratio.toFixed(3), ro.grade, +ro.score.toFixed(1), +ro.left.toFixed(1)])]);
  add("Quy trình", [["Bước", "Tên", "Kiểu", "Nhiệt dùng", "Phút dùng", "Liều nhiệt", "Phần trừ", "Nhận xét"],
    ...r.proc.map((p) => [p.k, p.name, p.type, p.tempUsed, p.timeUsed, +p.dose.toFixed(3), +p.pen.toFixed(3), p.comment])]);
  add("Nguyên liệu", [["Nguyên liệu", "Lượng", "Đơn vị", "Vai trò", "Bước", "Liều mỗi phần", "Độ tươi", "Cộng/trừ", "Chi phí"],
    ...r.lines.map((l) => [l.ing, l.qty, l.unit, l.role, l.step, +l.dose.toFixed(3), l.fresh, +l.adj.toFixed(2), Math.round(l.cost)])]);
  add("Thử giá", [["Giá / thị trường", "Giá", "Độ hút khách", "Bán được", "Doanh thu", "Lợi nhuận"], ...r.business.sweep.map((x) => [x.rho, x.price, +x.attract.toFixed(3), x.sold, x.revenue, Math.round(x.profit)])]);
  XLSX.writeFile(wb, `ket-qua-${r.dish.id}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.xlsx`);
});
$("#btn-save").addEventListener("click", () => {
  const r = state.result; if (!r) return;
  const h = store.get("qad-history", []);
  const note = prompt("Ghi chú cho lần nấu này (tùy chọn):", "") ?? "";
  h.unshift({ t: new Date().toLocaleString("vi-VN"), dish: r.dish.name, note, P: r.Pserv, N: +r.Npot.toFixed(1), total: r.scores.total, grade: r.scores.grade,
    cost: r.business.costPortion, price: r.business.price, attract: r.business.attract, profit: r.business.profit });
  store.set("qad-history", h.slice(0, 50)); renderHistory();
});
$("#btn-clear-history").addEventListener("click", () => { if (confirm("Xóa toàn bộ lịch sử nấu?")) { store.set("qad-history", []); renderHistory(); } });
function renderHistory() {
  const h = store.get("qad-history", []);
  $("#sec-history").hidden = !h.length;
  $("#history").replaceChildren(table(["Lúc", "Món", "Ghi chú", "Phần", "Điểm", "Hạng", "Chi phí/phần", "Giá bán", "Độ hút khách", "Lợi nhuận"],
    h.map((x) => el("tr", {}, [x.t, x.dish, x.note, fmt(x.P), fmt(x.total, 1), x.grade, money(x.cost), money(x.price), pct(x.attract), money(x.profit)].map((c, i) => el("td", { class: i >= 3 && i !== 5 ? "n" : "", text: c }))))));
}

renderHistory();
loadDefault();
