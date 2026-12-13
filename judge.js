// Judging a dished-up bowl against the reference bowl (model v6). Pure functions.
const fmt = (x, d = 0) => Number(x).toLocaleString("vi-VN", { maximumFractionDigits: d });
import { TAGS } from "./parse.js?v=8.1";
import { runScript, dishUp, itemMass, PHYS } from "./sim.js?v=8.1";

const I_THOM = TAGS.indexOf("Thơm");
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sum = (a) => a.reduce((s, x) => s + x, 0);
export const FUNC_W = { "Cốt lõi": 1, "Nền vị": 0.6, "Gia vị nêm": 0.3, "Hương thơm": 0.3, "Hoàn thiện từng phần": 0.3, "Bổ trợ": 0.3 };
export const DIM_W = { comp: 0.30, taste: 0.35, texture: 0.25, aroma: 0.10 };
// judging constants (overridden from the workbook sheet "Tham số mô phỏng")
export const SIM = { capBland: 45, kDoneCore: 1.5, kRice: 2, capBase: 35, coreMissR: 0.15, capCore: 40, burnCap0: 70, burnCapStep: 15, unsafeDone: 0.85, capTex0: 30, capTexK: 0.7 };
const DIM_VN = { comp: "Thành phần mỗi bát", taste: "Vị", texture: "Kết cấu và độ chín", aroma: "Hương thơm" };

export function roleMapper(data, dishId) {
  return (ing) => { const c = data.compat[`${dishId}|${ing}`]; return c && c.role !== "(thêm vào)" ? c.role : "+" + ing; };
}

/** Run the reference script once and describe the reference bowl. */
export function buildRef(data, cfg, dishId, factor = 1) {
  const script = scaleScript(cfg.scripts[dishId], factor);
  const roleOf = roleMapper(data, dishId);
  const k = runScript(data, cfg, script, { roleOf });
  const bowl = dishUp(k, k.served, null);
  const roles = data.roles[dishId] || [];
  const core = new Set(roles.filter((r) => r.func === "Cốt lõi").map((r) => r.role));
  const comps = {};
  for (const [role, c] of Object.entries(bowl.comps)) {
    comps[role] = { mass: c.mass, ...partAgg(c.parts), brown: Math.max(...c.parts.map((p) => p.brown)), cls: c.parts[0].cls, model: c.parts[0].model };
  }
  return { dishId, script, kitchen: k, bowl, baseMass: bowl.basePer, comps, core, taste: bowl.taste, rice: bowl.rice, cloud: bowl.cloud,
    scorch: bowl.scorch, caramel: bowl.caramel, bought: k.bought, bowls: bowl.bowls, served: k.served };
}

export function scaleScript(script, f, spec = {}) {
  if (f === 1) return script.map((a) => a.slice());
  return script.map((a) => {
    const b = a.slice();
    if (b[0] === "take" && spec[b[2]]?.countUse) b[3] = Math.max(0.5, Math.round(b[3] * f * 2) / 2); // counted: whole or half units
    else if (["take", "season"].includes(b[0])) b[3] = +(b[3] * f).toFixed(2);
    if (b[0] === "water") b[2] = +(b[2] * f).toFixed(1);
    if (b[0] === "marinate") b[2] = b[2].map(([i, q]) => [i, +(q * f).toFixed(2)]);
    if (b[0] === "serve") { b[3] = (b[3] || []).map(([i, q]) => [i, +(q * f).toFixed(2)]); b[4] = Math.max(1, Math.round(b[4] * f)); }
    return b;
  });
}

// ---- scoring curves
function amountScore(r, core) {
  if (r >= 0.9) return core || r <= 1.15 ? 100 : Math.max(70, 100 - 40 * (r - 1.15));
  return 100 * Math.pow(clamp((r - 0.1) / 0.8, 0, 1), 1.3);
}
function baseAmountScore(r) { if (r < 0.9) return 100 * Math.pow(clamp((r - 0.1) / 0.8, 0, 1), 1.3); return r <= 1.25 ? 100 : Math.max(60, 100 - 30 * (r - 1.25)); }
export const TASTE_SENS = { "Mặn": 1.6, "Chua": 1.3, "Ngọt": 1.2 };
function windowScore(rp, lo, hi, P, sens = 1) {
  if (rp > hi) return 100 * Math.max(0, 1 - sens * Math.log(rp / hi) / Math.log(P.overMax));
  if (lo > 0 && rp < lo) return 100 * Math.max(0, 1 - Math.log(lo / rp) / Math.log(P.underMax));
  return 100;
}
function doneScore(d, dRef, cls) {
  if (!cls || cls.tolO >= 9 && cls.tolU >= 9) return null;
  if (dRef < 0.2) return d <= 0.5 ? 100 : Math.max(0, 100 - (d - 0.5) * 80); // raw garnish
  const x = Math.log(Math.max(d, 0.01) / dRef);
  if (x < 0) return 100 * Math.max(0, 1 - Math.max(0, -x - cls.tolU) / Math.log(1.6));
  // overcooking: quality falls fast at first then plateaus (moist heat); the plateau depth depends on the ingredient
  return 100 - (cls.overLoss ?? 70) * (1 - Math.exp(-Math.max(0, x - cls.tolO) / 0.4));
}
/** Mass-weighted state of the parts of one role (the least-cooked core counts for meat). */
export function partAgg(parts) {
  const m = Math.max(1e-9, sum(parts.map((p) => p.mass))), w = (f) => sum(parts.map((p) => (p[f] ?? 0) * p.mass)) / m;
  return { done: w("done"), dose: w("dose"), loss: w("loss"), conv: w("conv"), colLevel: w("colLevel"), coreMax: Math.min(...parts.map((p) => p.coreMax ?? 100)),
    white: w("white"), yolk: w("yolk"), yolkCore: w("yolkCore") };
}
/** Meat texture: under-done core, dried out (water squeezed out), tough (connective tissue not yet gelatinised). */
function meatScore(a, r, cls) {
  const sUnder = 100 * clamp(1 - Math.max(0, r.coreMax - a.coreMax - cls.tolU) / 12, 0, 1);
  const sDry = 100 - (cls.overLoss ?? 60) * (1 - Math.exp(-Math.max(0, a.loss - r.loss - cls.tolO) / 0.06));
  const lvl = Math.max(a.colLevel, r.colLevel);
  const sTough = 100 * clamp(1 - (lvl * Math.max(0, r.conv - a.conv - 0.10)) / 0.2, 0, 1);
  const sMush = 100 * clamp(1 - (lvl * Math.max(0, a.conv - r.conv - 0.25)) / 0.6, 0, 1);
  const s = (sUnder * sDry * sTough * sMush) / 1e6;
  const why = [];
  if (sUnder < 99) why.push(`lõi ${fmt(a.coreMax)} °C (chuẩn ${fmt(r.coreMax)} °C)`);
  if (sDry < 99) why.push(`mất nước ${fmt(a.loss * 100)}% (chuẩn ${fmt(r.loss * 100)}%), khô`);
  if (sTough < 99) why.push(`gân, mô liên kết mới mềm ${fmt(a.conv * 100)}% (chuẩn ${fmt(r.conv * 100)}%), dai`);
  if (sMush < 99) why.push(`nhừ quá (${fmt(a.conv * 100)}% so chuẩn ${fmt(r.conv * 100)}%)`);
  return { s, why: why.join(", ") };
}
/** Egg in shell: white and yolk set compared with the reference. */
function eggScore(a, r) {
  const dy = Math.abs((a.yolkCore ?? 0) - (r.yolkCore ?? 0)), dw = Math.max(0, (r.white ?? 0) - (a.white ?? 0));
  const s = 100 * clamp(1 - Math.max(0, dy - 4) / 20, 0, 1) * clamp(1 - dw / 0.5, 0, 1);
  return { s, why: s < 99 ? `lòng đỏ ${fmt(a.yolkCore)} °C (chuẩn ${fmt(r.yolkCore)} °C)${dw > 0.05 ? ", lòng trắng chưa đông hết" : ""}` : "" };
}
const logBand = (r, tol, span) => 100 * Math.max(0, 1 - Math.max(0, Math.abs(Math.log(Math.max(r, 1e-6))) - Math.log(tol)) / Math.log(span));

/** Judge a kitchen that has been served. Returns scores, gates, notes and business figures. */
export function judge(data, cfg, dishId, k, served, ref, opts = {}) {
  const P = data.P, dish = data.dishes.find((d) => d.id === dishId);
  k.roleOf = roleMapper(data, dishId);
  const bowl = dishUp(k, served, ref);
  const roles = Object.fromEntries((data.roles[dishId] || []).map((r) => [r.role, r]));
  const notes = []; const fmt = (x, d = 0) => Number(x).toLocaleString("vi-VN", { maximumFractionDigits: d });
  // ---------- composition
  const comp = [];
  const rb = bowl.basePer / ref.baseMass;
  comp.push({ name: "Phần nền mỗi bát", k: 1, w: 10, r: rb, s: baseAmountScore(rb), text: `Nền mỗi bát ${fmt(bowl.basePer)} g (chuẩn ${fmt(ref.baseMass)} g)` });
  for (const [role, rc] of Object.entries(ref.comps)) {
    const ro = roles[role]; if (!ro) continue;
    const have = bowl.comps[role]?.mass || 0;
    if (ro.type === "Tùy chọn" && have === 0) continue;
    const w = ro.imp * (FUNC_W[ro.func] ?? 0.3);
    const r = have / rc.mass;
    comp.push({ name: role, k: ref.core.has(role) ? 1 : w / 10, w, r, core: ref.core.has(role), s: amountScore(r, ref.core.has(role)), text: `${role} mỗi bát ${fmt(have)} g (chuẩn ${fmt(rc.mass)} g)` });
  }
  // ---------- taste & aroma
  // perceived intensity = concentration (per gram of food in the bowl), not the total amount
  const cB = 1 / Math.max(1, bowl.totalPer), cR = 1 / Math.max(1, ref.bowl.totalPer);
  const tt = TAGS.map((t, i) => {
    const v = dish.target[i]; const win = P.win[v] || { lo: 0, hi: 1.5, w: 1 };
    const f = P.minThr[t] ?? 100;
    const r = Math.max(0.01, (bowl.taste[i] * cB * ref.bowl.totalPer + f) / (ref.taste[i] + f));
    return { tag: t, v, f, r, lo: win.lo, hi: win.hi, w: win.w, k: 0.7 + 0.15 * v, B: bowl.taste[i], R: ref.taste[i] };
  });
  const L16 = Math.log(1.6);
  tt.forEach((x, i) => { x.rp = x.r * Math.exp(sum(tt.map((u, j) => data.inter[j][i] * clamp(Math.log(u.r), -L16, L16)))); x.s = windowScore(x.rp, x.lo, x.hi, P, TASTE_SENS[x.tag] || 1); x.status = x.rp > x.hi ? "Dư" : x.rp < x.lo ? "Thiếu" : "Vừa"; });
  const tastes = tt.filter((x) => x.tag !== "Thơm");
  const aroma = tt.find((x) => x.tag === "Thơm");
  // aroma has two notes that cannot replace each other: cooked aroma (broth, frying, roasting) and fresh top notes (herbs, pepper)
  const fA = P.minThr["Thơm"] ?? 200;
  const aNote = (B, Rv) => { const r = Math.max(0.01, (B * cB * ref.bowl.totalPer + fA) / (Rv + fA)); return { r, s: windowScore(r, aroma.lo, aroma.hi, P) }; };
  const aBase = aNote(bowl.aromaBase, ref.bowl.aromaBase), aTop = aNote(bowl.aromaTop, ref.bowl.aromaTop);
  const hasTop = ref.bowl.aromaTop > fA;
  aroma.s = hasTop ? 0.6 * aBase.s + 0.4 * aTop.s : aBase.s;
  aroma.parts = { base: aBase, top: aTop, hasTop };
  // ---------- texture
  const tex = [];
  if (bowl.rice && ref.rice) {
    const sThick = logBand(bowl.rice.thick / ref.rice.thick, 1.15, 1.8);
    const sBd = 100 * Math.max(0, 1 - Math.max(0, Math.abs(bowl.rice.bd - ref.rice.bd) - 0.05) / 0.3);
    const sGel = 100 * clamp(1 - Math.max(0, ref.rice.gel - bowl.rice.gel - 0.03) * 4, 0, 1);
    const sWat = logBand(bowl.rice.water / ref.rice.water, 1.06, 1.5);
    const isPorridge = ref.rice.thick < 0.3;
    let s = isPorridge ? 0.4 * sThick + 0.4 * sBd + 0.2 * sGel : 0.6 * sWat + 0.4 * sGel;
    s = Math.max(0, s - Math.max(0, bowl.scorch - ref.scorch - 0.5) * 12);
    const what = isPorridge ? `Cháo: độ đặc ${fmt(bowl.rice.thick / ref.rice.thick * 100)}% so chuẩn, độ nhừ ${fmt(bowl.rice.bd * 100)}% (chuẩn ${fmt(ref.rice.bd * 100)}%)`
      : `Cơm: nước/gạo ${fmt(bowl.rice.water, 2)} (chuẩn ${fmt(ref.rice.water, 2)})`;
    tex.push({ name: isPorridge ? "Nền cháo" : "Cơm", k: SIM.kRice, w: 10, s, rice: true, text: what + (bowl.rice.gel < 0.9 ? ", gạo còn sống" : "") + (bowl.scorch > 1 ? ", khê đáy" : ""), base: true });
  } else if (bowl.baseIsVessel && ref.bowl.baseIsVessel && (ref.cloud > 0 || bowl.cloud > 0.05)) {
    const s = 100 * clamp(1 - Math.max(0, bowl.cloud - ref.cloud - 0.1) / 1.5, 0, 1);
    tex.push({ name: "Độ trong nước dùng", k: 1, w: 6, s, text: `Độ đục ${fmt(bowl.cloud, 2)} (chuẩn ${fmt(ref.cloud, 2)})`, base: true });
  }
  if (bowl.caramel > Math.max(4, ref.caramel * 2)) tex.push({ name: "Nước màu", k: 1, w: 6, s: Math.max(0, 100 - (bowl.caramel - ref.caramel) * 15), text: "Nước màu thắng quá già, đắng" });
  for (const [role, rc] of Object.entries(ref.comps)) {
    const ro = roles[role]; const c = bowl.comps[role]; if (!ro || !c || !c.mass) continue;
    const cls = cfg.classes[rc.cls];
    const a = partAgg(c.parts), br = Math.max(...c.parts.map((p) => p.brown));
    let s, why;
    if (rc.model === "thit") ({ s, why } = meatScore(a, rc, cls));
    else if (rc.model === "trung" && rc.yolkCore) ({ s, why } = eggScore(a, rc));
    else {
      s = doneScore(a.dose, rc.dose, cls); if (s === null) continue;
      const ratio = rc.dose > 0.2 ? a.dose / rc.dose : null;
      why = s < 99 ? `độ chín ${ratio === null ? fmt(a.dose, 2) : fmt(ratio * 100) + "% so chuẩn"}` : "";
    }
    s = Math.max(0, s - Math.max(0, br - rc.brown - 1.5) * 25);
    const wt = ro.imp * (FUNC_W[ro.func] ?? 0.3);
    tex.push({ name: role, k: ref.core.has(role) ? SIM.kDoneCore : wt / 10, w: wt, s,
      text: `${role}: ${why || "đúng độ chín"}${br > rc.brown + 1.5 ? ", cháy cạnh" : ""}` });
  }
  // ---------- gates
  const reasons = [];
  for (const c of Object.values(bowl.comps)) for (const p of c.parts) {
    if (p.unsafe && !p.safe) reasons.push(p.model === "trung" ? `${p.ing} chưa chín: lòng trắng, lòng đỏ chưa đông (USDA: nấu tới khi đông cứng).`
      : `${p.ing} chưa đạt nhiệt độ an toàn: lõi cao nhất ${fmt(p.coreMax)} °C, cần ${fmt(p.Tsafe)} °C${p.holdSafe ? ` giữ ${p.holdSafe} phút` : ""} (USDA FSIS).`);
    if (p.brown > PHYS.charBrown) reasons.push(`${p.ing} bị cháy khét.`);
    // spoiled food can still be cooked (score drops through QF below; the night shop adds the risk to the eater); only rotten food (F < 10) is inedible
    if ((p.fresh ?? 100) < P.thrK / 4) reasons.push(`${p.ing} đã hư thối.`);
  }
  if (bowl.scorch > 6) reasons.push("Cháy khét đáy nồi.");
  if (bowl.caramel > 7) reasons.push("Nước màu khét.");
  // signature taste far too strong (sour porridge, salty broth): inedible. Far too weak: bland, wrong dish, but still edible (capped).
  const sigOver = tastes.filter((x) => x.v >= 4 && x.s === 0 && x.status === "Dư"), sigUnder = tastes.filter((x) => x.v >= 4 && x.s === 0 && x.status === "Thiếu");
  if (sigOver.length) reasons.push(`Vị đặc trưng quá gắt (${sigOver.map((x) => x.tag.toLowerCase()).join(", ")}), không ăn được.`);
  const uniq = [...new Set(reasons)];
  // ---------- aggregate
  // penalty sum: every deviation removes k x (100 - s) points from its dimension (a ruined key part ruins the dimension)
  const agg = (list) => Math.max(0, 100 - sum(list.map((x) => x.k * (100 - x.s))));
  const S = { comp: agg(comp), taste: agg(tastes), texture: agg(tex), aroma: aroma.s };
  // extras (style)
  let adj = 0; const extras = [];
  for (const [ing, q] of Object.entries(k.bought)) {
    if (ref.bought[ing] !== undefined) continue;
    const c = data.compat[`${dishId}|${ing}`];
    if (c && c.role !== "(thêm vào)") continue;
    const score = c ? c.score : P.DEFC, rdose = c && c.ref ? c.ref : P.DEFR;
    const x = q / bowl.bowls / rdose;
    const h = score > 0 ? (x <= 1 ? x : Math.max(-1, 1 - P.kappa * (x - 1))) : Math.min(1.5, x);
    const a = P.W * score * h; adj += a; extras.push({ ing, score, dose: q / bowl.bowls, adj: a });
  }
  adj = clamp(adj, -P.CAPN, P.CAPP);
  // freshness
  let QF = 1;
  for (const c of Object.values(bowl.comps)) for (const p of c.parts) {
    const dm = data.dm[p.ing]; const g = dm && data.groups[dm.group]; if (!g) continue;
    const q = 1 - g.k * Math.max(0, P.thrT - (p.fresh ?? 100)) / P.thrT;
    const ro = roles[k.roleOf(p.ing)]; QF *= 1 - (1 - q) * ((ro?.imp ?? 2) / 10);
  }
  const baseFail = tex.some((x) => x.rice && x.s < 15);
  const missingCore = comp.filter((x) => x.core && x.r < SIM.coreMissR).map((x) => x.name);
  let total = sum(Object.entries(DIM_W).map(([d, w]) => w * S[d])) + adj;
  total = clamp(total * QF, 0, 100);
  if (baseFail) total = Math.min(total, SIM.capBase);
  if (missingCore.length) total = Math.min(total, SIM.capCore);
  if (sigUnder.length) total = Math.min(total, SIM.capBland);
  // a badly cooked main protein (tough, dry, mushy) drags the whole dish down more than its 25 % texture weight
  const coreTex = tex.filter((t) => ref.core.has(t.name) && !t.base);
  const coreTexMin = coreTex.length ? Math.min(...coreTex.map((t) => t.s)) : 100;
  if (coreTexMin < 100) total = Math.min(total, SIM.capTex0 + SIM.capTexK * coreTexMin);
  // a scorched main ingredient tastes burnt whatever else is right: cap 70 at the burn threshold, falling 15 per brown step
  let burnCap = 100;
  for (const [role, c] of Object.entries(bowl.comps)) if (ref.core.has(role)) for (const p of c.parts)
    if (p.brown > PHYS.burnBrown) burnCap = Math.min(burnCap, SIM.burnCap0 - SIM.burnCapStep * (p.brown - PHYS.burnBrown));
  total = Math.min(total, Math.max(0, burnCap));
  if (uniq.length) total = 0;
  total = Math.round(total * 10) / 10;
  const grade = uniq.length ? "Không phục vụ được" : [...P.dbands].filter((b) => b.min <= total).sort((a, b) => b.min - a.min)[0]?.lab || "";
  // ---------- notes (largest losses first)
  const pushNotes = (dim, list) => {
    for (const x of list) if (x.s < 99.5) notes.push({ dim: DIM_VN[dim], loss: DIM_W[dim] * Math.min(100, x.k * (100 - x.s)), text: x.text, s: x.s });
  };
  pushNotes("comp", comp); pushNotes("texture", tex);
  for (const x of tastes) if (x.s < 99.5) notes.push({ dim: DIM_VN.taste, loss: DIM_W.taste * Math.min(100, x.k * (100 - x.s)), s: x.s,
    text: `Vị ${x.tag.toLowerCase()} ${x.status === "Dư" ? "dư" : "thiếu"}: ${fmt(x.rp, 2)} lần so chuẩn (khoảng ${fmt(x.lo, 2)}-${fmt(x.hi, 2)})` });
  if (aBase.s < 99.5) notes.push({ dim: DIM_VN.aroma, loss: DIM_W.aroma * (hasTop ? 0.6 : 1) * (100 - aBase.s), s: aBase.s, text: `Hương nấu (nước dùng, phi, nướng, rang) ${aBase.r > 1 ? "nồng quá" : "yếu"}: ${fmt(aBase.r, 2)} lần so chuẩn` });
  if (hasTop && aTop.s < 99.5) notes.push({ dim: DIM_VN.aroma, loss: DIM_W.aroma * 0.4 * (100 - aTop.s), s: aTop.s, text: `Hương tươi (rau thơm, tiêu, chanh) ${aTop.r > 1 ? "nồng quá" : "yếu"}: ${fmt(aTop.r, 2)} lần so chuẩn` });
  for (const e of extras) if (Math.abs(e.adj) > 0.05) notes.push({ dim: "Nguyên liệu ngoài công thức", loss: -e.adj, s: null, text: `${e.ing}: ${e.adj > 0 ? "+" : ""}${fmt(e.adj, 1)} điểm (điểm tương thích ${e.score})` });
  if (QF < 0.995) notes.push({ dim: "Độ tươi", loss: (1 - QF) * 100, s: null, text: `Nguyên liệu kém tươi: nhân ${fmt(QF, 3)}` });
  if (baseFail) notes.push({ dim: "Nền món", loss: 0, s: 0, text: `Nền món hỏng nặng (không ra cháo, cơm): điểm tối đa ${SIM.capBase}` });
  if (burnCap < 100) notes.push({ dim: "Kết cấu và độ chín", loss: 0, s: 0, text: `Nguyên liệu chính bị cháy sém: điểm tối đa ${fmt(Math.max(0, burnCap))}` });
  if (sigUnder.length) notes.push({ dim: "Vị", loss: 0, s: 0, text: `Vị đặc trưng nhạt hẳn (${sigUnder.map((x) => x.tag.toLowerCase()).join(", ")}): món nhạt nhẽo, sai vị, điểm tối đa ${SIM.capBland}` });
  if (missingCore.length) notes.push({ dim: "Thành phần chính", loss: 0, s: 0, text: `Thiếu thành phần chính (${missingCore.join(", ")}): không còn đúng món, điểm tối đa ${SIM.capCore}` });
  notes.sort((a, b) => b.loss - a.loss);
  // ---------- business
  const costTotal = sum(Object.entries(k.bought).map(([ing, q]) => q * (data.dm[ing]?.priceG || 0)));
  const blocked = uniq.length > 0;
  const wtp = blocked ? 0 : dish.ref * (P.wtp0 + ((P.wtp1 - P.wtp0) * total) / 100);
  const price = opts.price || dish.market;
  const ps = (pr) => (wtp === 0 ? 0 : clamp((P.RMAX - pr / wtp) / (P.RMAX - P.RMIN), 0, 1));
  const ts = blocked ? 0 : total / 100;
  const att = (p) => Math.pow(ts, P.WT / (P.WT + P.WP)) * Math.pow(p, P.WP / (P.WT + P.WP));
  const traffic = opts.traffic ?? P.traffic;
  const evalP = (pr) => { const p = ps(pr), a = att(p), orders = Math.round(traffic * a), sold = Math.min(bowl.bowls, orders), rev = sold * pr;
    return { price: pr, priceScore: p, attract: a, orders, sold, revenue: rev, profit: rev - costTotal }; };
  const cur = evalP(price);
  const sweep = Array.from({ length: 11 }, (_, i) => ({ rho: 0.5 + 0.1 * i, ...evalP(Math.max(P.STEP, Math.round((dish.market * (0.5 + 0.1 * i)) / P.STEP) * P.STEP)) }));
  const best = sweep.reduce((a, b) => (b.profit > a.profit ? b : a));
  return { dish, bowl, S, comp, tastes: tt, tex, extras, adj, QF, total, grade, reasons: uniq, baseFail, missingCore, notes,
    business: { costTotal, costPortion: costTotal / bowl.bowls, market: dish.market, ref: dish.ref, wtp, ...cur, traffic, sweep, best, margin: cur.revenue ? cur.profit / cur.revenue : null } };
}
