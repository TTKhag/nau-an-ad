// "Quán một ngày": market -> storage (pantry, fridge, freezer) -> cooking -> night selling -> summary, run day after day.
// Pure logic (no DOM). Every parameter comes from the workbook sheet "Tham số quán". Deterministic for a given seed.
import { runScript, newKitchen } from "./sim.js?v=7.1";
import { buildRef, judge, roleMapper, scaleScript } from "./judge.js?v=7.1";

// ---------------------------------------------------------------- parameters
const str = (v) => (v === null || v === undefined ? "" : String(v).trim());
const num = (v, d = 0) => { if (v === null || v === undefined || v === "") return d; const n = Number(String(v).replace(",", ".")); return Number.isFinite(n) ? n : d; };
const list = (v) => String(v).split(";").map((x) => num(x.trim()));

/** Read sheet "Tham số quán": rows Khóa | Giá trị | ... (from row 5). Keys with a dot form maps: "sigma.Rau lá" -> P.sigma["Rau lá"]. */
export function readDayParams(XLSX, wb) {
  const ws = wb.Sheets["Tham số quán"];
  if (!ws) return null;
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
  const P = {};
  for (const r of rows.slice(4)) {
    const k = str(r?.[0]); if (!k || r[1] === null || r[1] === "") continue;
    const v = typeof r[1] === "string" && r[1].includes(";") ? list(r[1]) : typeof r[1] === "string" && isNaN(Number(r[1].replace(",", "."))) ? str(r[1]) : num(r[1]);
    const i = k.indexOf(".");
    if (i > 0) (P[k.slice(0, i)] ||= {})[k.slice(i + 1)] = v; else P[k] = v;
  }
  return P;
}

// ---------------------------------------------------------------- random numbers (seeded)
function hash(...xs) { let h = 2166136261; for (const x of xs.join("|")) { h ^= x.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
export function rng(...key) { let a = hash(...key); return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const gauss = (r) => Math.sqrt(-2 * Math.log(Math.max(1e-12, r()))) * Math.cos(2 * Math.PI * r());
function poisson(r, lam) { if (lam <= 0) return 0; if (lam > 40) return Math.max(0, Math.round(lam + Math.sqrt(lam) * gauss(r))); let L = Math.exp(-lam), k = 0, p = 1; do { k++; p *= r(); } while (p > L); return k - 1; }
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// ---------------------------------------------------------------- helpers on data
export const ZONES = { bag: "Túi đi chợ", kho: "Kho khô", mat: "Ngăn mát", dong: "Ngăn đông" };
const isWaterCat = (d) => d?.sheet === "Nước - Dung môi";
const spec = (G, ing) => G.cfg.spec?.[ing] || { buy: "kg", buyQty: 1000, countUse: false };
/** smallest amount the market sells: whole packs, or 0,1 kg for goods sold loose by the kg/lít */
export function buyStep(G, ing) { const s = spec(G, ing); return s.buyQty === 1000 && /^(kg|lít)$/.test(s.buy) ? 0.1 : 1; }
const perishable = (G, ing) => (G.P.perishable?.[G.data.dm[ing]?.group] ?? 0) === 1;
const T = (G) => (G.day - 1) * 24 + G.hour; // global clock in hours
const ambient = (G, hour) => { const h = ((hour % 24) + 24) % 24; return h >= 9 && h < 18 ? G.P.ambientDay : G.P.ambientNight; };

/** shelf life (days) of a raw ingredient in a zone; the workbook gives room, fridge and freezer days per ingredient */
function shelfDays(G, ing, zone) {
  const d = G.data.dm[ing] || {};
  if (zone === "mat") return Math.max(0.5, d.lFridge || 0.5);
  if (zone === "dong") return d.lFreeze > 0 ? d.lFreeze : Math.max(0.5, d.lFridge || 0.5) * 2;
  return Math.max(G.P.minRoomDays, d.lRoom || 0);
}
/** freshness 0-100 from the share of shelf life used: F = 100 x decay^(a^beta) (sheet Độ tươi), capped after freezing */
export function freshOf(G, lot) {
  if (lot.kind === "dish") return lot.a >= 1 ? 0 : 100;
  const g = G.data.groups[G.data.dm[lot.ing]?.group] || { beta: 1, freezeCap: 100 };
  const F = 100 * Math.pow(G.data.P.decay, Math.pow(Math.max(0, lot.a), g.beta));
  return lot.frozen ? Math.min(F, g.freezeCap ?? 100) : F;
}
export function freshLabel(G, F) { const P = G.data.P; return F >= P.thrT ? "Tươi" : F >= P.thrG ? "Giảm tươi" : F >= P.thrK ? "Kém tươi" : "Hết hạn"; }
/** liters a lot takes in storage */
export function volumeL(G, lot) {
  if (lot.kind === "dish") return lot.portions * G.P.dishPortionL;
  const cat = G.data.dm[lot.ing]?.sheet; return lot.grams / 1000 / (G.P.density?.[cat] ?? 0.5);
}
export function zoneUse(G, zone) { return G.lots.filter((l) => l.zone === zone).reduce((s, l) => s + volumeL(G, l), 0); }
export function lotUsable(G, lot) { return !lot.unsafe && freshOf(G, lot) >= G.data.P.thrK && lot.zone !== "bag"; }
/** days until a lot reaches the "Hết hạn" threshold in its current zone */
export function daysLeft(G, lot) {
  if (lot.kind === "dish") return Math.max(0, (1 - lot.a) * dishShelf(G, lot.zone));
  const g = G.data.groups[G.data.dm[lot.ing]?.group] || { beta: 1 };
  const aEnd = Math.pow(Math.log(G.data.P.thrK / 100) / Math.log(G.data.P.decay), 1 / g.beta);
  return Math.max(0, (aEnd - lot.a) * shelfDays(G, lot.ing, lot.zone === "bag" ? "kho" : lot.zone));
}
const dishShelf = (G, zone) => (zone === "mat" ? G.P.leftoverFridgeDays : zone === "dong" ? G.P.leftoverFreezeDays : G.P.dangerHours / 24);

// ---------------------------------------------------------------- game state
export function newGame(data, cfg, P, seed = 1) {
  const G = { data, cfg, P, seed, day: 1, hour: P.marketOpen, phase: "market", cash: P.startCash, amTe: 0, rep: { nguoi: 1, ma: 1 },
    lots: [], batches: [], nextId: 1, log: [], days: [], burners: [], stats: null, market: null };
  // starter pantry: dry goods a new cook already has at home (given, not bought)
  for (const [ing, g] of Object.entries(P.starter || {})) if (data.dm[ing]) addLot(G, ing, g, 0, "kho", 0);
  newDayStats(G); prepareMarket(G);
  return G;
}
function newDayStats(G) { G.stats = { day: G.day, spend: 0, revenue: 0, amTe: 0, cogs: 0, waste: 0, wasteItems: [], customers: { nguoi: 0, ma: 0 }, served: { nguoi: 0, ma: 0 },
  leftWait: { nguoi: 0, ma: 0 }, leftNoDish: { nguoi: 0, ma: 0 }, notInterested: { nguoi: 0, ma: 0 }, sold: {}, repStart: { ...G.rep }, cashStart: G.cash, cooked: [] }; }
function addLot(G, ing, grams, cost, zone, a = 0) {
  const lot = { id: `L${G.nextId++}`, kind: "raw", ing, grams, cost, unitCostG: grams ? cost / grams : 0, zone, a, frozen: zone === "dong", outH: 0, unsafe: false, t: T(G), boughtDay: G.day };
  G.lots.push(lot); return lot;
}
const say = (G, text) => G.log.push({ day: G.day, hour: G.hour, text });

/** move the clock forward; every lot ages by the zone it is in, raw perishables and cooked food out of the cold count danger-zone hours */
export function advance(G, toHour) {
  if (toHour < G.hour) throw new Error("Không quay ngược thời gian được.");
  const steps = Math.max(1, Math.ceil((toHour - G.hour) * 2));
  const dt = (toHour - G.hour) / steps;
  for (let i = 0; i < steps; i++) {
    const h = G.hour + dt * (i + 0.5);
    for (const lot of G.lots) {
      if (lot.kind === "dish") {
        lot.a += dt / 24 / dishShelf(G, lot.zone);
        if (lot.zone === "kho" || lot.zone === "bag") { lot.outH += dt; if (lot.outH > dangerLimit(G, h)) lot.unsafe = true; }
        continue;
      }
      const z = lot.zone === "bag" ? "kho" : lot.zone;
      lot.a += dt / 24 / shelfDays(G, lot.ing, z);
      if (z === "kho" && perishable(G, lot.ing)) { lot.outH += dt; if (lot.outH > dangerLimit(G, h)) lot.unsafe = true; }
    }
  }
  G.hour = toHour;
}
/** USDA: perishables out of the cold more than 2 hours (1 hour above 32 °C) must be thrown away */
const dangerLimit = (G, hour) => (ambient(G, hour) > 32 ? G.P.dangerHoursHot : G.P.dangerHours);

// ---------------------------------------------------------------- 1. market
/** Daily prices follow a mean-reverting random walk around the workbook price; stock at opening depends on category and rarity. */
export function prepareMarket(G) {
  const prev = G.market?.x || {};
  const m = { day: G.day, x: {}, stock0: {}, bought: {}, aStall0: {}, rnd: {} };
  for (const [ing, d] of Object.entries(G.data.dm)) {
    if (isWaterCat(d)) continue;
    const r = rng(G.seed, "chợ", G.day, ing);
    const sig = G.P.sigma?.[d.sheet] ?? G.P.sigmaDefault, phi = G.P.pricePhi;
    m.x[ing] = phi * (prev[ing] ?? 0) + sig * Math.sqrt(1 - phi * phi) * gauss(r);
    const sp = spec(G, ing);
    const rar = G.data.rarity?.[ing] ?? 1;
    const kg = (G.P.stockKg?.[d.sheet] ?? 10) * clamp(1.25 - 0.25 * rar, 0.1, 1.2) * (0.7 + 0.6 * r());
    m.stock0[ing] = Math.max(G.P.minStockUnits, Math.round((kg * 1000) / (sp.buyQty || 1000) / buyStep(G, ing)) * buyStep(G, ing));
    // goods with a long room shelf life (dry goods, sauces) have already sat in the shop for a while
    const lr = shelfDays(G, ing, "kho");
    m.aStall0[ing] = lr >= 30 ? r() * 0.3 : 0;
    m.rnd[ing] = 0.75 + 0.5 * r(); // how fast this item sells out today
    m.bought[ing] = 0;
  }
  G.market = m;
}
/** what a stall offers at a given hour: price per buy unit, units left, freshness */
export function stall(G, ing, hour = G.hour) {
  const d = G.data.dm[ing], m = G.market, sp = spec(G, ing);
  if (!d || isWaterCat(d) || !(ing in m.stock0)) return null;
  const open = hour >= G.P.marketOpen && hour < G.P.marketClose;
  const f = clamp((hour - G.P.marketOpen) / (G.P.marketClose - G.P.marketOpen), 0, 1);
  const remFrac = clamp(1 - G.P.sellThrough * Math.pow(f, G.P.sellShape) * m.rnd[ing], 0, 1);
  const step = buyStep(G, ing);
  const left = open ? Math.max(0, Math.floor((m.stock0[ing] * remFrac - m.bought[ing]) / step + 1e-9) * step) : 0;
  const late = hour >= G.P.lateHour && (G.P.lateCats?.[d.sheet] ?? 0) === 1;
  const perG = d.priceG * Math.exp(m.x[ing]) * (late ? G.P.lateDiscount : 1);
  const unitG = sp.buyQty || 1000;
  // stall freshness: produce, meat and fish lie at room temperature from opening
  const aStall = m.aStall0[ing] + Math.max(0, hour - G.P.marketOpen) / 24 / shelfDays(G, ing, "kho");
  const F = freshOf(G, { kind: "raw", ing, a: aStall, frozen: false });
  return { ing, cat: d.sheet, sub: G.data.dm[ing].sub, buyUnit: sp.buy, unitG, step, priceUnit: perG * unitG, priceG: perG, base: d.priceG * unitG,
    change: Math.exp(m.x[ing]) - 1, late, left, fresh: F, aStall, open };
}
export function goToMarket(G, hour) {
  if (G.phase !== "market") throw new Error("Chỉ đi chợ vào buổi sáng.");
  if (hour < G.hour) throw new Error("Giờ này đã qua.");
  if (hour >= G.P.marketClose) throw new Error(`Chợ đóng lúc ${G.P.marketClose} giờ.`);
  advance(G, hour); G.atMarket = true; say(G, `Ra chợ lúc ${fmtH(hour)}.`);
}
export function buy(G, ing, units) {
  if (!G.atMarket) throw new Error("Chưa ra chợ.");
  const s = stall(G, ing); if (!s) throw new Error(`Chợ không bán ${ing}.`);
  const step = s.step; units = Math.round(units / step) * step;
  if (units <= 0) throw new Error(`Mua ít nhất ${step} ${s.buyUnit}.`);
  if (units > s.left + 1e-9) throw new Error(s.left > 0 ? `Sạp chỉ còn ${fmtN(s.left)} ${s.buyUnit} ${ing}.` : `${ing} đã hết hàng.`);
  const cost = Math.round(s.priceUnit * units);
  if (cost > G.cash) throw new Error(`Không đủ tiền: cần ${fmtN(cost)}, còn ${fmtN(G.cash)}.`);
  G.cash -= cost; G.stats.spend += cost; G.market.bought[ing] += units;
  const lot = addLot(G, ing, units * s.unitG, cost, "bag", s.aStall);
  say(G, `Mua ${fmtN(units)} ${s.buyUnit} ${ing}: ${fmtN(cost)}.`);
  return lot;
}
export function goHome(G) {
  if (!G.atMarket) throw new Error("Chưa ra chợ.");
  advance(G, G.hour + G.P.tripHours); G.atMarket = false; G.phase = "store";
  say(G, `Về tới nhà lúc ${fmtH(G.hour)}. Cất đồ vào kho, ngăn mát, ngăn đông.`);
}
export function skipMarket(G) { if (G.phase !== "market") return; G.atMarket = false; G.phase = "store"; say(G, "Hôm nay không đi chợ."); }

// ---------------------------------------------------------------- 2. storage
export function store(G, lotId, zone) {
  const lot = G.lots.find((l) => l.id === lotId); if (!lot) throw new Error("Không thấy lô hàng.");
  if (!ZONES[zone] || zone === "bag") throw new Error("Chọn kho khô, ngăn mát hoặc ngăn đông.");
  if (lot.zone === zone) return;
  const cap = G.P.capacity?.[zone] ?? 999;
  if (zoneUse(G, zone) + volumeL(G, lot) > cap + 1e-9) throw new Error(`${ZONES[zone]} không đủ chỗ: còn ${fmtN(cap - zoneUse(G, zone), 1)} lít, lô này cần ${fmtN(volumeL(G, lot), 1)} lít.`);
  if (zone === "dong") lot.frozen = true;
  lot.zone = zone; say(G, `Cất ${lotName(G, lot)} vào ${ZONES[zone]}.`);
}
/** put every lot still in the shopping bag where a careful cook would: perishables cold, dry goods in the pantry */
export function autoStore(G) {
  const res = [];
  for (const lot of G.lots.filter((l) => l.zone === "bag")) {
    const d = G.data.dm[lot.ing]; const want = perishable(G, lot.ing) || shelfDays(G, lot.ing, "kho") < G.P.fridgeIfRoomDaysBelow ? "mat" : "kho";
    const order = want === "mat" ? ["mat", "dong", "kho"] : ["kho", "mat"];
    let ok = false;
    for (const z of order) { try { store(G, lot.id, z); ok = true; break; } catch { /* full, try next */ } }
    res.push({ lot: lot.id, ing: lot.ing, zone: lot.zone, ok, cat: d?.sheet });
  }
  return res;
}
export function discard(G, lotId, reason = "Bỏ") {
  const i = G.lots.findIndex((l) => l.id === lotId); if (i < 0) return;
  const lot = G.lots[i]; const value = lot.kind === "dish" ? lot.costPortion * lot.portions : lot.unitCostG * lot.grams;
  G.stats.waste += value; G.stats.wasteItems.push({ name: lotName(G, lot), value: Math.round(value), reason });
  G.lots.splice(i, 1); say(G, `${reason}: ${lotName(G, lot)} (${fmtN(value)}).`);
}
export function finishStorage(G) {
  if (G.phase !== "store") return;
  if (G.lots.some((l) => l.zone === "bag")) for (const l of G.lots.filter((x) => x.zone === "bag")) l.zone = "kho";
  advance(G, Math.max(G.hour, G.P.cookStart)); G.phase = "cook"; G.burners = Array.from({ length: G.P.burners }, () => G.hour);
  say(G, `Bắt đầu nấu lúc ${fmtH(G.hour)}.`);
}
export const lotName = (G, lot) => (lot.kind === "dish" ? `${lot.portions} phần ${lot.name} (đồ thừa)` : `${fmtN(lot.grams)} ${G.data.dm[lot.ing]?.liquid ? "ml" : "g"} ${lot.ing}`);

/** stock on hand by ingredient (usable lots only) */
export function stockOf(G, ing) { return G.lots.filter((l) => l.kind === "raw" && l.ing === ing && lotUsable(G, l)).reduce((s, l) => s + l.grams, 0); }

// ---------------------------------------------------------------- 3. cooking
const freeIng = (G, ing) => isWaterCat(G.data.dm[ing]);
/** Batch sizes offered: half or one standard batch. The kitchen model is physical, so tripling a pot without changing the times
 * does not give the same dish (a 3x pho pot is still weak after the standard simmer); bigger orders are cooked as several batches. */
export const BATCH_SIZES = [0.5, 1];
/** what a batch needs from the stock (grams per ingredient), from the standard script at a batch size (0,5 or 1 standard batch) */
export function planDish(G, dishId, size = 1, script = null) {
  if (!script && !BATCH_SIZES.includes(size)) throw new Error("Cỡ mẻ chỉ là nửa mẻ hoặc một mẻ chuẩn; muốn nhiều hơn thì nấu nhiều mẻ.");
  const sc = script || scaleScript(G.cfg.scripts[dishId], size, G.cfg.spec);
  const k = runScript(G.data, G.cfg, sc, { roleOf: roleMapper(G.data, dishId) });
  const need = Object.entries(k.bought).filter(([ing]) => !freeIng(G, ing)).map(([ing, g]) => ({ ing, need: g, have: stockOf(G, ing) }));
  return { script: sc, minutes: k.t, need, short: need.filter((x) => x.have < x.need - 0.5) };
}
function refOf(G, dishId) { return ((G._refs ||= {})[dishId] ||= buildRef(G.data, G.cfg, dishId)); }

/** cook a batch from stock: takes lots first-expiring-first, passes their freshness to the kitchen, scores the result */
export function cookDish(G, dishId, size = 1, script = null) {
  if (G.phase !== "cook") throw new Error("Chưa tới giờ nấu (cất đồ đi chợ xong mới nấu).");
  const plan = planDish(G, dishId, size, script);
  if (plan.short.length) throw new Error("Thiếu nguyên liệu: " + plan.short.map((x) => `${x.ing} cần ${fmtN(x.need)} g, còn ${fmtN(x.have)} g`).join("; "));
  // allocate
  let cost = 0; const freshIng = {}; const used = [];
  for (const { ing, need } of plan.need) {
    let left = need, wF = 0;
    const lots = G.lots.filter((l) => l.kind === "raw" && l.ing === ing && lotUsable(G, l)).sort((a, b) => daysLeft(G, a) - daysLeft(G, b));
    for (const lot of lots) {
      if (left <= 0) break;
      const g = Math.min(left, lot.grams); left -= g; lot.grams -= g; cost += g * lot.unitCostG; wF += g * freshOf(G, lot);
      used.push({ ing, lot: lot.id, g });
    }
    freshIng[ing] = wF / need;
  }
  G.lots = G.lots.filter((l) => l.kind !== "raw" || l.grams > 0.5);
  // free items (tap water, ice) at their price
  const k = runScript(G.data, G.cfg, plan.script, { roleOf: roleMapper(G.data, dishId), freshIng });
  for (const [ing, g] of Object.entries(k.bought)) if (freeIng(G, ing)) cost += g * (G.data.dm[ing]?.priceG || 0);
  const ref = refOf(G, dishId);
  const j = judge(G.data, G.cfg, dishId, k, k.served, ref);
  // the stove: a batch takes the first free burner
  if (!G.burners.length) G.burners = Array.from({ length: G.P.burners }, () => G.hour);
  const bi = G.burners.indexOf(Math.min(...G.burners));
  const start = Math.max(G.hour, G.burners[bi]), ready = start + k.t / 60;
  G.burners[bi] = ready;
  const dish = G.data.dishes.find((d) => d.id === dishId);
  const b = { id: `B${G.nextId++}`, dishId, name: dish.name, portions: j.bowl.bowls, left: j.total > 0 ? j.bowl.bowls : 0, score: j.total, grade: j.grade,
    reasons: j.reasons, cost: Math.round(cost), costPortion: cost / Math.max(1, j.bowl.bowls), start, ready, price: defaultPrice(G, dish), freshIng, day: G.day, reheated: false };
  G.batches.push(b); G.stats.cooked.push({ id: b.id, name: b.name, portions: b.portions, score: b.score, cost: b.cost });
  say(G, `Nấu ${dish.name}: ${b.portions} phần, ${fmtN(b.score, 1)} điểm, xong lúc ${fmtH(ready)} (bếp ${bi + 1}).`);
  return b;
}
/** default selling price: what regulars pay at a real shop (giá khách quen), else the market price */
export const defaultPrice = (G, dish) => dish.ref > 0 ? dish.ref : dish.market;
/** a batch made in the free kitchen (its own script): consume what it took from stock and score it with the stock freshness */
export function batchFromKitchen(G, dishId, actions, serve) { return cookDish(G, dishId, 0, [...actions, serve]); }
/** heat up yesterday's leftovers so they can be sold again (USDA: reheat to 74 °C); quality drops a little */
export function reheat(G, lotId) {
  const lot = G.lots.find((l) => l.id === lotId && l.kind === "dish"); if (!lot) throw new Error("Không thấy món thừa.");
  if (lot.unsafe || lot.a >= 1) throw new Error("Món thừa đã quá hạn hoặc để ngoài quá lâu, phải bỏ.");
  if (lot.frozen && lot.zone === "dong") { /* thaw and heat */ }
  const score = Math.max(0, lot.score - G.P.reheatLoss - (lot.frozen ? G.P.frozenDishLoss : 0));
  const b = { id: `B${G.nextId++}`, dishId: lot.dishId, name: lot.name, portions: lot.portions, left: lot.portions, score, grade: "", reasons: [], cost: 0,
    costPortion: lot.costPortion, start: G.hour, ready: G.hour + 0.25, price: defaultPrice(G, G.data.dishes.find((d) => d.id === lot.dishId)), day: G.day, reheated: true };
  G.batches.push(b); G.lots = G.lots.filter((l) => l !== lot); say(G, `Hâm nóng ${lot.portions} phần ${lot.name} thừa (${fmtN(score, 1)} điểm).`);
  return b;
}

// ---------------------------------------------------------------- 4. night selling
/** how much a customer type wants a dish (multiplier); based on the dish's audience, group, method and target spiciness */
export function preference(G, type, dish) {
  const C = G.P[type] || {};
  let p = 1;
  if (dish.audience === "Người") p *= C.audHuman ?? 1;
  else if (dish.audience.startsWith("Cả hai")) p *= C.audBoth ?? 1;
  else if (dish.audience === "Ma") p *= C.audGhost ?? 1;
  p *= G.P[`${type}Group`]?.[dish.group] ?? 1;
  p *= G.P[`${type}Method`]?.[dish.method] ?? 1;
  p *= G.P[`${type}Meal`]?.[dish.meal] ?? 1;
  p *= Math.max(0.1, 1 + (C.spicy ?? 0) * (dish.target?.[3] ?? 0));
  return p;
}
/** willingness to pay and attraction, same rule as the dish judge (sheet Tham số: giá khách sẵn sàng trả, độ hút khách 6:4) */
function attract(G, dish, score, price) {
  const P = G.data.P;
  const wtp = dish.ref * (P.wtp0 + ((P.wtp1 - P.wtp0) * score) / 100);
  const ps = wtp <= 0 ? 0 : clamp((P.RMAX - price / wtp) / (P.RMAX - P.RMIN), 0, 1);
  const a = Math.pow(score / 100, P.WT / (P.WT + P.WP)) * Math.pow(ps, P.WP / (P.WT + P.WP));
  return { a, wtp };
}
/** quality of a batch at a time of the night: hot holding slowly dries stir-fries and softens noodles */
export function scoreAt(G, b, hour) { return Math.max(0, b.score - (G.P.holdLoss?.[G.data.dishes.find((d) => d.id === b.dishId)?.method] ?? G.P.holdLossDefault) * Math.max(0, hour - b.ready)); }

export function setPrice(G, batchId, price) { const b = G.batches.find((x) => x.id === batchId); if (b) b.price = Math.max(G.data.P.STEP, Math.round(price / G.data.P.STEP) * G.data.P.STEP); }

/** Simulate the night minute by minute: arrivals by hour (Poisson), choice by utility, one cook serving in turn, patience, reputation. */
export function runNight(G) {
  if (G.phase !== "cook") throw new Error("Nấu xong mới mở quán.");
  advance(G, Math.max(G.hour, G.P.sellOpen)); G.phase = "sell";
  const r = rng(G.seed, "đêm", G.day);
  const open = G.P.sellOpen, close = G.P.sellClose;
  const arrivals = [];
  for (const type of ["nguoi", "ma"]) {
    const C = G.P[type]; const prof = G.P[`${type}Hours`] || [];
    for (let h = open; h < close; h++) {
      const lam = C.base * (prof[h - open] ?? 0) * Math.pow(G.rep[type], C.repExp ?? 0.7);
      const n = poisson(r, lam);
      for (let i = 0; i < n; i++) arrivals.push({ type, t: h + r() });
    }
  }
  arrivals.sort((a, b) => a.t - b.t);
  const events = []; let serverFree = open;
  const dishOf = (b) => G.data.dishes.find((d) => d.id === b.dishId);
  const baseBatch = (t) => G.batches.find((b) => b.left > 0 && b.ready <= t && dishOf(b).group === "Cơm" && dishOf(b).meal === "Nền tinh bột");
  for (const c of arrivals) {
    G.stats.customers[c.type]++;
    const C = G.P[c.type];
    const menu = G.batches.filter((b) => b.ready <= c.t && b.score > 0);
    const purse = Math.exp((G.P.wtpSigma ?? 0) * gauss(r)); // this customer's own willingness to pay vs the average
    const opts = menu.map((b) => {
      const d = dishOf(b), sc = scoreAt(G, b, c.t), { a, wtp } = attract(G, d, sc, b.price);
      let u = b.price <= wtp * purse ? a * preference(G, c.type, d) : 0; // too dear for this customer
      if (u <= 0) return { u: 0 };
      if (d.needBase && !baseBatch(c.t)) u *= G.P.noBaseFactor; // a braise with no rice to go with it
      return { b, d, u, sc, wtp, avail: b.left > 0 };
    }).filter((o) => o.u > 0);
    const u0 = C.outside ?? 0.3;
    const w = opts.map((o) => Math.pow(o.u, G.P.choiceExp));
    const W = w.reduce((s, x) => s + x, 0) + Math.pow(u0, G.P.choiceExp);
    let x = r() * W, pick = null;
    for (let i = 0; i < opts.length; i++) { x -= w[i]; if (x <= 0) { pick = opts[i]; break; } }
    if (!pick) { G.stats.notInterested[c.type]++; events.push({ ...c, what: "Không gọi món" }); continue; }
    if (!pick.avail) { G.stats.leftNoDish[c.type]++; G.rep[c.type] = clamp(G.rep[c.type] - G.P.repNoDish, G.P.repMin, G.P.repMax); events.push({ ...c, what: `Muốn ${pick.d.name} nhưng hết` }); continue; }
    // queue at the counter
    const items = [pick];
    if (pick.d.needBase) { const bb = baseBatch(c.t); if (bb) items.push({ b: bb, d: dishOf(bb), sc: scoreAt(G, bb, c.t), u: 1 }); }
    if (c.type === "nguoi" && r() < (C.sideProb ?? 0)) {
      const side = opts.filter((o) => o.avail && o.b !== pick.b && ["Canh", "Rau", "Món kèm đạm"].includes(o.d.meal)).sort((a, b) => b.u - a.u)[0];
      if (side) items.push(side);
    }
    const service = items.reduce((s, o) => s + Math.max(G.P.minServeMin, o.d.assembly || G.P.minServeMin), 0) / 60;
    const start = Math.max(c.t, serverFree), wait = (start - c.t) * 60;
    if (wait > C.patience) { G.stats.leftWait[c.type]++; G.rep[c.type] = clamp(G.rep[c.type] - G.P.repWait, G.P.repMin, G.P.repMax); events.push({ ...c, what: `Bỏ về sau ${Math.round(wait)} phút chờ` }); continue; }
    if (start + service > close) { G.stats.leftWait[c.type]++; events.push({ ...c, what: "Tới lúc đóng quán" }); continue; }
    serverFree = start + service;
    let pay = 0, sat = 0;
    for (const o of items) {
      if (o.b.left <= 0) continue;
      o.b.left--; pay += o.b.price; G.stats.sold[o.b.id] = (G.stats.sold[o.b.id] || 0) + 1;
      G.stats.cogs += o.b.costPortion;
      const wtp = attract(G, o.d, o.sc, o.b.price).wtp;
      sat += clamp((o.sc / 100) * Math.sqrt(wtp / o.b.price), 0, 1.3) / items.length;
    }
    if (c.type === "ma") { G.amTe += pay; G.stats.amTe += pay; } else { G.cash += pay; G.stats.revenue += pay; }
    G.stats.served[c.type]++;
    G.rep[c.type] = clamp(G.rep[c.type] + G.P.repK * (sat - G.P.repSatRef), G.P.repMin, G.P.repMax);
    events.push({ ...c, what: `Ăn ${items.map((o) => o.d.name).join(" + ")}`, pay, wait: Math.round(wait), sat: +sat.toFixed(2) });
  }
  G.stats.events = events;
  advance(G, close); G.phase = "close";
  say(G, `Đóng quán lúc ${fmtH(close)}: phục vụ ${G.stats.served.nguoi} khách người, ${G.stats.served.ma} khách ma.`);
  return events;
}

// ---------------------------------------------------------------- 5. closing and summary
/** leftovers: put in the fridge (must be within 2 hours of the end of hot holding) or throw away */
export function closeShop(G, keep = {}) {
  if (G.phase !== "close") throw new Error("Chưa đóng quán.");
  for (const b of G.batches) {
    if (b.left <= 0) continue;
    const zone = keep[b.id] ?? (b.reheated ? "bo" : "mat");
    if (zone === "bo") { G.stats.waste += b.left * b.costPortion; G.stats.wasteItems.push({ name: `${b.left} phần ${b.name}`, value: Math.round(b.left * b.costPortion), reason: "Bỏ món thừa" }); continue; }
    const lot = { id: `L${G.nextId++}`, kind: "dish", dishId: b.dishId, name: b.name, portions: b.left, score: b.score, costPortion: b.costPortion, zone, a: 0, frozen: zone === "dong", outH: 0, unsafe: false, t: T(G) };
    const cap = G.P.capacity?.[zone] ?? 999;
    if (zoneUse(G, zone) + volumeL(G, lot) > cap) { G.stats.waste += b.left * b.costPortion; G.stats.wasteItems.push({ name: `${b.left} phần ${b.name}`, value: Math.round(b.left * b.costPortion), reason: "Tủ đầy, bỏ" }); continue; }
    G.lots.push(lot);
  }
  G.batches = [];
  // throw away what has expired or sat out too long
  for (const lot of [...G.lots]) {
    if (lot.unsafe) discard(G, lot.id, "Để ngoài quá giờ an toàn");
    else if (lot.kind === "raw" ? freshOf(G, lot) < G.data.P.thrK : lot.a >= 1) discard(G, lot.id, "Hết hạn");
  }
  const s = G.stats;
  s.invValue = Math.round(G.lots.reduce((t, l) => t + (l.kind === "dish" ? l.costPortion * l.portions : l.unitCostG * l.grams), 0));
  s.profit = Math.round(s.revenue - s.cogs - s.waste);
  s.cashEnd = G.cash; s.repEnd = { ...G.rep };
  G.days.push(JSON.parse(JSON.stringify({ ...s, events: undefined })));
  G.phase = "summary";
  return s;
}
export function nextDay(G) {
  if (G.phase !== "summary") throw new Error("Tổng kết ngày trước đã.");
  const to = 24 + G.P.marketOpen;
  advance(G, to); G.day++; G.hour = G.P.marketOpen; G.phase = "market"; G.atMarket = false;
  for (const l of G.lots) l.outH = l.zone === "kho" ? l.outH : 0;
  newDayStats(G); prepareMarket(G); say(G, `Ngày ${G.day}.`);
}

// ---------------------------------------------------------------- save / load
export function saveGame(G) { const { data, cfg, _refs, ...rest } = G; return JSON.stringify(rest); }
export function loadGame(data, cfg, P, json) { const G = JSON.parse(json); return Object.assign(G, { data, cfg, P }); }

// ---------------------------------------------------------------- formatting
export const fmtN = (x, d = 0) => Number(x).toLocaleString("vi-VN", { maximumFractionDigits: d });
export const fmtH = (h) => { const hh = Math.floor(h) % 24, mm = Math.round((h - Math.floor(h)) * 60); return `${String(hh).padStart(2, "0")}:${String(mm === 60 ? 0 : mm).padStart(2, "0")}`; };
