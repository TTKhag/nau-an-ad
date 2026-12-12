// Kitchen simulator (model v6). Pure state machine, no DOM.
// A kitchen holds items (ingredient pieces with physical/culinary state) and vessels (pot, pan, grill, basin).
// Actions mutate the kitchen; "cook" advances the shared clock for every vessel on the stove.
import { TAGS } from "./parse.js";

const NT = TAGS.length, I_THOM = TAGS.indexOf("Thơm"), I_NGOT = TAGS.indexOf("Ngọt"), I_UMAMI = TAGS.indexOf("Umami"),
  I_NONG = TAGS.indexOf("Nồng/Tanh"), I_DANG = TAGS.indexOf("Đắng"), I_BEO = TAGS.indexOf("Béo");
const zeros = () => new Array(NT).fill(0);
const addv = (a, b, k = 1) => { for (let i = 0; i < NT; i++) a[i] += b[i] * k; return a; };
const ROAST_CLASSES = new Set(["Củ gia vị", "Hương liệu khô", "Thịt gà", "Thịt heo", "Thịt bò", "Cá", "Hải sản", "Gạo", "Trứng", "Chín sẵn", "Nấm", "Đậu hũ"]);
const SUGARS = new Set(["Đường cát", "Đường phèn", "Đường nâu", "Đường thốt nốt", "Mạch nha", "Mật ong"]);
const EXTRACT_T = [0, 1, 2, 3, 4, 5, 6, 8].filter((i) => i !== I_THOM); // all but aroma
export const VESSEL_KINDS = ["Nồi", "Chảo", "Vỉ nướng", "Xửng hấp", "Thau"];
export const FIRE_VN = ["Tắt", "Liu riu", "Nhỏ", "Vừa", "Lớn"];

// physical constants (kept here, documented in the workbook sheet "Tham số mô phỏng")
export const PHYS = {
  wetT: [25, 92, 96, 100, 100], dryT: [25, 130, 160, 190, 230], grillT: [25, 180, 220, 260, 300],
  wetUp: [0, 4, 6, 9, 12], evap: [0.0003, 0.0012, 0.0025, 0.004, 0.007], lidEvap: 0.25,
  tauGel: 4, riceGelWater: 1.0, riceBdWater: 5.0, tauBd: 35, tauAbs: 25, poolLoss: [0, 0.004, 0.007, 0.012, 0.02], lidPool: 0.25,
  impTau: 3, impTanh: 0.8, impCloud: 0.5, boilCloud: 0.01, caramelT: 150, burnBrown: 4, charBrown: 7,
};

export function newKitchen(data, cfg) {
  return { t: 0, seq: 1, items: {}, vessels: {}, bought: {}, log: [], served: null, data, cfg };
}
const clsOf = (k, ing) => k.cfg.classes[k.cfg.classOf[ing] || "Gia vị"] || k.cfg.classes["Gia vị"];
const cutOf = (k, cut) => k.cfg.cuts[cut] || k.cfg.cuts["Nguyên"];
function buy(k, ing, qty) { k.bought[ing] = (k.bought[ing] || 0) + qty; }
function vec(k, ing, qty) { const d = k.data.dm[ing]; return d ? d.flav.map((f) => qty * d.pot * f) : zeros(); }
function log(k, text) { k.log.push({ t: +k.t.toFixed(1), text }); }
export function cloneKitchen(k) { const { data, cfg, roleOf, ...rest } = k; const c = structuredClone(rest); c.data = data; c.cfg = cfg; if (roleOf) c.roleOf = roleOf; return c; }

export function isWet(v) { return v.water >= 30 && !(v.sugar > 0 && v.water < v.sugar * 2); }
export function itemDone(k, it) {
  const c = it.cls; if (c.name === "Gạo") return it.gel;
  if (c.name === "Chín sẵn" || c.cookReq === 0) return 1.2 + it.dose / 10;
  return it.done;
}
export function itemMass(k, it) {
  const c = it.cls;
  if (c.name === "Gạo") return it.mass0 + it.bound;
  return it.mass0 * (1 - c.loss * Math.min(1, itemDone(k, it)));
}

// ---------------------------------------------------------------- actions
export function act(k, a) {
  const [type] = a; const f = ACTIONS[type];
  if (!f) throw new Error("Hành động không hợp lệ: " + type);
  return f(k, ...a.slice(1));
}
function needItem(k, id) { const it = k.items[id]; if (!it || it.loc === "trash") throw new Error(`Không có "${id}" trên bàn bếp.`); return it; }
function needVessel(k, id) { const v = k.vessels[id]; if (!v) throw new Error(`Chưa có nồi/chảo "${id}".`); return v; }

const ACTIONS = {
  take(k, id, ing, qty, fresh = 100) {
    const d = k.data.dm[ing]; if (!d) throw new Error(`Không có nguyên liệu "${ing}".`);
    const cls = clsOf(k, ing);
    if (cls.kind !== "item") throw new Error(`"${ing}" là gia vị/chất lỏng: hãy nêm thẳng vào nồi hoặc rắc khi dọn.`);
    id = id || `${ing} #${k.seq++}`;
    if (k.items[id] && k.items[id].loc !== "trash") id = `${id}.${k.seq++}`;
    k.items[id] = { id, ing, cls, mass0: qty, cut: "Nguyên", loc: "board", fresh, dose: 0, brown: 0, xleft: 1,
      aroma: qty * d.pot * d.flav[I_THOM], aroma0: qty * d.pot * d.flav[I_THOM], roast: 0, impurity: cls.imp0, abs: zeros(), surface: zeros(),
      gel: 0, bd: 0, bound: 0, done: 0, soaked: 0, washed: false, ops: [] };
    buy(k, ing, qty); log(k, `Lấy ${qty} ${d.liq ? "ml" : "g"} ${ing}`);
    return id;
  },
  prep(k, id, op, minutes = 0) {
    const it = needItem(k, id), c = it.cls;
    if (it.loc !== "board") throw new Error(`Phải vớt "${it.ing}" ra thớt trước khi sơ chế.`);
    const allowed = (c.ops || []).concat(c.name === "Bún phở mì" || c.name === "Ăn kèm" ? [] : []);
    if (!allowed.includes(op)) throw new Error(`"${op}" không áp dụng cho ${it.ing} (${c.name}).`);
    if (op === "Xé" && itemDone(k, it) < 0.85) throw new Error(`Chỉ xé được ${it.ing} khi đã chín.`);
    if (k.cfg.cuts[op]) it.cut = op;
    if (op === "Vo") { it.washed = true; it.impurity *= 0.2; }
    if (op === "Ngâm") it.soaked += Number(minutes) || 15;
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
  },
  vessel(k, id, kind) {
    if (k.vessels[id]) throw new Error(`Đã có "${id}".`);
    if (!VESSEL_KINDS.includes(kind)) throw new Error("Loại dụng cụ không hợp lệ.");
    k.vessels[id] = { id, kind, fire: 0, lid: 0, T: 25, water: 0, oil: 0, sugar: 0, caramel: 0, sol: zeros(), fix: 0, scorch: 0, cloud: 0, items: [] };
    log(k, `Đặt ${kind} ${id}`); return id;
  },
  water(k, vid, ml, ing = "Nước lọc") { const v = needVessel(k, vid); v.water += ml; buy(k, ing, ml); log(k, `Đổ ${ml} ml nước vào ${vid}`); },
  add(k, vid, id) {
    const v = needVessel(k, vid), it = needItem(k, id);
    if (it.loc !== "board") throw new Error(`"${it.ing}" đang ở ${it.loc}, vớt ra trước.`);
    it.loc = vid; v.items.push(id); log(k, `Cho ${it.ing} vào ${vid}`);
  },
  season(k, vid, ing, qty) {
    const v = needVessel(k, vid); const cls = clsOf(k, ing);
    if (cls.kind === "item") { const id = ACTIONS.take(k, null, ing, qty); ACTIONS.add(k, vid, id); return; }
    const vv = vec(k, ing, qty);
    if (cls.kind === "water") v.water += qty;
    else if (cls.kind === "oil") { v.oil += qty; addv(v.sol, vv); }
    else if (cls.kind === "liquid") { v.water += qty * 0.9; addv(v.sol, vv); }
    else { addv(v.sol, vv); if (SUGARS.has(ing)) v.sugar += qty; if (k.data.dm[ing]?.liquid) v.water += qty * 0.9; }
    buy(k, ing, qty); log(k, `Nêm ${qty} ${k.data.dm[ing]?.liq ? "ml" : "g"} ${ing} vào ${vid}`);
  },
  fire(k, vid, level) { const v = needVessel(k, vid); v.fire = Math.max(0, Math.min(4, Number(level))); log(k, `${vid}: lửa ${FIRE_VN[v.fire]}`); },
  lid(k, vid, on) { const v = needVessel(k, vid); v.lid = on ? 1 : 0; log(k, `${vid}: ${on ? "đậy" : "mở"} nắp`); },
  remove(k, vid, id) {
    const v = needVessel(k, vid), it = needItem(k, id);
    if (it.loc !== vid) throw new Error(`"${it.ing}" không ở trong ${vid}.`);
    v.items = v.items.filter((x) => x !== id); it.loc = "board"; log(k, `Vớt ${it.ing} ra khỏi ${vid}`);
  },
  empty(k, vid) {
    const v = needVessel(k, vid);
    for (const id of v.items) k.items[id].loc = "trash";
    Object.assign(v, { water: 0, oil: 0, sugar: 0, caramel: 0, sol: zeros(), fix: 0, scorch: 0, cloud: 0, items: [] }); log(k, `Đổ bỏ ${vid}`);
  },
  discard(k, id) { const it = needItem(k, id); if (it.loc !== "board") ACTIONS.remove(k, it.loc, id); it.loc = "trash"; log(k, `Bỏ ${it.ing}`); },
  cook(k, minutes) { advance(k, Number(minutes)); },
  serve(k, base, toppings = [], sprinkles = [], bowls = null) { for (const [ing, q] of sprinkles) buy(k, ing, q); k.served = { base, toppings, sprinkles, bowls }; log(k, "Dọn ra bát"); },
};
export const ACTION_NAMES = Object.keys(ACTIONS);

// ---------------------------------------------------------------- physics
function advance(k, minutes) {
  let left = minutes;
  while (left > 1e-9) { const dt = Math.min(1, left); step(k, dt); k.t += dt; left -= dt; }
  log(k, `Đun ${minutes} phút`);
}
function step(k, dt) {
  for (const v of Object.values(k.vessels)) {
    const items = v.items.map((id) => k.items[id]);
    const wet = isWet(v);
    // temperature
    let target, rate;
    if (v.kind === "Thau") { target = 25; rate = 15; }
    else if (v.kind === "Vỉ nướng") { target = PHYS.grillT[v.fire]; rate = 60; }
    else if (wet || v.kind === "Xửng hấp") { target = PHYS.wetT[v.fire]; rate = v.fire ? PHYS.wetUp[v.fire] * (v.lid ? 1.3 : 1) : (v.lid ? 1 : 2); }
    else { target = PHYS.dryT[v.fire]; rate = v.fire ? 40 : 10; }
    if (wet && v.T > 100) v.T = 100;
    v.T += Math.sign(target - v.T) * Math.min(Math.abs(target - v.T), rate * dt);
    const T = v.T;
    // evaporation
    if (wet && T >= 90) v.water -= v.water * PHYS.evap[v.fire] * (v.lid ? PHYS.lidEvap : 1) * (T >= 99 ? 1 : 0.6) * dt;
    if (!wet && v.water > 0 && T >= 100) v.water = Math.max(0, v.water - 30 * dt);
    // caramel (dry sugar)
    if (!wet && v.sugar > 0 && T >= PHYS.caramelT && v.kind !== "Thau") {
      const dc = ((T - PHYS.caramelT) / 25) * dt * (items.length ? 0.2 : 1); v.caramel += dc;
      v.sol[I_NGOT] -= v.sol[I_NGOT] * 0.04 * dc; v.sol[I_THOM] += v.sugar * dc * 3;
      if (v.caramel > 3) v.sol[I_DANG] += v.sugar * dc * 8;
    }
    if (wet) v.sugar = 0;
    const solidMass = items.reduce((s, it) => s + itemMass(k, it), 0);
    const riceDry = items.filter((it) => it.cls.name === "Gạo").reduce((s, it) => s + it.mass0, 0);
    // rice
    for (const it of items) {
      if (it.cls.name !== "Gạo") continue;
      if (wet && T >= 85) {
        const tg = PHYS.tauGel * (1 - 0.3 * Math.min(1, it.soaked / 20)) / (T >= 90 ? 1 : 0.5);
        it.gel += (1 - it.gel) * dt / tg;
        if (T >= 90) {
          const tb = PHYS.tauBd * (1 + 1.5 * Math.min(1, it.brown)) * (v.fire === 4 ? 0.7 : 1);
          it.bd += (1 - it.bd) * (dt / tb) * Math.min(1, (T - 88) / 10) * Math.min(1, v.water / (it.mass0 * 1.5));
        }
        const need = it.mass0 * (PHYS.riceGelWater * it.gel + PHYS.riceBdWater * it.bd) - it.bound;
        if (need > 0) { const tr = Math.min(need, v.water); it.bound += tr; v.water -= tr; }
      }
    }
    if (riceDry > 0 && T >= 99 && v.fire >= 2 && v.water < riceDry * 0.15) {
      const ds = (v.fire - 1) * 0.25 * dt; v.scorch += ds; v.sol[I_DANG] += riceDry * ds * 2; v.sol[I_THOM] += riceDry * ds * 0.5;
    }
    // solids
    const crowd = v.kind === "Vỉ nướng" ? 1 : v.oil > 0 ? 1 / (1 + solidMass / (v.oil * 20)) : 1 / (1 + solidMass / 2000);
    const liquid = v.water + items.reduce((s, it) => s + (it.cls.name === "Gạo" ? it.bound : 0), 0);
    for (const it of items) {
      const c = it.cls, cut = cutOf(k, it.cut), dm = k.data.dm[it.ing];
      let dd = 0;
      if (wet || v.kind === "Xửng hấp") { if (T >= 60) dd = Math.pow(2, (Math.min(T, 100) - 100) / 10) * dt; }
      else if (v.kind !== "Thau") dd = (T >= 120 ? 1.2 : Math.max(0, Math.pow(2, (T - 100) / 10))) * dt;
      it.dose += dd; if (c.cookReq > 0) it.done += dd / (c.cookReq * cut.cook);
      if (!wet && v.kind !== "Thau" && v.kind !== "Xửng hấp" && T > 130) {
        const db = ((T - 130) / 150) * c.brownK * crowd * dt;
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
        if (it.roast > 0) { const rr = it.roast * dt / ((c.tauRel || 20) / cut.release); it.roast -= rr; v.fix += rr; } // roasted aroma: not volatile
        if (it.impurity > 0 && T >= 90) {
          const di = it.impurity * dt / PHYS.impTau; it.impurity -= di;
          v.sol[I_NONG] += di * it.mass0 * PHYS.impTanh; v.cloud += di * it.mass0 / 1000 * PHYS.impCloud;
        }
      }
      if (wet) {
        if (it.surface.some((x) => x)) { addv(v.sol, it.surface); it.surface = zeros(); }
        if (c.absorb > 0 && liquid > 50) {
          const m = itemMass(k, it), kk = Math.min(1, dt / (PHYS.tauAbs / cut.absorb));
          for (const i of EXTRACT_T) {
            const eq = (v.sol[i] / liquid) * m * c.absorb * 0.5;
            const d = (eq - it.abs[i]) * kk; it.abs[i] += d; v.sol[i] -= d;
          }
        }
      }
    }
    if (wet && T >= 90) {
      v.sol[I_THOM] -= v.sol[I_THOM] * dt * PHYS.poolLoss[v.fire] * (v.lid ? PHYS.lidPool : 1);
      if (v.fire === 4 && !v.lid && T >= 99 && items.some((it) => it.cls.xfrac >= 0.4 && it.cls.kind === "item" && it.cls.tauX >= 20)) v.cloud += PHYS.boilCloud * dt;
    }
  }
}

// ---------------------------------------------------------------- tasting a vessel (what the cook perceives now)
export function vesselState(k, vid) {
  const v = k.vessels[vid]; const items = v.items.map((id) => k.items[id]);
  const rice = items.filter((it) => it.cls.name === "Gạo");
  const riceDry = rice.reduce((s, it) => s + it.mass0, 0);
  const mass = v.water + v.oil + items.reduce((s, it) => s + itemMass(k, it), 0);
  return { T: v.T, water: v.water, oil: v.oil, mass, wet: isWet(v), scorch: v.scorch, cloud: v.cloud, caramel: v.caramel,
    rice: riceDry ? { dry: riceDry, gel: rice[0].gel, bd: rice[0].bd, thick: riceDry / Math.max(1, mass) } : null,
    items: items.map((it) => ({ id: it.id, ing: it.ing, mass: itemMass(k, it), done: itemDone(k, it), brown: it.brown })) };
}

// taste vector of an item (whole item)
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

// ---------------------------------------------------------------- dishing up
/** Build the bowl: base (vessel id or item id), toppings, sprinkles [[ing,total]], bowls. ref (optional) caps portions. */
export function dishUp(k, served, ref = null) {
  const { base, toppings = [], sprinkles = [] } = served;
  const roleOf = (ing) => k.roleOf ? k.roleOf(ing) : ing;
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
  } else if (k.items[base]) { baseItems = [k.items[base]]; baseMass = itemMass(k, baseItems[0]); }
  else throw new Error("Chưa chọn nền món để dọn (nồi hoặc nguyên liệu chính).");
  if (baseMass <= 0) throw new Error("Nền món trống.");
  const bowls = Math.max(1, Math.round(served.bowls || (ref ? baseMass / ref.baseMass : 10)));
  const share = ref ? Math.min(1 / bowls, (ref.baseMass * 1.25) / baseMass) : 1 / bowls;
  const taste = addv(zeros(), baseSol, share);
  let aromaTop = 0;
  const comps = {}; // role -> {mass, items:[{ing, mass, done, brown, cls}]}
  const addComp = (it, m, src) => {
    const role = roleOf(it.ing);
    const c = (comps[role] ||= { mass: 0, parts: [] });
    c.mass += m; c.parts.push({ ing: it.ing, mass: m, done: itemDone(k, it), brown: it.brown, cls: it.cls.name, unsafe: it.cls.unsafe, src, fresh: it.fresh });
  };
  for (const it of baseItems) {
    const m = itemMass(k, it) * share; const tv = itemTaste(k, it); addv(taste, tv, share);
    if (it.cls.name !== "Gạo") addComp(it, m, "base");
  }
  for (const id of toppings) {
    const it = k.items[id]; if (!it || it.loc === "trash") continue;
    const full = itemMass(k, it), role = roleOf(it.ing);
    const refM = ref?.comps[role]?.mass;
    const cap = refM ? refM * (ref.core.has(role) ? 1.0 : 1.3) : Infinity;
    const m = Math.min(full / bowls, cap);
    const tv = itemTaste(k, it);
    addv(taste, tv, m / Math.max(1e-9, full)); aromaTop += tv[I_THOM] * m / Math.max(1e-9, full);
    addComp(it, m, "topping");
  }
  let topMass = 0;
  for (const c of Object.values(comps)) for (const p of c.parts) if (p.src === "topping") topMass += p.mass;
  for (const [ing, total] of sprinkles) { const sv = vec(k, ing, total / bowls); addv(taste, sv); aromaTop += sv[I_THOM]; topMass += total / bowls; }
  if (baseVessel) taste[I_DANG] += 0; // scorch bitterness already in sol
  return { bowls, baseMass, basePer: baseMass * share, totalPer: baseMass * share + topMass, share, taste, aromaTop, aromaBase: taste[I_THOM] - aromaTop, comps, rice,
    scorch: baseVessel?.scorch || 0, cloud: baseVessel?.cloud || 0, caramel: baseVessel?.caramel || 0, baseIsVessel: !!baseVessel };
}

// ---------------------------------------------------------------- run a whole script
export function runScript(data, cfg, script, opts = {}) {
  const k = newKitchen(data, cfg);
  if (opts.roleOf) k.roleOf = opts.roleOf;
  for (const a of script) {
    if (a[0] === "take" && opts.fresh?.[a[1]] !== undefined) act(k, [...a.slice(0, 4), opts.fresh[a[1]]]);
    else act(k, a);
  }
  return k;
}
