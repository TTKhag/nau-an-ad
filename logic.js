// Pure simulation engine. Mirrors the formulas of sheet "Tính độ ngon" (mô hình v5). No DOM access.
import { TAGS } from "./parse.js";

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sum = (a) => a.reduce((s, x) => s + x, 0);
const prod = (a) => a.reduce((s, x) => s * x, 1);

// ---------------------------------------------------------------- freshness
export function freshness(data, ing, { mode = "Tủ lạnh", days = 0, hoursOut = 0 } = {}) {
  const d = data.dm[ing];
  if (!d) return { value: 100, status: "Tươi", a: 0, left: null };
  const g = data.groups[d.group] || { beta: 1, freezeCap: 100 };
  const lRoom = Math.max(0.5, d.lRoom), lFridge = Math.max(0.5, d.lFridge);
  const lFreeze = d.lFreeze > 0 ? d.lFreeze : lFridge * 2;
  const out = Math.min(hoursOut / 24, days);
  const lMode = mode === "Thường" ? lRoom : mode === "Tủ lạnh" ? lFridge : lFreeze;
  const a = out / lRoom + (days - out) / lMode;
  let v = 100 * Math.pow(data.P.decay, Math.pow(a, g.beta));
  if (mode === "Đông lạnh") v = Math.min(v, g.freezeCap);
  v = Math.round(v * 10) / 10;
  return { value: v, status: freshStatus(data.P, v), a, left: v < data.P.thrK ? 0 : Math.max(0, (1 - a) * lMode) };
}
export function freshStatus(P, v) {
  return v >= P.thrT ? "Tươi" : v >= P.thrG ? "Giảm tươi" : v >= P.thrK ? "Kém tươi" : "Hết hạn";
}
export function lotFreshness(data, lot, today = data.today) {
  return freshness(data, lot.ing, { mode: lot.mode, days: Math.max(0, today - lot.dayIn), hoursOut: lot.hoursOut });
}

// ---------------------------------------------------------------- helpers for the UI
export function dishRoles(data, dishId) { return data.roles[dishId] || []; }
export function roleOptions(data, dishId, role) {
  return Object.values(data.compat).filter((c) => c.dish === dishId && c.role === role).sort((a, b) => b.score - a.score);
}
export function compatOf(data, dishId, ing) { return data.compat[`${dishId}|${ing}`] || null; }

/** Recipe scaled to `portions`, merged per ingredient (same shape as the calculator's line list). */
export function defaultLines(data, dishId, portions) {
  const d = data.dishes.find((x) => x.id === dishId);
  const scale = portions / (d?.batch || 10);
  const out = [];
  for (const l of data.recipe.filter((x) => x.dish === dishId)) {
    const prev = out.find((o) => o.ing === l.ing);
    const q = l.qty * scale;
    if (prev) prev.qty += q; else out.push({ ing: l.ing, qty: q, step: null, fresh: null, role: l.role, kind: l.kind, unit: l.unit });
  }
  out.forEach((o) => (o.qty = Math.round(o.qty * 10) / 10));
  return out;
}

// ---------------------------------------------------------------- simulation
/**
 * input = { dishId, lines:[{ing, qty, step|null, fresh:number|null}], proc:{k:{temp,time}}, target, price, traffic }
 */
export function simulate(data, input) {
  const P = data.P;
  const dish = data.dishes.find((d) => d.id === input.dishId);
  if (!dish) throw new Error("Không tìm thấy món.");
  const roles = dishRoles(data, dish.id).map((r) => ({ ...r }));
  const roleBy = Object.fromEntries(roles.map((r) => [r.role, r]));
  const stepsDef = data.steps[dish.id] || [];
  const recipe = data.recipe.filter((l) => l.dish === dish.id);

  // ---- process
  const proc = stepsDef.map((s) => {
    const inp = (input.proc || {})[s.k] || {};
    const E = s.temp, F = s.tolT, G = s.time, H = s.tolM;
    const K = E === null ? null : (inp.temp === null || inp.temp === undefined || inp.temp === "" ? E : Number(inp.temp));
    const Lm = inp.time === null || inp.time === undefined || inp.time === "" ? G : Number(inp.time);
    const M = G === 0 ? 1 : (Lm / G) * (E === null || K === null ? 1 : Math.pow(2, (K - E) / 10));
    const N = H === 0 ? 0 : Math.max(0, ((1 - M) * G) / H);
    const O = Math.max(0, H === 0 ? 0 : ((M - 1) * G) / H, E === null || F === 0 ? 0 : (K - E) / F);
    const pen = (sev, z) => { const t = P.sev[sev]; return t ? Math.min(t.cap, t.rate * Math.max(0, z - 1)) : 0; };
    const R = Math.min(0.9, pen(s.sevU, N) + pen(s.sevO, O));
    const S = (s.sevU === "Không phục vụ" && N > P.zf) || (s.sevO === "Không phục vụ" && O > P.zf) ? 1 : 0;
    const U = 1 - s.evap * G;
    const V = E === null || K === null ? 1 : Math.max(0.01, 1 - (s.evap * Lm * Math.max(0, K - P.Tevap)) / Math.max(1, E - P.Tevap));
    const Y = s.type === "Chiết xuất" ? (Lm * Math.max(0, K - P.Text)) / Math.max(1, E - P.Text) : 0;
    const Z = s.type === "Chiết xuất" ? G : 0;
    const AA = s.type === "Tạo màu - hương" ? Math.max(0, O - 1) : 0;
    const AB = s.type === "Tạo màu - hương" ? Math.max(0, N - 1) : 0;
    const comment = S ? "Hỏng: " + (N > O ? s.under : s.over) : R > 0.0001 ? (N > O ? "Thiếu: " + s.under : "Quá: " + s.over) : "Đạt";
    return { ...s, tempUsed: K, timeUsed: Lm, dose: M, zU: N, zO: O, pen: R, fatal: S, wStd: U, wAct: V, ext: Y, extStd: Z, burn: AA, aromaLack: AB, comment };
  });
  let cA = 1, cS = 1;
  proc.forEach((p) => { cA *= p.wAct; cS *= p.wStd; p.cumAct = cA; p.cumStd = cS; });
  const lastStep = proc.length ? Math.max(...proc.map((p) => p.k)) : 1;
  const Kproc = prod(proc.map((p) => 1 - p.pen));
  const wRatio = prod(proc.map((p) => p.wAct)) / prod(proc.map((p) => p.wStd));
  const sZ = sum(proc.map((p) => p.extStd));
  const Eext = sZ === 0 ? 1 : (1 - Math.exp(-sum(proc.map((p) => p.ext)) / (sZ / 2))) / (1 - Math.exp(-2));
  const aroma = Math.max(1 - P.aromaCap, 1 - 0.1 * sum(proc.map((p) => p.aromaLack)));
  const dry = wRatio < P.dryMin ? 1 : 0;
  const procFatal = proc.some((p) => p.fatal);
  const minutesFrom = (k, key) => sum(proc.filter((p) => p.k >= k).map((p) => p[key]));

  // ---- lines (part 1)
  const lines = (input.lines || []).filter((l) => l.ing && Number(l.qty) > 0).map((l) => {
    const dm = data.dm[l.ing];
    const c = compatOf(data, dish.id, l.ing);
    const extra = !c || c.role === "(thêm vào)";
    const role = extra ? "(thêm vào)" : c.role;
    const ro = roleBy[role];
    const qty = Number(l.qty);
    const conv = c ? c.conv : 1;
    const stdLine = recipe.find((r) => r.ing === l.ing);
    const stdStep = stdLine ? stdLine.step : null;
    const step = l.step ? Number(l.step) : stdStep ?? lastStep;
    const O = minutesFrom(step, "timeUsed");
    const Pm = stdStep === null ? O : minutesFrom(stdStep, "time");
    return {
      ing: l.ing, qty, unit: dm?.liq ? "ml" : (stdLine?.unit || "g"), known: !!dm, dm, role, extra,
      score: c ? c.score : P.DEFC, conv, qConv: extra ? 0 : qty * conv, chia: extra ? "Nồi" : ro?.chia || "Nồi", func: extra ? "Thêm vào" : ro?.func || "",
      stdStep, step, minAct: O, minStd: Pm, fresh: l.fresh === null || l.fresh === undefined || l.fresh === "" ? 100 : Number(l.fresh),
      ref: extra ? (c && c.ref !== null ? c.ref : P.DEFR) : null, lot: l.lot || "",
    };
  });

  // ---- roles (capacity, portions)
  for (const ro of roles) {
    const ls = lines.filter((l) => l.role === ro.role);
    ro.L = sum(ls.map((l) => l.qConv));
    ro.compatAvg = ro.L === 0 ? 0 : sum(ls.map((l) => l.qConv * l.score)) / ro.L;
    ro.cap = ro.type === "Cốt lõi" && !ro.carrier ? (ro.min > 0 ? Math.floor(ro.L / ro.min) : 0) : null;
    ro.included = ro.type !== "Tùy chọn" || ro.L > 0;
    const f = data.funcs[ro.func] || { u: 1, o: 1 };
    ro.sU = f.u; ro.sO = f.o;
  }
  const carriers = roles.filter((r) => r.carrier);
  const cH = sum(carriers.map((r) => r.std));
  const Npot = cH === 0 ? 0 : (sum(carriers.map((r) => r.L)) / cH) * (dish.liqCarrier ? wRatio : 1);
  const caps = roles.filter((r) => r.cap !== null).map((r) => r.cap);
  const target = input.target ? Number(input.target) : 9999;
  const Pserv = Math.max(0, Math.min(target, P.POT, Math.floor(Npot + 1e-6), caps.length ? Math.min(...caps) : 9999));
  let bottleneck = "";
  if (Pserv > 0) {
    if (caps.length && Math.min(...caps) === Pserv) bottleneck = roles.find((r) => r.cap === Pserv).role;
    else if (Pserv === Math.floor(Npot + 1e-6)) bottleneck = `Số phần của nồi (${carriers[0]?.role || ""})`;
    else bottleneck = "Đủ số phần muốn bán";
  }
  for (const ro of roles) {
    let p = 0;
    if (ro.included) {
      if (ro.carrier) p = 1;
      else if (ro.std === 0) p = 0;
      else if (ro.chia === "Nồi" || ro.func !== "Cốt lõi") p = Npot === 0 ? 0 : ro.L / (Npot * ro.std);
      else p = Pserv === 0 ? 0 : ro.L / (Pserv * ro.std);
    }
    ro.ratioRaw = p;
    ro.ratio = ro.chia === "Phần" && ro.func === "Cốt lõi" ? Math.min(1, p) : p;
    ro.dev = !ro.included ? 0 : ro.ratio < 1 ? (1 - ro.ratio) * ro.sens * ro.sU : (ro.ratio - 1) * ro.sens * ro.sO;
    const band = !ro.included ? 0 : (ro.ratio < 1 ? P.bands.filter((b) => b.below < ro.dev).length : P.bands.filter((b) => b.above < ro.dev).length) + 1;
    ro.band = band; ro.grade = band ? P.bands[band - 1].lab : ""; ro.pts = band ? P.bands[band - 1].pts : 0;
    ro.H = P.FLOOR + ((1 - P.FLOOR) * clamp(ro.compatAvg, 0, 10)) / 10;
    ro.score = ro.pts * ro.H; ro.weight = ro.included ? ro.imp : 0;
    ro.capY = ro.chia === "Phần" && ro.func === "Cốt lõi" && p > 1 ? 1 / p : 1;
  }
  const liqStdPP = sum(recipe.map((l) => (data.dm[l.ing] ? l.pp * data.dm[l.ing].liq : 0)));
  const liqAct = sum(lines.map((l) => (l.dm ? l.qty * l.dm.liq : 0)));
  const CF = Npot === 0 || liqAct === 0 ? 1 : (liqStdPP * prod(proc.map((p) => p.wStd))) / ((liqAct / Npot) * prod(proc.map((p) => p.wAct)));

  // ---- flavour thresholds (needed for burn)
  const hs = TAGS.map((t) => data.hsv[`${dish.id}|${t}`] || { v: 0, Ts: 0, f: 1, lo: 0, hi: 1.5, w: 1 });
  const burnAdd = P.burn * sum(proc.map((p) => p.burn)) * (sum(hs.map((h) => h.f)) / 9);

  // ---- lines (part 2): dose, tastes, cost
  for (const l of lines) {
    const ro = roleBy[l.role];
    const g = (l.dm && data.groups[l.dm.group]) || { a: 0, h: 0, g: 0, k: 0, tau: 240 };
    l.dose = l.chia === "Phần" && l.func === "Cốt lõi" ? (Pserv === 0 ? 0 : (l.qty / Pserv) * (ro ? ro.capY : 1)) : Npot === 0 ? 0 : l.qty / Npot;
    const R = l.fresh;
    l.freshStatus = freshStatus(P, R);
    const U = !l.dm ? 1 : (1 - g.a * (1 - R / 100)) * (l.func === "Nền vị" ? Eext : 1);
    const V = !l.dm ? 1 : clamp((1 - g.h * (1 - R / 100)) * Math.exp(-(l.minAct - l.minStd) / (g.tau || 240)), 0.2, 1.5) * aroma;
    const W = l.chia === "Nồi" ? CF : 1;
    const Xa = dish.absorb && l.chia === "Nồi" ? (l.minStd <= 0 ? 1 : clamp((1 - Math.exp(-l.minAct / P.tauA)) / (1 - Math.exp(-l.minStd / P.tauA)), 0.3, 1.2)) : 1;
    Object.assign(l, { fU: U, fV: V, fW: W, fX: Xa });
    l.taste = TAGS.map((t, i) => {
      if (!l.dm) return 0;
      const base = l.dose * l.dm.pot * l.dm.flav[i] * W;
      if (t === "Ngọt" || t === "Umami") return base * U * Xa;
      if (t === "Mặn") return base * Xa;
      if (t === "Thơm") return base * V;
      if (t === "Nồng/Tanh") return base + g.g * (1 - R / 100) * l.dose * l.dm.pot * 5;
      return base;
    });
    if (l.extra) {
      const x = l.ref ? l.dose / l.ref : 0;
      const h = l.score > 0 ? (x <= 1 ? x : Math.max(-1, 1 - P.kappa * (x - 1))) : Math.min(1.5, x);
      l.adj = P.W * l.score * h;
    } else l.adj = 0;
    l.cost = l.qty * (l.dm ? l.dm.priceG : 0);
    l.wFresh = l.extra ? 2 : ro ? ro.imp : 2;
    l.qFresh = !l.dm ? 1 : 1 - (g.k * Math.max(0, P.thrT - R)) / P.thrT;
    l.valPortion = l.chia === "Phần" ? l.cost : 0;
    l.valServed = l.chia === "Phần" && l.qty > 0 ? (l.dose * l.cost) / l.qty : 0;
  }

  // ---- flavour profile
  const r0 = hs.map((h, i) => {
    const C = sum(lines.map((l) => l.taste[i])) + (TAGS[i] === "Đắng" ? burnAdd : 0);
    return { C, r: h.Ts + h.f === 0 ? 1 : Math.max(0.01, (C + h.f) / (h.Ts + h.f)) };
  });
  const flavour = TAGS.map((t, i) => {
    const h = hs[i];
    const rp = r0[i].r * Math.exp(sum(TAGS.map((_, u) => data.inter[u][i] * Math.log(r0[u].r))));
    const score = 100 * (rp > h.hi ? Math.max(0, 1 - Math.log(rp / h.hi) / Math.log(P.overMax))
      : h.lo > 0 && rp < h.lo ? Math.max(0, 1 - Math.log(h.lo / rp) / Math.log(P.underMax)) : 1);
    return { tag: t, v: h.v, actual: r0[i].C, std: h.Ts, f: h.f, r: r0[i].r, rp, lo: h.lo, hi: h.hi, w: h.w, score,
      status: rp > h.hi ? "Dư" : rp < h.lo ? "Thiếu" : "Vừa", fix: h.fix, strength: h.strength };
  });

  // ---- scores
  const sw = sum(roles.map((r) => r.weight));
  const scoreRoles = sw === 0 ? 0 : Math.max(0, 100 - P.LAMBDA * (100 - sum(roles.map((r) => r.weight * r.score)) / sw));
  const fw = sum(flavour.map((f) => f.w));
  const scoreTaste = Math.max(0, 100 - P.lamv * (100 - ((1 - P.worst) * sum(flavour.map((f) => f.w * f.score)) / fw + P.worst * Math.min(...flavour.map((f) => f.score)))));
  const base = P.alpha * scoreRoles + (1 - P.alpha) * scoreTaste;
  const adj = Math.max(-P.CAPN, sum(lines.filter((l) => l.adj < 0).map((l) => l.adj))) + Math.min(P.CAPP, sum(lines.filter((l) => l.adj > 0).map((l) => l.adj)));
  const QF = Math.exp(sum(lines.map((l) => Math.log(1 - ((1 - l.qFresh) * l.wFresh) / 10))));
  const reasons = [];
  if (roles.some((r) => r.imp >= P.FATAL && r.included && r.pts === 0 && (r.func === "Cốt lõi" || r.func === "Nền vị"))) reasons.push("Hỏng vai trò then chốt.");
  if (flavour.some((f) => f.v >= 4 && f.score === 0)) reasons.push("Vị đặc trưng hỏng hoàn toàn.");
  if (procFatal) reasons.push("Lỗi chế biến nghiêm trọng.");
  if (dry) reasons.push("Cạn cháy.");
  if (lines.some((l) => l.fresh < P.thrK)) reasons.push("Dùng nguyên liệu hết hạn.");
  const blocked = reasons.length > 0;
  const total = blocked ? 0 : clamp(Math.round((base + adj) * Kproc * QF * 10) / 10, 0, 100);
  let grade;
  if (Pserv === 0) grade = "Không bán được";
  else if (blocked) grade = "Không phục vụ được";
  else grade = [...P.dbands].filter((b) => b.min <= total).sort((a, b) => b.min - a.min)[0]?.lab || "";

  // ---- business
  const costTotal = sum(lines.map((l) => l.cost));
  const market = dish.market, ref = dish.ref;
  const wtp = blocked ? 0 : ref * (P.wtp0 + ((P.wtp1 - P.wtp0) * total) / 100);
  const price = input.price ? Number(input.price) : market;
  const priceScore = (pr) => (wtp === 0 ? 0 : clamp((P.RMAX - pr / wtp) / (P.RMAX - P.RMIN), 0, 1));
  const tasteScore = blocked ? 0 : total / 100;
  const attract = (ps) => Math.pow(tasteScore, P.WT / (P.WT + P.WP)) * Math.pow(ps, P.WP / (P.WT + P.WP));
  const traffic = input.traffic ? Number(input.traffic) : P.traffic;
  const LV0 = sum(lines.map((l) => l.valPortion)), SV = sum(lines.map((l) => l.valServed));
  const evalPrice = (pr) => {
    const ps = priceScore(pr), at = attract(ps), orders = Math.round(traffic * at), sold = Math.min(Pserv, orders), rev = sold * pr;
    return { price: pr, priceScore: ps, attract: at, orders, sold, revenue: rev, leftover: Math.max(0, LV0 - sold * SV), profit: rev - costTotal + Math.max(0, LV0 - sold * SV) };
  };
  const cur = evalPrice(price);
  const potCost = sum(lines.filter((l) => l.chia === "Nồi").map((l) => l.cost));
  const waste = potCost * Math.max(0, 1 - (Npot === 0 ? 0 : cur.sold / Npot));
  const sweep = Array.from({ length: 11 }, (_, k) => {
    const rho = 0.5 + 0.1 * k;
    return { rho, ...evalPrice(Math.max(P.STEP, Math.round((market * rho) / P.STEP) * P.STEP)) };
  });
  const best = sweep.reduce((a, b) => (b.profit > a.profit ? b : a), sweep[0]);
  for (const ro of roles) {
    ro.left = ro.chia === "Nồi" ? ro.L * Math.max(0, 1 - (Npot === 0 ? 0 : cur.sold / Npot))
      : ro.func === "Cốt lõi" ? Math.max(0, ro.L - cur.sold * ro.std * Math.min(1, ro.ratioRaw)) : ro.L * Math.max(0, 1 - (Npot === 0 ? 0 : cur.sold / Npot));
  }

  // ---- tasting checkpoints
  const wAt = (k, key) => (k < 1 ? 1 : proc.find((p) => p.k === k)?.[key] ?? 1);
  const checkpoints = (data.tastes[dish.id] || []).map((c) => {
    const i = TAGS.indexOf(c.tag), f = flavour[i];
    const end = c.time.startsWith("Cuối");
    const As = sum(lines.filter((l) => l.step <= c.step).map((l) => l.taste[i]));
    const Ss = sum(recipe.filter((r) => r.step <= c.step).map((r) => (data.dm[r.ing] ? r.pp * data.dm[r.ing].pot * data.dm[r.ing].flav[i] : 0)));
    const fa = prod(proc.map((p) => p.wAct)) / wAt(end ? c.step : c.step - 1, "cumAct");
    const fs = prod(proc.map((p) => p.wStd)) / wAt(end ? c.step : c.step - 1, "cumStd");
    const rNow = (As * fa + f.f) / (Ss * fs + f.f);
    const lab = (r) => (r > f.hi ? "dư" : r < f.lo ? "thiếu" : "vừa");
    let hint = "Giữ nguyên", fixable = "Không cần", addQty = 0;
    if (f.rp < f.lo) {
      addQty = f.strength ? Math.max(0, ((f.std - f.actual) * Npot) / (f.strength * CF)) : 0;
      hint = f.fix && addQty ? `Thêm khoảng ${Math.round(addQty)} g/ml ${f.fix} vào nồi` : "Thêm theo hướng dẫn";
      fixable = "Sửa được: thêm";
    } else if (f.rp > f.hi) {
      const dil = f.rp / f.hi - 1;
      hint = `Pha loãng khoảng ${Math.round(dil * 100)}% nước`;
      fixable = dil <= P.dilLim ? "Sửa được: pha loãng (vị khác nhạt theo)" : "Khó sửa: chỉ cân bằng một phần bằng vị đối lập";
    }
    return { ...c, rNow, rEnd: f.rp, lo: f.lo, hi: f.hi, verdict: `Lúc nếm: ${lab(rNow)}. Khi xong: ${lab(f.rp)}`, hint, fixable, fixIng: f.fix, addQty,
      guide: f.rp < f.lo ? c.fixUp : f.rp > f.hi ? c.fixDown : "" };
  });

  return {
    dish, Npot, Pserv, bottleneck, lastStep, roles, lines, proc, flavour, checkpoints,
    summary: { Kproc, wRatio, Eext, aroma, burnAdd, dry, CF, procFatal },
    scores: { roles: scoreRoles, taste: scoreTaste, base, adj, K: Kproc, QF, total, grade, reasons, blocked },
    business: { costTotal, costPortion: Pserv ? costTotal / Pserv : null, market, ref, wtp, price, ...cur, waste, traffic, sweep, best,
      margin: cur.revenue ? cur.profit / cur.revenue : null },
  };
}

// ---------------------------------------------------------------- data checks (live)
export function dataChecks(data) {
  const out = [];
  const roleKeys = new Set(Object.entries(data.roles).flatMap(([d, l]) => l.map((r) => `${d}|${r.role}`)));
  const add = (name, list) => out.push({ name, count: list.length, items: list.slice(0, 8) });
  add("Dòng công thức có vai trò chưa khai báo", data.recipe.filter((l) => !roleKeys.has(`${l.dish}|${l.role}`)).map((l) => `${l.dish} ${l.ing}`));
  add("Nguyên liệu trong công thức không có trong Danh mục NL", data.recipe.filter((l) => !data.dm[l.ing]).map((l) => `${l.dish} ${l.ing}`));
  add("Nguyên liệu chưa có giá", Object.values(data.dm).filter((d) => !(d.priceG > 0) && d.name !== "Nước lọc").map((d) => d.name));
  add("Nhóm độ tươi không tồn tại", Object.values(data.dm).filter((d) => !data.groups[d.group]).map((d) => `${d.name} (${d.group})`));
  add("Món không có đúng một nền nồi", data.dishes.filter((d) => (data.roles[d.id] || []).filter((r) => r.carrier).length !== 1).map((d) => d.name));
  // positive-compat extras must stay inside the taste window at their reference dose
  const bad = [];
  for (const c of Object.values(data.compat)) {
    if (c.kind !== "Thêm vào" || c.score <= 0 || !c.ref || !data.dm[c.ing]) continue;
    TAGS.forEach((t, i) => {
      const h = data.hsv[`${c.dish}|${t}`]; if (!h) return;
      const add_ = c.ref * data.dm[c.ing].pot * data.dm[c.ing].flav[i];
      if (add_ > 0 && (h.Ts + add_ + h.f) / (h.Ts + h.f) > h.hi + 1e-9) bad.push(`${c.dish} ${c.ing} (${t})`);
    });
  }
  add("Nguyên liệu thêm điểm dương nhưng ở liều tham chiếu làm vị vượt khoảng", bad);
  return out;
}
