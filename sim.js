// Kitchen simulator (model v7). Pure state machine, no DOM.
// Items are groups of identical pieces (n pieces of mp kg). Each group carries a temperature field across one piece
// (thermo.js). Vessels keep an energy balance: burner power in, heat to the food and losses out, boiling water evaporates.
import { TAGS } from "./parse.js?v=8.1";
import { makeGeom, makeField, conduct, fieldStats, volFracAbove, valueAt, cellVolumes, flip, lossEq, collagenRate, doseRate } from "./thermo.js?v=8.1";

const NT = TAGS.length, I_THOM = TAGS.indexOf("Thơm"), I_NGOT = TAGS.indexOf("Ngọt"), I_UMAMI = TAGS.indexOf("Umami"),
  I_NONG = TAGS.indexOf("Nồng/Tanh"), I_DANG = TAGS.indexOf("Đắng"), I_BEO = TAGS.indexOf("Béo");
const zeros = () => new Array(NT).fill(0);
const addv = (a, b, k = 1) => { for (let i = 0; i < NT; i++) a[i] += b[i] * k; return a; };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ROAST_CLASSES = new Set(["Củ gia vị", "Hương liệu khô", "Thịt gà", "Thịt heo", "Thịt bò", "Cá", "Hải sản", "Gạo", "Trứng", "Chín sẵn", "Nấm", "Đậu hũ"]);
const SUGARS = new Set(["Đường cát", "Đường phèn", "Đường nâu", "Đường thốt nốt", "Mạch nha", "Mật ong"]);
const EXTRACT_T = [0, 1, 2, 3, 4, 5, 6, 8].filter((i) => i !== I_THOM);
export const VESSEL_KINDS = ["Nồi", "Chảo", "Nồi đất", "Vỉ nướng", "Xửng hấp", "Thau"];
export const FIRE_VN = ["Tắt", "Liu riu", "Nhỏ", "Vừa", "Lớn"];
const MEAT_MODELS = new Set(["thit"]);

// physical constants, documented and overridable in the workbook sheet "Tham số mô phỏng"
export const PHYS = {
  burnerKW: [0, 1.0, 1.5, 2.0, 2.75],          // gas input per fire level (household burner, Rinnai 2.75 kW/lò at full)
  etaPot: 0.45, etaPan: 0.5, etaClay: 0.35,   // share of gas heat that reaches the vessel (measured 27-46 %)
  potC: 800, panC: 550, clayC: 1700, steamerC: 1000, basinC: 500,  // J/K of the empty vessel
  uaOpen: 4, uaLid: 2, uaPan: 3,               // W/K losses to the kitchen (25 °C)
  lidEvap: 0.25,                               // share of boiled-off steam that escapes when the lid is on
  evapK: 0.10,                                 // g/s of surface evaporation of an open pot at saturation (below the boil)
  grillT: [25, 250, 320, 380, 450],            // radiant temperature over a charcoal/gas grill
  hBoil: 1500, hSimmer: 600, hWarm: 300, hSteam: 1200, hOil: 500, hPan: 500, hStir: 200, hAir: 12, hGrill: 45, hBowl: 300,
  panArea: 0.045, air: 25, bowlMin: 5,
  tauGel: 4, riceGelWater: 1.0, riceBdWater: 5.0, tauBd: 35, tauAbs: 25, poolLoss: [0, 0.004, 0.007, 0.012, 0.02], lidPool: 0.25,
  brownT: 120, brownDiv: 50, contactF: 0.6, impTau: 3, impTanh: 0.8, impCloud: 0.5, boilCloud: 0.01, caramelT: 150, burnBrown: 4, charBrown: 7, tauLoss: 4, overLossK: 0.35, overTau: 40, subDt: 10,
};

export function newKitchen(data, cfg) {
  return { t: 0, seq: 1, items: {}, vessels: {}, bought: {}, log: [], served: null, data, cfg };
}
const clsOf = (k, ing) => k.cfg.classes[k.cfg.classOf[ing] || "Gia vị"] || k.cfg.classes["Gia vị"];
const cutOf = (k, cut) => k.cfg.cuts[cut] || k.cfg.cuts["Nguyên"];
export const specOf = (k, ing) => k.cfg.spec?.[ing] || null;
function buy(k, ing, qty) { k.bought[ing] = (k.bought[ing] || 0) + qty; }
function vec(k, ing, qty) { const d = k.data.dm[ing]; return d ? d.flav.map((f) => qty * d.pot * f) : zeros(); }
function log(k, text) { k.log.push({ t: +k.t.toFixed(1), text }); }
export function cloneKitchen(k) { const { data, cfg, roleOf, ...rest } = k; const c = structuredClone(rest); c.data = data; c.cfg = cfg; if (roleOf) c.roleOf = roleOf; return c; }
const fmtQ = (q) => (q >= 1000 ? `${+(q / 1000).toFixed(2)} k` : `${+q.toFixed(1)} `);

export function isWet(v) { return v.water >= 30 && !(v.sugar > 0 && v.water < v.sugar * 2); }

// ---------------------------------------------------------------- item state helpers
const matOf = (c) => ({ rho: c.rho, cp: c.cp, k: c.kc, wet: c.model !== "khong" });
/** Doneness shown to the cook (0..1+): meat = volume share that reached its "chín tới" core temperature, others = dose. */
export function itemDone(k, it) {
  const c = it.cls;
  if (c.name === "Gạo") return it.gel;
  if (c.model === "thit") return volFracAbove(it.geom, it.field, c.Tdone);
  if (c.model === "trung") return eggState(it).done;
  return it.dose;
}
export function itemStats(k, it) { return it.geom ? fieldStats(it.geom, it.field) : { core: 25, coreMax: 25, surf: 25, surfMax: 25, avg: 25, minMax: 25 }; }
export function itemMass(k, it) {
  const c = it.cls;
  if (c.name === "Gạo") return it.mass0 + it.bound;
  if (c.model === "thit") return it.mass0 * (1 - it.loss) + (it.mixMass || 0);
  return it.mass0 * (1 - c.loss * Math.min(1, it.dose)) + (it.mixMass || 0);
}
/** Edible mass (bone-in pieces count only their meat). */
export function itemEdible(k, it) { return itemMass(k, it) * (it.deboned || it.cls.model !== "thit" ? 1 : it.yieldE ?? 1); }
/** Egg in shell: white sets 62-80 °C (ovotransferrin, ovalbumin), yolk thickens at 65 and sets at 70 °C (McGee). */
export function eggState(it) {
  if (it.liquidEgg) return { done: it.dose, white: it.dose, yolk: it.dose, set: it.dose >= 1 };
  const g = it.geom, f = it.field;
  const yolkCore = valueAt(g, f.maxT, 0), yolkEdge = valueAt(g, f.maxT, 0.68), whiteIn = valueAt(g, f.maxT, 0.75), whiteOut = valueAt(g, f.maxT, 1);
  const white = clamp((whiteIn - 60) / 20, 0, 1), yolk = clamp((yolkCore - 62) / 8, 0, 1);
  return { done: Math.min(white, yolk), white, yolk, whiteOut, yolkCore, yolkEdge, set: white >= 0.95 && yolk >= 1 };
}
/** Safety (USDA FSIS safe minimum internal temperature; whole beef/pork/fish: 63 °C, poultry 74 °C, ground meat 71 °C, rest 3 min). */
export function itemSafe(k, it) {
  const c = it.cls;
  if (!c.unsafe) return true;
  if (c.model === "trung") return it.liquidEgg ? it.coreHold >= 0 && fieldStats(it.geom, it.field).coreMax >= 71 : eggState(it).yolk >= 1;
  const st = fieldStats(it.geom, it.field);
  const ground = it.cut === "Băm" || it.cut === "Cuốn" || it.ing === "Thịt heo xay";
  const Ts = ground ? Math.max(71, c.Tsafe) : c.Tsafe, hold = ground ? 0 : c.holdSafe;
  return st.coreMax >= Ts && it.coreHold >= hold;
}

// geometry of the pieces from the cut (or the shape of the ingredient as bought)
function shapePiece(k, it) {
  const c = it.cls, sp = specOf(k, it.ing) || {}, cut = cutOf(k, it.cut);
  const rho = c.rho || 1000, mKg = (it.mp + (it.mixMass || 0) / it.n) / 1000;
  let shape = cut.shape || "keep", L;
  if (shape === "keep") {
    shape = sp.shape || c.shape || "sph";
    if (sp.thickMm) L = (sp.thickMm / 2000) * (sp.countUse && sp.avgG ? Math.cbrt(it.mp / sp.avgG) : 1);
    else { const V = mKg / rho; L = shape === "sph" ? Math.cbrt((3 * V) / (4 * Math.PI)) * (sp.shapeF || 0.85) : shape === "cyl" ? Math.cbrt(V / (2 * Math.PI * (sp.aspect || 3))) : 0.01; }
    if (cut.sizeMm) L = Math.min(L, cut.sizeMm / 2000); // a cut across the piece caps its thickness (fish steaks)
  } else L = cut.sizeMm / 2000;
  if (it.L0 && it.cut !== "Nguyên" && L > it.L0) L = it.L0; // cutting never makes a piece thicker than it was
  return makeGeom(shape, Math.max(0.0005, L), mKg, rho);
}
function resetField(k, it, keepStats = true) {
  const old = it.field, oldG = it.geom;
  it.geom = shapePiece(k, it);
  const T0 = old ? fieldStats(oldG, old).avg : it.T0;
  const nf = makeField(it.geom, T0);
  if (old && keepStats) { const mm = Math.min(...old.maxT); nf.maxT.fill(mm); nf.moist = old.moist.slice(); }
  it.field = nf;
}
// per-cell kinetic state is kept as volume averages (loss, collagen) because pieces can be re-cut
function kinetics(k, it, dtMin) {
  const c = it.cls, f = it.field, Vc = cellVolumes(it.geom), tot = Vc.reduce((s, v) => s + v, 0);
  let avgLossEq = 0, avgCol = 0, avgDose = 0;
  for (let i = 0; i < f.T.length; i++) {
    const w = Vc[i] / tot, T = f.T[i];
    if (c.model === "thit") { avgLossEq += w * lossEq(T, c); avgCol += w * collagenRate(T, c); }
    avgDose += w * doseRate(T, it.rate || c);
  }
  if (c.model === "thit") {
    // long exposure above ~70 °C keeps squeezing water out slowly (cooking loss rises with time at constant temperature, sous-vide data)
    let ex = 0; for (let i = 0; i < f.T.length; i++) ex += (Vc[i] / tot) * Math.max(0, f.T[i] - 70) / 30;
    it.overT = (it.overT || 0) + ex * dtMin;
    const eqT = avgLossEq + c.lossMax * PHYS.overLossK * (1 - Math.exp(-it.overT / PHYS.overTau));
    if (eqT > it.loss) it.loss += (eqT - it.loss) * Math.min(1, dtMin / PHYS.tauLoss);
    it.conv += (1 - it.conv) * Math.min(1, avgCol * dtMin);
  }
  it.dose += avgDose * dtMin;
  const st = fieldStats(it.geom, f);
  if (c.unsafe) { const Ts = it.cut === "Băm" ? Math.max(71, c.Tsafe) : c.Tsafe; if (st.core >= Ts) it.coreHold += dtMin; }
  return st;
}

// ---------------------------------------------------------------- actions
export function act(k, a) {
  const [type] = a; const f = ACTIONS[type];
  if (!f) throw new Error("Hành động không hợp lệ: " + type);
  return f(k, ...a.slice(1));
}
function needItem(k, id) { const it = k.items[id]; if (!it || it.loc === "trash") throw new Error(`Không có "${id}" trên bàn bếp.`); return it; }
function needVessel(k, id) { const v = k.vessels[id]; if (!v) throw new Error(`Chưa có nồi/chảo "${id}".`); return v; }
/** Quantity typed by the cook (count for countable ingredients, g/ml otherwise) to grams. */
export function toGrams(k, ing, qty, size) {
  const sp = specOf(k, ing);
  if (sp?.countUse) {
    const unit = size || sp.avgG;
    if (size && (size < sp.minG || size > sp.maxG)) throw new Error(`${ing}: mỗi ${sp.countUnit} nặng từ ${sp.minG} đến ${sp.maxG} g.`);
    if (!(qty > 0) || Math.abs(qty - Math.round(qty * 2) / 2) > 1e-9) throw new Error(`${ing} tính theo ${sp.countUnit}: nhập số ${sp.countUnit} (bội số 0,5).`);
    return { grams: qty * unit, n: Math.max(1, Math.ceil(qty)), unit: sp.countUnit };
  }
  return { grams: qty, n: null, unit: k.data.dm[ing]?.liquid ? "ml" : "g" };
}

const ACTIONS = {
  /** take(id, ingredient, quantity in its cooking unit, freshness 0-100, size of one unit in g (countable only), start temperature) */
  take(k, id, ing, qty, fresh = 100, size = null, T0 = null) {
    const d = k.data.dm[ing]; if (!d) throw new Error(`Không có nguyên liệu "${ing}".`);
    const cls = clsOf(k, ing);
    if (cls.kind !== "item") throw new Error(`"${ing}" là gia vị/chất lỏng: hãy nêm thẳng vào nồi hoặc rắc khi dọn.`);
    const sp = specOf(k, ing) || {};
    const { grams, n: nCount, unit } = toGrams(k, ing, qty, size);
    // a piece as sold never exceeds its largest real size; heavier amounts come as several pieces
    const n = nCount || Math.max(1, Math.ceil(grams / (sp.pieceMaxG || grams)));
    id = id || `${ing} #${k.seq++}`;
    if (k.items[id] && k.items[id].loc !== "trash") id = `${id}.${k.seq++}`;
    const it = { id, ing, cls, mass0: grams, n, mp: grams / n, cut: "Nguyên", loc: "board", fresh, dose: 0, loss: 0, conv: 0, coreHold: 0,
      brown: 0, xleft: 1, aroma: grams * d.pot * d.flav[I_THOM], aroma0: grams * d.pot * d.flav[I_THOM], roast: 0, impurity: cls.imp0, abs: zeros(), surface: zeros(),
      gel: 0, bd: 0, bound: 0, soaked: 0, washed: false, ops: [], yieldE: sp.yieldE ?? 1, deboned: false, shell: cls.model === "trung",
      liquidEgg: false, T0: T0 ?? (sp.storeT ?? 25) };
    it.colLevel = sp.collagen ?? cls.colLevel ?? 0;
    if (sp.k100) it.rate = { doseK100: sp.k100, doseZ: cls.doseZ, doseTmin: cls.doseTmin };
    if (cls.model === "trung") it.yieldE = 1; // the shell is handled by the egg state itself
    it.geom = null; it.field = null; resetField(k, it, false); it.L0 = it.geom.L;
    k.items[id] = it;
    buy(k, ing, grams);
    log(k, `Lấy ${nCount ? `${qty} ${unit} (${fmtQ(grams)}g)` : `${fmtQ(grams)}${unit}`} ${ing}`);
    return id;
  },
  prep(k, id, op, minutes = 0) {
    const it = needItem(k, id), c = it.cls;
    if (it.loc !== "board") throw new Error(`Phải vớt "${it.ing}" ra thớt trước khi sơ chế.`);
    if (!(c.ops || []).includes(op)) throw new Error(`"${op}" không áp dụng cho ${it.ing} (${c.name}).`);
    const cut = k.cfg.cuts[op], rule = cut?.state || k.cfg.prepRule?.[op] || "any";
    const cooked = c.model === "trung" ? eggState(it).white >= 0.6 : c.model === "thit" ? itemDone(k, it) >= 0.85 : it.dose >= 0.8;
    if (rule === "raw" && cooked) throw new Error(`${it.ing} đã chín, không ${op.toLowerCase()} được nữa.`);
    if (rule === "cooked" && !cooked) throw new Error(`Chỉ ${op.toLowerCase()} được ${it.ing} khi đã chín.`);
    if (op === "Đánh tan" || op === "Đập ra bát") {
      if (!it.shell) throw new Error(`${it.ing} không còn vỏ để đập.`);
      it.shell = false; it.liquidEgg = true; it.mass0 *= 0.89; it.mp = it.mass0; it.n = 1; it.cut = op;   // eggshell ≈ 11 %
      resetField(k, it, false); it.ops.push(op); log(k, `${op}: ${it.ing}`); return;
    }
    if (op === "Bóc vỏ" && c.model === "trung") {
      if (!it.shell) throw new Error("Trứng đã bóc vỏ.");
      if (eggState(it).white < 0.9) throw new Error("Trứng chưa chín, lòng trắng còn lỏng: không bóc vỏ được (chỉ đập ra, đánh tan).");
      it.shell = false; it.mass0 *= 0.89; it.mp *= 0.89;
    }
    if (cut && op !== "Bóc vỏ") {
      it.cut = op;
      if (cut.sizeMm) { const pieceG = (it.cls.rho / 1000) * pieceVolumeCm3(cut); it.n = Math.max(it.n, Math.round(it.mass0 / Math.max(0.5, pieceG))); it.mp = it.mass0 / it.n; }
      if (cut.debone) { it.mass0 *= it.yieldE; it.mp *= it.yieldE; it.deboned = true; }
      if (op === "Khứa") it.L0 = (it.geom?.L || 0.02) * 0.75;
      resetField(k, it, true);
      if (op === "Khứa") { it.geom = makeGeom(it.geom.shape, it.L0, it.mp / 1000, it.cls.rho); it.field = makeField(it.geom, fieldStats(it.geom, it.field).avg); }
    }
    if (op === "Lọc xương" || (op === "Bóc vỏ" && c.name === "Hải sản")) { it.mass0 *= it.yieldE; it.mp *= it.yieldE; it.deboned = true; resetField(k, it, true); }
    if ((op === "Nhặt rửa" || op === "Gọt rửa" || (op === "Bóc vỏ" && (c.name === "Củ gia vị" || c.name === "Củ quả"))) && !it.trimmed) {
      const y = it.yieldE; it.mass0 *= y; it.mp *= y; it.aroma *= y; it.aroma0 *= y; it.trimmed = true; it.yieldE = 1; resetField(k, it, true);
    }
    if (op === "Vo") { it.washed = true; it.impurity *= 0.2; }
    if (op === "Ngâm") {
      const m = Number(minutes) || 15; it.soaked += m;
      if (c.name === "Bún phở mì" || c.name === "Đồ khô nấu nước") it.dose += 0.5 * Math.min(1, m / 30); // rehydrated, not cooked
    }
    if (op === "Đập nứt vỏ") { if (!it.shell || eggState(it).white < 0.9) throw new Error("Chỉ đập nứt vỏ trứng đã luộc chín, còn vỏ."); it.cracked = true; }
    if (op === "Rửa") it.impurity *= 0.7;
    if (op === "Làm sạch") it.impurity *= 0.4;
    it.ops.push(op); log(k, `${op}${minutes ? " " + minutes + " phút" : ""}: ${it.ing}`);
  },
  marinate(k, id, list, minutes) {
    const it = needItem(k, id); const cut = cutOf(k, it.cut);
    const frac = (1 - Math.exp(-minutes / (30 / cut.absorb))) * Math.max(0.3, it.cls.absorb);
    for (const [ing, qty] of list) {
      const v = vec(k, ing, qty); it.aroma += v[I_THOM]; it.aroma0 += v[I_THOM]; v[I_THOM] = 0;
      addv(it.abs, v, frac); addv(it.surface, v, 1 - frac); buy(k, ing, qty);
    }
    log(k, `Ướp ${it.ing} ${minutes} phút với ${list.map(([i, q]) => `${q} ${i}`).join(", ")}`);
    if (minutes > 0) settle(k, minutes, [it]); // the piece sits on the board meanwhile (does not advance the kitchen clock)
  },
  /** mix(target, [ids]): mix fillings or a custard into one piece group (filling of spring rolls, steamed egg with pork). */
  mix(k, id, ids) {
    const it = needItem(k, id); if (it.loc !== "board") throw new Error("Trộn trên thớt.");
    for (const cid of ids) {
      const c = needItem(k, cid); if (c.loc !== "board") throw new Error(`"${c.ing}" phải ở trên thớt.`);
      addv(it.abs, itemTaste(k, c)); it.aroma += c.aroma; it.mixMass = (it.mixMass || 0) + itemEdible(k, c);
      c.loc = "trash";
    }
    resetField(k, it, true); it.ops.push("Trộn"); log(k, `Trộn vào ${it.ing}: ${ids.map((x) => k.items[x].ing).join(", ")}`);
  },
  vessel(k, id, kind) {
    if (k.vessels[id]) throw new Error(`Đã có "${id}".`);
    if (!VESSEL_KINDS.includes(kind)) throw new Error("Loại dụng cụ không hợp lệ.");
    k.vessels[id] = { id, kind, fire: 0, lid: 0, stir: 0, T: PHYS.air, water: 0, oil: 0, sugar: 0, caramel: 0, sol: zeros(), fix: 0, scorch: 0, cloud: 0, items: [], boil: 0, evap: 0 };
    log(k, `Đặt ${kind} ${id}`); return id;
  },
  water(k, vid, ml, ing = "Nước lọc", T = null) {
    const v = needVessel(k, vid); mixIn(v, ml * 4.186, T ?? PHYS.air); v.water += ml; buy(k, ing, ml); log(k, `Đổ ${ml} ml nước vào ${vid}`);
  },
  add(k, vid, id) {
    const v = needVessel(k, vid), it = needItem(k, id);
    if (it.loc !== "board") throw new Error(`"${it.ing}" đang ở ${it.loc}, vớt ra trước.`);
    if (it.liquidEgg) {
      // beaten egg takes the shape of where it is poured: a layer in a pan, thin threads in boiling soup, a custard in a steamer dish
      const V = itemMass(k, it) / 1000 / it.cls.rho;
      const thick = v.kind === "Chảo" ? Math.max(0.002, V / PHYS.panArea) : v.kind === "Xửng hấp" ? Math.min(0.04, Math.max(0.01, V / 0.03)) : 0.002;
      const T0 = it.field ? fieldStats(it.geom, it.field).avg : PHYS.air;
      it.geom = makeGeom("slab", thick / 2, itemMass(k, it) / 1000, it.cls.rho); it.field = makeField(it.geom, T0);
    }
    it.loc = vid; v.items.push(id); log(k, `Cho ${it.ing} vào ${vid}`);
  },
  season(k, vid, ing, qty) {
    const v = needVessel(k, vid); const cls = clsOf(k, ing);
    if (cls.kind === "item") { const id = ACTIONS.take(k, null, ing, qty); ACTIONS.add(k, vid, id); return; }
    const vv = vec(k, ing, qty);
    if (cls.kind === "water") { mixIn(v, qty * 4.186, PHYS.air); v.water += qty; }
    else if (cls.kind === "oil") { mixIn(v, qty * 0.92 * 1.9, PHYS.air); v.oil += qty; addv(v.sol, vv); }
    else if (cls.kind === "liquid") { mixIn(v, qty * 3.8, PHYS.air); v.water += qty * 0.9; addv(v.sol, vv); }
    else { addv(v.sol, vv); if (SUGARS.has(ing)) v.sugar += qty; if (k.data.dm[ing]?.liquid) { mixIn(v, qty * 3.8, PHYS.air); v.water += qty * 0.9; } }
    buy(k, ing, qty); log(k, `Nêm ${qty} ${k.data.dm[ing]?.liquid ? "ml" : "g"} ${ing} vào ${vid}`);
  },
  fire(k, vid, level) { const v = needVessel(k, vid); v.fire = clamp(Number(level), 0, 4); log(k, `${vid}: lửa ${FIRE_VN[v.fire]}`); },
  lid(k, vid, on) { const v = needVessel(k, vid); v.lid = on ? 1 : 0; log(k, `${vid}: ${on ? "đậy" : "mở"} nắp`); },
  stir(k, vid, on) { const v = needVessel(k, vid); v.stir = on ? 1 : 0; log(k, `${vid}: ${on ? "đảo liên tục" : "thôi đảo"}`); },
  flip(k, vid) {
    const v = needVessel(k, vid);
    for (const id of v.items) { const it = k.items[id]; if (it.geom?.shape === "slab") flip(it.field); else it.flipSide = !it.flipSide; }
    log(k, `Lật mặt các miếng trong ${vid}`);
  },
  remove(k, vid, id) {
    const v = needVessel(k, vid), it = needItem(k, id);
    if (it.loc !== vid) throw new Error(`"${it.ing}" không ở trong ${vid}.`);
    // in a dry pan the seasoning coats the food: what is lifted out takes its share of the pan's seasoning with it
    if (!isWet(v) && v.kind !== "Vỉ nướng" && v.sol.some((x) => x)) {
      const mass = v.items.reduce((s2, x) => s2 + itemMass(k, k.items[x]), 0) + v.oil * 0.5;
      const f = mass > 0 ? itemMass(k, it) / mass : 0;
      for (let i = 0; i < v.sol.length; i++) { const d = v.sol[i] * f; it.abs[i] += d; v.sol[i] -= d; }
    }
    v.items = v.items.filter((x) => x !== id); it.loc = "board"; log(k, `Vớt ${it.ing} ra khỏi ${vid}`);
  },
  /** pour(from, to): tip everything in one vessel (oil, sauce, water, food) into another, e.g. chili-lemongrass oil into the soup pot. */
  pour(k, from, to) {
    const a = needVessel(k, from), b = needVessel(k, to);
    if (a === b) throw new Error("Đổ sang chính nồi đó?");
    const Ca = vesselC(a) - ({ "Nồi": PHYS.potC, "Chảo": PHYS.panC, "Nồi đất": PHYS.clayC, "Xửng hấp": PHYS.steamerC, "Thau": PHYS.basinC, "Vỉ nướng": PHYS.panC }[a.kind] || PHYS.potC);
    if (Ca > 0) mixIn(b, Ca, a.T);
    b.water += a.water; b.oil += a.oil; b.sugar += a.sugar; b.caramel = Math.max(b.caramel, a.caramel); addv(b.sol, a.sol); b.fix = (b.fix || 0) + (a.fix || 0);
    for (const id of a.items) { k.items[id].loc = to; b.items.push(id); }
    Object.assign(a, { water: 0, oil: 0, sugar: 0, caramel: 0, sol: zeros(), fix: 0, scorch: 0, cloud: 0, items: [] });
    log(k, `Đổ ${from} sang ${to}`);
  },
  empty(k, vid) {
    const v = needVessel(k, vid);
    for (const id of v.items) k.items[id].loc = "trash";
    Object.assign(v, { water: 0, oil: 0, sugar: 0, caramel: 0, sol: zeros(), fix: 0, scorch: 0, cloud: 0, items: [] }); log(k, `Đổ bỏ ${vid}`);
  },
  discard(k, id) { const it = needItem(k, id); if (it.loc !== "board") ACTIONS.remove(k, it.loc, id); it.loc = "trash"; log(k, `Bỏ ${it.ing}`); },
  cook(k, minutes) { advance(k, Number(minutes)); },
  /** cookUntil(target, condition, value, max minutes): "boil" (vessel boils), "T" (vessel ≥ value °C), "core" (item core ≥ value °C). */
  cookUntil(k, target, cond, value = 0, maxMin = 120) {
    const test = () => {
      if (cond === "boil") return needVessel(k, target).boil;
      if (cond === "T") return needVessel(k, target).T >= value;
      if (cond === "core") return itemStats(k, needItem(k, target)).core >= value;
      throw new Error("Điều kiện không hợp lệ: " + cond);
    };
    const dts = PHYS.subDt / 60; let t = 0;
    while (!test() && t < maxMin - 1e-9) { step(k, dts); k.t += dts; t += dts; }
    log(k, `Đun ${+t.toFixed(1)} phút cho tới khi ${cond === "boil" ? `${target} sôi` : cond === "T" ? `${target} đạt ${value} °C` : `lõi ${k.items[target].ing} đạt ${value} °C`}${test() ? "" : " (chưa đạt)"}`);
    return t;
  },
  serve(k, base, toppings = [], sprinkles = [], bowls = null) { for (const [ing, q] of sprinkles) buy(k, ing, q); k.served = { base, toppings, sprinkles, bowls }; log(k, "Dọn ra bát"); },
};
export const ACTION_NAMES = Object.keys(ACTIONS);
function pieceVolumeCm3(cut) { const s = cut.sizeMm / 10; return cut.shape === "slab" ? s * 4 * 4 : cut.shape === "cyl" ? Math.PI * (s / 2) ** 2 * 5 : s * s * s; }
/** Mix something at temperature T into a vessel (heat capacity C in J/K). */
function mixIn(v, C, T) { const Cv = vesselC(v); v.T = (v.T * Cv + T * C) / (Cv + C); }
function vesselC(v) {
  const base = { "Nồi": PHYS.potC, "Chảo": PHYS.panC, "Nồi đất": PHYS.clayC, "Xửng hấp": PHYS.steamerC, "Thau": PHYS.basinC, "Vỉ nướng": PHYS.panC }[v.kind] || PHYS.potC;
  return base + v.water * 4.186 + v.oil * 0.92 * 1.9 + v.sugar * 1.2 + (v.riceC || 0);
}

// ---------------------------------------------------------------- physics
function advance(k, minutes) {
  const dts = PHYS.subDt / 60; let left = minutes;
  while (left > 1e-9) { const dt = Math.min(dts, left); step(k, dt); k.t += dt; left -= dt; }
  log(k, `Đun ${minutes} phút`);
}
/** Let some items rest in the open air for a while (marinating on the board). */
function settle(k, minutes, items) {
  const dts = PHYS.subDt / 60; let left = minutes;
  while (left > 1e-9) { const dt = Math.min(dts, left); for (const it of items) heatItem(k, it, { a: { h: PHYS.hAir, T: PHYS.air }, b: { h: PHYS.hAir, T: PHYS.air } }, dt, false); left -= dt; }
}
function heatItem(k, it, bc, dtMin, dry) {
  if (!it.geom) return 0;
  const q = conduct(it.geom, it.field, matOf(it.cls), bc, dtMin * 60, dry);
  kinetics(k, it, dtMin);
  return q * it.n; // J for the whole group
}
/** Boundary conditions an item sees in a vessel this sub-step. */
function boundary(k, v, it) {
  const T = v.T, wet = isWet(v);
  const sym = (h, Tm) => ({ a: { h, T: Tm }, b: { h, T: Tm } });
  if (v.kind === "Thau") return sym(PHYS.hWarm, T);
  if (v.kind === "Xửng hấp") return sym(v.boil ? PHYS.hSteam : PHYS.hWarm * 0.3, v.boil ? 100 : Math.min(T, 100));
  if (v.kind === "Vỉ nướng") { const Tg = PHYS.grillT[v.fire]; return it.flipSide ? { a: { h: PHYS.hAir, T: 60 }, b: { h: PHYS.hGrill, T: Tg } } : { a: { h: PHYS.hGrill, T: Tg }, b: { h: PHYS.hAir, T: 60 } }; }
  if (wet) return sym(v.boil && v.fire >= 3 ? PHYS.hBoil : T >= 90 ? PHYS.hSimmer : PHYS.hWarm, T);
  // pan: deep oil submerges; little oil = contact on one face; constant stirring = both faces alternately
  const vol = it.mass0 / 1000 / (it.cls.rho || 1000) * 1e6; // ml
  if (v.oil > 3 * vol) return sym(PHYS.hOil, T);
  if (v.stir) return sym(PHYS.hStir, T);
  // a cube or lump in a little oil touches the pan with one face (about 1/6 of its surface); the rest faces the air
  if (it.geom.shape !== "slab") { const hc = PHYS.hPan / 6, ha = PHYS.hAir * 5 / 6, h = hc + ha; return sym(h, (hc * T + ha * 40) / h); }
  return { a: { h: PHYS.hPan, T }, b: { h: PHYS.hAir, T: 40 } };
}

function step(k, dt) {
  // items resting on the board cool down (carry-over cooking happens here)
  for (const it of Object.values(k.items)) if (it.loc === "board" && it.geom) heatItem(k, it, { a: { h: PHYS.hAir, T: PHYS.air }, b: { h: PHYS.hAir, T: PHYS.air } }, dt, false);
  for (const v of Object.values(k.vessels)) stepVessel(k, v, dt);
}
function stepVessel(k, v, dt) {
  const items = v.items.map((id) => k.items[id]);
  // grains that have soaked up water keep steaming at 100 °C after the free water is gone (rice under a lid)
  const riceBound = items.filter((it) => it.cls.name === "Gạo").reduce((s, it) => s + it.bound, 0);
  const wet = isWet(v) || (riceBound > 100 && v.kind !== "Chảo"), sec = dt * 60;
  // rice heat capacity rides with the liquid
  v.riceC = items.filter((it) => it.cls.name === "Gạo").reduce((s, it) => s + it.mass0 * 1.6 + it.bound * 4.186, 0);
  // energy balance
  let Pin = 0, ua = PHYS.uaPan;
  if (v.kind === "Vỉ nướng") { v.T = PHYS.grillT[v.fire]; }
  else {
    const eta = v.kind === "Chảo" ? PHYS.etaPan : v.kind === "Nồi đất" ? PHYS.etaClay : v.kind === "Thau" ? 0 : PHYS.etaPot;
    Pin = PHYS.burnerKW[v.fire] * 1000 * eta;
    ua = wet || v.kind === "Xửng hấp" ? (v.lid ? PHYS.uaLid : PHYS.uaOpen) : PHYS.uaPan;
  }
  // heat drawn by the food
  let qItems = 0;
  for (const it of items) {
    if (it.cls.name === "Gạo") continue;
    const bc = boundary(k, v, it);
    const dry = !wet && v.kind !== "Thau" && v.kind !== "Xửng hấp";
    qItems += heatItem(k, it, bc, dt, dry);
  }
  if (v.kind !== "Vỉ nướng") {
    const C = vesselC(v);
    let E = (Pin - ua * (v.T - PHYS.air)) * sec - qItems;
    if (wet && v.T > 40) {                                   // surface evaporation below the boil (Antoine vapour pressure)
      const ratio = Math.exp(16.3872 - 3885.7 / (v.T + 230.17)) / 101.325;
      const g = Math.min(v.water, PHYS.evapK * ratio * (v.lid ? 0.1 : 1) * sec);
      v.water -= g; E -= g * 2257;
    }
    let T = v.T + E / C;
    v.boil = 0;
    const boilT = 100;
    if ((wet || (v.kind === "Xửng hấp" && v.water > 0)) && T > boilT) {
      const surplus = (T - boilT) * C;                      // J that turns water into steam
      const g = surplus / 2257;                              // grams of steam
      v.evap = g / dt; v.boil = 1;
      v.water = Math.max(0, v.water - g * (v.lid ? PHYS.lidEvap : 1));
      T = boilT;
    } else if (!wet && v.water > 0 && T > 100) {            // a splash of water in a hot pan boils off first
      const g = Math.min(v.water, ((T - 100) * C) / 2257); v.water -= g; T = 100 + ((T - 100) * C - g * 2257) / C; v.boil = 1;
    }
    v.T = clamp(T, 0, 330);
  }
  const T = v.T;
  // caramel (sugar in a dry pot)
  if (!wet && v.sugar > 0 && T >= PHYS.caramelT && v.kind !== "Thau") {
    const dc = ((T - PHYS.caramelT) / 25) * dt * (items.length ? 0.2 : 1); v.caramel += dc;
    v.sol[I_NGOT] -= v.sol[I_NGOT] * 0.04 * dc; v.sol[I_THOM] += v.sugar * dc * 3;
    if (v.caramel > 3) v.sol[I_DANG] += v.sugar * dc * 8;
  }
  if (wet) v.sugar = 0;
  const solidMass = items.reduce((s, it) => s + itemMass(k, it), 0);
  const riceDry = items.filter((it) => it.cls.name === "Gạo").reduce((s, it) => s + it.mass0, 0);
  // rice: starch gelatinises from about 65 °C when there is water (Briffaz et al. 2013), breaks into congee above 90 °C
  for (const it of items) {
    if (it.cls.name !== "Gạo") continue;
    if ((wet || it.bound > 0) && T >= 65) {
      const fT = clamp((T - 65) / 30, 0, 1);
      const tg = PHYS.tauGel * (1 - 0.3 * Math.min(1, it.soaked / 20));
      it.gel += (1 - it.gel) * (dt / tg) * fT;
      it.gel = Math.min(it.gel, Math.max(it.bound / it.mass0 / PHYS.riceGelWater, Math.min(1, (it.bound + v.water) / (it.mass0 * PHYS.riceGelWater)))); // no water, no gelatinisation
      if (T >= 85) {
        const tb = PHYS.tauBd * (1 + 1.5 * Math.min(1, it.brown)) * (v.boil && v.fire === 4 ? 0.7 : 1);
        it.bd += (1 - it.bd) * (dt / tb) * Math.min(1, (T - 85) / 12) * Math.min(1, v.water / (it.mass0 * 1.5));
      }
      const need = it.mass0 * (PHYS.riceGelWater * it.gel + PHYS.riceBdWater * it.bd) - it.bound;
      if (need > 0) { const tr = Math.min(need, v.water); it.bound += tr; v.water -= tr; }
    }
    if (!wet && T > 130) it.brown += ((T - 130) / 150) * it.cls.brownK * dt; // dry toasting
  }
  if (riceDry > 0 && T >= 99 && v.fire >= 2 && v.water < riceDry * 0.15) {
    const ds = (v.fire - 1) * 0.25 * dt; v.scorch += ds; v.sol[I_DANG] += riceDry * ds * 2; v.sol[I_THOM] += riceDry * ds * 0.5;
  }
  // flavour exchange
  const crowd = v.kind === "Vỉ nướng" ? 1 : v.oil > 0 ? 1 / (1 + solidMass / (v.oil * 20)) : 1 / (1 + solidMass / 2000);
  const liquid = v.water + items.reduce((s, it) => s + (it.cls.name === "Gạo" ? it.bound : 0), 0);
  for (const it of items) {
    const c = it.cls, cut = cutOf(k, it.cut), dm = k.data.dm[it.ing];
    if (it.cls.name === "Gạo") continue;
    const st = fieldStats(it.geom, it.field);
    // browning (Maillard) follows the surface temperature, only after the surface has dried
    const nT = it.field.T.length;
    let sb = it.geom.shape === "slab" ? Math.max(it.field.T[0], it.field.T[nT - 1]) : st.surf; // a slab browns on its hot face
    // a cube or lump in a dry pan: its 1-D surface temperature is an average over all faces; the face lying on the pan is hotter
    // (contact film 500 W/m²K against conduction into the food k/dx ≈ 300 W/m²K gives about 60 % of the way to pan temperature)
    const surfDry = !(it.field.moist && it.field.moist[0] > 0); // face 0 is the only face of a radial shape
    if (it.geom.shape !== "slab" && v.kind !== "Vỉ nướng" && !wet && surfDry && T > sb) sb += (T - sb) * PHYS.contactF;
    if (sb > PHYS.brownT && !wet) {
      const db = ((sb - PHYS.brownT) / PHYS.brownDiv) * c.brownK * crowd * dt;
      if (it.brown < 2 && ROAST_CLASSES.has(c.name)) { const g = Math.min(db, 2 - it.brown); it.aroma += it.aroma0 * 0.3 * g; it.roast += it.aroma0 * 0.5 * g; }
      it.brown += db;
      if (it.brown > PHYS.burnBrown) it.aroma = Math.max(0, it.aroma - it.aroma0 * 0.3 * db);
    }
    if (wet && T >= 85) {
      const heat = T >= 95 ? 1 : 0.6;
      if (c.xfrac > 0 && c.tauX > 0 && dm) {
        const dx = it.xleft * (dt / c.tauX) * heat * cut.release; it.xleft -= dx;
        for (const i of EXTRACT_T) v.sol[i] += dx * it.mass0 * dm.pot * dm.flav[i] * c.xfrac;
      }
      if (it.aroma > 0 && c.tauRel > 0) { const ra = it.aroma * dt / (c.tauRel / cut.release); it.aroma -= ra; v.sol[I_THOM] += ra; }
      if (it.roast > 0) { const rr = it.roast * dt / ((c.tauRel || 20) / cut.release); it.roast -= rr; v.fix += rr; }
      if (it.impurity > 0 && T >= 90) {
        const di = it.impurity * dt / PHYS.impTau; it.impurity -= di;
        v.sol[I_NONG] += di * it.mass0 * PHYS.impTanh; v.cloud += di * it.mass0 / 1000 * PHYS.impCloud;
      }
    }
    if (wet) {
      if (it.surface.some((x) => x)) { addv(v.sol, it.surface); it.surface = zeros(); }
      if (c.absorb > 0 && liquid > 50) {
        const shellF = it.shell ? (it.cracked ? 0.3 : 0) : 1; // an egg in its shell takes up almost nothing; cracked shells let the brine in as marbling
        const m = itemMass(k, it), kk = Math.min(1, (dt / (PHYS.tauAbs / cut.absorb)) * shellF);
        for (const i of EXTRACT_T) { const eq = (v.sol[i] / liquid) * m * c.absorb * 0.5; const d = (eq - it.abs[i]) * kk; it.abs[i] += d; v.sol[i] -= d; }
      }
    }
  }
  if (wet && T >= 90) {
    v.sol[I_THOM] -= v.sol[I_THOM] * dt * PHYS.poolLoss[v.fire] * (v.lid ? PHYS.lidPool : 1);
    if (v.boil && v.fire === 4 && !v.lid && items.some((it) => it.cls.xfrac >= 0.4 && it.cls.kind === "item" && it.cls.tauX >= 20)) v.cloud += PHYS.boilCloud * dt;
  }
}

// ---------------------------------------------------------------- tasting a vessel
export function vesselState(k, vid) {
  const v = k.vessels[vid]; const items = v.items.map((id) => k.items[id]);
  const rice = items.filter((it) => it.cls.name === "Gạo");
  const riceDry = rice.reduce((s, it) => s + it.mass0, 0);
  const mass = v.water + v.oil + items.reduce((s, it) => s + itemMass(k, it), 0);
  return { T: v.T, water: v.water, oil: v.oil, mass, wet: isWet(v), boil: v.boil, evap: v.evap, scorch: v.scorch, cloud: v.cloud, caramel: v.caramel,
    rice: riceDry ? { dry: riceDry, gel: rice[0].gel, bd: rice[0].bd, thick: riceDry / Math.max(1, mass) } : null,
    items: items.map((it) => { const st = itemStats(k, it); return { id: it.id, ing: it.ing, mass: itemMass(k, it), done: itemDone(k, it), brown: it.brown, core: st.core, coreMax: st.coreMax, safe: itemSafe(k, it) }; }) };
}

export function itemTaste(k, it) {
  const dm = k.data.dm[it.ing]; const out = zeros(); if (!dm) return out;
  const g = k.data.groups[dm.group] || { a: 0, g: 0, h: 0 };
  const F = (it.fresh ?? 100) / 100;
  for (let i = 0; i < NT; i++) {
    if (i === I_THOM) continue;
    let x = it.mass0 * dm.pot * dm.flav[i];
    if ([I_NGOT, I_UMAMI, I_BEO, 0].includes(i) && it.cls.xfrac > 0) x *= 1 - it.cls.xfrac * (1 - it.xleft);
    if (i === I_NGOT || i === I_UMAMI) x *= 1 - g.a * (1 - F);
    out[i] = x;
  }
  out[I_NONG] += g.g * (1 - F) * it.mass0 * dm.pot * 5 + it.impurity * it.mass0 * PHYS.impTanh * 0.5;
  out[I_THOM] = (it.aroma + it.roast) * (1 - g.h * (1 - F));
  if (it.brown > PHYS.burnBrown) out[I_DANG] += (it.brown - PHYS.burnBrown) * it.mass0 * 6;
  addv(out, it.abs); addv(out, it.surface);
  return out;
}

/** Summary of an item used for judging. */
export function itemSummary(k, it) {
  const st = itemStats(k, it);
  const ground = it.cut === "Băm" || it.cut === "Cuốn";
  const s = { ing: it.ing, cls: it.cls.name, model: it.cls.model, unsafe: it.cls.unsafe, safe: itemSafe(k, it), done: itemDone(k, it), brown: it.brown,
    Tsafe: ground ? Math.max(71, it.cls.Tsafe) : it.cls.Tsafe, holdSafe: ground ? 0 : it.cls.holdSafe,
    coreMax: st.coreMax, loss: it.loss, conv: it.conv, colLevel: it.colLevel, dose: it.dose, fresh: it.fresh };
  if (it.cls.model === "trung" && !it.liquidEgg) { const e = eggState(it); s.white = e.white; s.yolk = e.yolk; s.yolkCore = e.yolkCore; }
  return s;
}

// ---------------------------------------------------------------- dishing up
/** Build the bowl. Toppings on a hot soup keep cooking in the bowl for a few minutes (raw beef slices in pho). */
export function dishUp(k, served, ref = null) {
  const { base, toppings = [], sprinkles = [] } = served;
  const roleOf = (ing) => (k.roleOf ? k.roleOf(ing) : ing);
  let baseItems = [], baseMass, baseSol = zeros(), baseVessel = null, rice = null;
  if (k.vessels[base]) {
    baseVessel = k.vessels[base]; baseItems = baseVessel.items.map((id) => k.items[id]);
    baseMass = baseVessel.water + baseVessel.oil * 0.5 + baseItems.reduce((s, it) => s + itemMass(k, it), 0);
    baseSol = baseVessel.sol.slice(); baseSol[I_THOM] += baseVessel.fix || 0;
    const r = baseItems.filter((it) => it.cls.name === "Gạo");
    if (r.length) {
      const dry = r.reduce((s, it) => s + it.mass0, 0);
      rice = { dry, gel: r.reduce((s, it) => s + it.gel * it.mass0, 0) / dry, bd: r.reduce((s, it) => s + it.bd * it.mass0, 0) / dry,
        thick: dry / Math.max(1, baseMass), water: (r.reduce((s, it) => s + it.bound, 0) + baseVessel.water) / dry };
    }
  } else if (Array.isArray(base) && base.every((id) => k.items[id])) {
    baseItems = base.map((id) => k.items[id]); baseMass = baseItems.reduce((s, it) => s + itemMass(k, it), 0);
    // items still in a pan carry that pan's seasoning (sauce, oil) onto the plate
    for (const vid of new Set(baseItems.map((it) => it.loc).filter((l) => k.vessels[l]))) { addv(baseSol, k.vessels[vid].sol); baseMass += k.vessels[vid].oil * 0.5 + (isWet(k.vessels[vid]) ? k.vessels[vid].water : 0); }
  }
  else if (k.items[base]) { baseItems = [k.items[base]]; baseMass = itemMass(k, baseItems[0]); }
  else throw new Error("Chưa chọn nền món để dọn (nồi hoặc nguyên liệu chính).");
  if (baseMass <= 0) throw new Error("Nền món trống.");
  const bowls = Math.max(1, Math.round(served.bowls || (ref ? baseMass / ref.baseMass : 10)));
  const share = ref ? Math.min(1 / bowls, (ref.baseMass * 1.25) / baseMass) : 1 / bowls;
  const taste = addv(zeros(), baseSol, share);
  let aromaTop = 0;
  const comps = {};
  const addComp = (k2, it, m, src) => {
    const role = roleOf(it.ing);
    const c = (comps[role] ||= { mass: 0, parts: [] });
    c.mass += m; c.parts.push({ ...itemSummary(k2, it), mass: m, src });
  };
  for (const it of baseItems) {
    const m = itemEdible(k, it) * share; addv(taste, itemTaste(k, it), share);
    if (it.cls.name !== "Gạo") addComp(k, it, m, "base");
  }
  // a hot liquid base keeps cooking what is laid on top (bowl cools from the pot temperature towards 60 °C)
  const hotSoup = baseVessel && isWet(baseVessel) && baseVessel.T >= 80 ? baseVessel.T : 0;
  for (const id of toppings) {
    const it0 = k.items[id]; if (!it0 || it0.loc === "trash") continue;
    let it = it0;
    if (hotSoup && it0.geom) {
      it = structuredClone({ ...it0, cls: undefined }); it.cls = it0.cls;
      const dts = PHYS.subDt / 60;
      for (let t = 0; t < PHYS.bowlMin - 1e-9; t += dts) { const Tb = 60 + (hotSoup * 0.95 - 60) * Math.exp(-t / 6); heatItem(k, it, { a: { h: PHYS.hBowl, T: Tb }, b: { h: PHYS.hBowl, T: Tb } }, dts, false); }
    }
    const full = itemEdible(k, it), role = roleOf(it.ing);
    const refM = ref?.comps[role]?.mass;
    const cap = refM ? refM * (ref.core.has(role) ? 1.0 : 1.3) : Infinity;
    const m = Math.min(full / bowls, cap);
    const tv = itemTaste(k, it);
    addv(taste, tv, m / Math.max(1e-9, full)); aromaTop += (tv[I_THOM] * m) / Math.max(1e-9, full);
    addComp(k, it, m, "topping");
  }
  let topMass = 0;
  for (const c of Object.values(comps)) for (const p of c.parts) if (p.src === "topping") topMass += p.mass;
  for (const [ing, total] of sprinkles) { const sv = vec(k, ing, total / bowls); addv(taste, sv); aromaTop += sv[I_THOM]; topMass += total / bowls; }
  return { bowls, baseMass, basePer: baseMass * share, totalPer: baseMass * share + topMass, share, taste, aromaTop, aromaBase: taste[I_THOM] - aromaTop, comps, rice,
    scorch: baseVessel?.scorch || 0, cloud: baseVessel?.cloud || 0, caramel: baseVessel?.caramel || 0, baseIsVessel: !!baseVessel };
}

export function runScript(data, cfg, script, opts = {}) {
  const k = newKitchen(data, cfg);
  if (opts.roleOf) k.roleOf = opts.roleOf;
  for (const a of script) {
    const fr = a[0] === "take" ? opts.fresh?.[a[1]] ?? opts.freshIng?.[a[2]] : undefined; // by alias, or by ingredient (stock lots)
    const t0 = a[0] === "take" ? opts.T0Ing?.[a[2]] : undefined; // starting temperature of stock lots (fridge, room, frozen)
    if (fr !== undefined || t0 !== undefined) act(k, [a[0], a[1], a[2], a[3], fr ?? a[4] ?? 100, a[5] ?? null, t0 ?? a[6] ?? null]);
    else act(k, a);
  }
  return k;
}
