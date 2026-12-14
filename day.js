// "Quán một ngày" v8: a free morning/afternoon (supermarket, cupboards, kitchen, in any order), then the night shop, then the summary.
// Pure logic (no DOM). Every parameter comes from the workbook sheet "Tham số quán". Deterministic for a given seed.
// Food is bought as packages (code, production date NSX, use-by date HSD) like a Bách hóa XANH shelf; every package ages by where it is kept,
// freezes and thaws by Plank's equation, and can still be cooked when spoiled (lower score, risk of making the eater ill).
import { runScript } from "./sim.js?v=8.2";
import { buildRef, judge, roleMapper, scaleScript } from "./judge.js?v=8.2";

export const VERSION = 82;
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
  // pot size range per dish (computed by simulation, sheet Cỡ nồi)
  const pr = wb.Sheets["Cỡ nồi"];
  if (pr) { P.potRange = {}; for (const r of XLSX.utils.sheet_to_json(pr, { header: 1, raw: true, defval: null }).slice(3)) if (r?.[0]) P.potRange[str(r[0])] = { lo: num(r[3], 0.5), hi: num(r[4], 1.5) }; }
  // packaging: one row per shelf product (primary unit = what carries a code and a use-by date)
  const pk = wb.Sheets["Quy cách đóng gói"];
  if (!pk) return null;
  P.packs = {};
  for (const r of XLSX.utils.sheet_to_json(pk, { header: 1, raw: true, defval: null }).slice(3)) {
    if (!r?.[0] || !r[2]) continue;
    (P.packs[str(r[2])] ||= []).push({ sku: str(r[0]), item: str(r[1]), unit1: str(r[4]), q2: num(r[5]), unit2: str(r[6]), g: num(r[7]),
      label: str(r[8]) === "Ngăn mát" ? "mat" : "kho", labelDays: num(r[9]), share: num(r[10], 1) });
  }
  return P.storeOpen === undefined ? null : P; // a v7 workbook has no supermarket hours: not playable with this version
}

// ---------------------------------------------------------------- random numbers (seeded)
function hash(...xs) { let h = 2166136261; for (const x of xs.join("|")) { h ^= x.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
export function rng(...key) { let a = hash(...key); return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const gauss = (r) => Math.sqrt(-2 * Math.log(Math.max(1e-12, r()))) * Math.cos(2 * Math.PI * r());
function poisson(r, lam) { if (lam <= 0) return 0; if (lam > 40) return Math.max(0, Math.round(lam + Math.sqrt(lam) * gauss(r))); let L = Math.exp(-lam), k = 0, p = 1; do { k++; p *= r(); } while (p > L); return k - 1; }
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// ---------------------------------------------------------------- places
/** Where a package can be. tui: shopping bag (on the way); ngoai: kitchen counter, open air; kho: dry cupboard; mat: fridge; dong: freezer;
 *  nuoc: sealed in a basin of cold water (thawing). The three cupboards are kho, mat, dong. */
export const ZONES = { tui: "Túi đi chợ", ngoai: "Bàn bếp (để ngoài)", kho: "Tủ khô", mat: "Ngăn mát", dong: "Ngăn đông", nuoc: "Ngâm nước lạnh" };
export const CUPBOARDS = ["kho", "mat", "dong"];
const OUT_OF_COLD = new Set(["tui", "ngoai", "kho", "nuoc"]);

// ---------------------------------------------------------------- units (sheets Đơn vị sơ cấp, Đơn vị thứ cấp)
export const UNIT1 = { khay: "khay", goi: "gói", bo: "bó", mo: "mớ", hu: "hũ", chai: "chai", hop: "hộp", bao: "bao", bich: "bịch", tui: "túi", xap: "xấp", lon: "lon",
  binh: "bình", con: "con", cai: "cái", mieng: "miếng", cay: "cây", trai: "trái", qua: "quả", nai: "nải", bo2: "bộ", lat: "lát", o: "ổ" };
export const UNIT2 = { g: "g", ml: "ml", qua: "quả", la: "lá" };
/** grams in one secondary unit of a package (1 for g/ml; one egg, one sheet for counted units) */
export const gPer2 = (lot) => (lot.unit2 === "g" || lot.unit2 === "ml" ? 1 : lot.g / lot.q2);
/** what is left in a package, in its secondary unit */
export const left2 = (lot) => lot.grams / gPer2(lot);
export const packLabel = (p) => (p.unit2 === "g" || p.unit2 === "ml" ? `${UNIT1[p.unit1] || p.unit1} ${p.q2} ${UNIT2[p.unit2]}` : `${UNIT1[p.unit1] || p.unit1} ${p.q2} ${UNIT2[p.unit2]}`);

// ---------------------------------------------------------------- helpers on data
const isWaterCat = (d) => d?.sheet === "Nước - Dung môi";
const spec = (G, ing) => G.cfg.spec?.[ing] || { buy: "kg", buyQty: 1000, countUse: false };
/** smallest amount the shop sells: whole packs, or 0,1 kg for goods weighed to order */
export function buyStep(G, ing) { const s = spec(G, ing); return s.buyQty === 1000 && /^(kg|lít)$/.test(s.buy) ? 0.1 : 1; }
export const perishable = (G, ing) => (G.P.perishable?.[G.data.dm[ing]?.group] ?? 0) === 1;
export const catOf = (G, ing) => G.data.dm[ing]?.sheet || "Khác";
const T = (G) => (G.day - 1) * 24 + G.hour; // global clock in hours
export const ambient = (G, hour) => { const h = ((hour % 24) + 24) % 24; return h >= 9 && h < 18 ? G.P.ambientDay : G.P.ambientNight; };

/** shelf life (days) of an ingredient where it is kept. Room, fridge, freezer days come from Danh mục NL; the open counter shortens room life. */
export function shelfDays(G, ing, zone) {
  const d = G.data.dm[ing] || {};
  const room = Math.max(G.P.minRoomDays, d.lRoom || 0);
  if (zone === "mat" || zone === "nuoc") return Math.max(0.5, d.lFridge || room);
  if (zone === "dong") return d.lFreeze > 0 ? d.lFreeze : Math.max(0.5, d.lFridge || room) * 2;
  if (zone === "kho") return room;
  return room * (G.P.outFactor?.[catOf(G, ing)] ?? 1); // tui, ngoai
}
/** where the label says to keep it (the use-by date assumes this place) */
export function labelZone(G, ing) {
  const pk = G.P.packs?.[ing]?.[0]; if (pk) return pk.label;
  const d = G.data.dm[ing] || {};
  return perishable(G, ing) || ((d.lRoom || 0) < G.P.fridgeIfRoomDaysBelow && (d.lFridge || 0) > (d.lRoom || 0)) ? "mat" : "kho";
}
export const labelDays = (G, ing) => G.P.packs?.[ing]?.[0]?.labelDays || Math.max(1, Math.floor(shelfDays(G, ing, labelZone(G, ing))));

/** freshness 0-100 from the share of shelf life used: F = 100 x 0.4^(A^beta) (sheet Độ tươi); once frozen, capped by group, lower again for each refreeze */
export function freshOf(G, lot) {
  if (lot.kind === "dish") return lot.A >= 1 ? 0 : 100;
  const g = G.data.groups[G.data.dm[lot.ing]?.group] || { beta: 1, freezeCap: 100 };
  let F = 100 * Math.pow(G.data.P.decay, Math.pow(Math.max(0, lot.A), g.beta));
  if (lot.everFrozen) F = Math.min(F, (g.freezeCap ?? 100) - G.P.refreezeLoss * Math.max(0, lot.cycles - 1));
  return Math.max(0, F - (lot.microLoss || 0));
}
export function freshLabel(G, F) { const P = G.data.P; return F >= P.thrT ? "Tươi" : F >= P.thrG ? "Giảm tươi" : F >= P.thrK ? "Kém tươi" : "Hư hỏng"; }
/** liters a package takes on a shelf */
export function volumeL(G, lot) {
  if (lot.kind === "dish") return lot.portions * G.P.dishPortionL;
  return lot.grams / 1000 / (G.P.density?.[catOf(G, lot.ing)] ?? 0.5);
}
export function zoneUse(G, zone) { return G.lots.filter((l) => l.zone === zone).reduce((s, l) => s + volumeL(G, l), 0); }
export const zoneCap = (G, zone) => G.P.capacity?.[zone] ?? Infinity;
/** days until the package reaches the spoiled threshold (F = 40, A = 1) where it is now */
export function daysLeft(G, lot) {
  if (lot.kind === "dish") return Math.max(0, (1 - lot.A) * dishShelf(G, lot.zone));
  const g = G.data.groups[G.data.dm[lot.ing]?.group] || { beta: 1 };
  const aEnd = Math.pow(Math.log(G.data.P.thrK / 100) / Math.log(G.data.P.decay), 1 / g.beta);
  return Math.max(0, (aEnd - lot.A) / agingRate(G, lot, lot.zone) / 24);
}
const dishShelf = (G, zone) => (zone === "mat" ? G.P.leftoverFridgeDays : zone === "dong" ? G.P.leftoverFreezeDays : G.P.dangerHours / 24);
/** days a package has lived since its production date: +1 every night */
export const ageDays = (G, lot) => G.day - lot.nsx;
/** label days left: use-by date minus today (negative = past the date) */
export const labelLeft = (G, lot) => lot.hsd - G.day;
export function dateOf(G, d) { const t = new Date(Date.UTC(2027, 0, 1) + (d - 1) * 864e5); return `${String(t.getUTCDate()).padStart(2, "0")}/${String(t.getUTCMonth() + 1).padStart(2, "0")}/${String(t.getUTCFullYear()).slice(2)}`; }

// ---------------------------------------------------------------- freezing and thawing (Plank's equation, slab P = 1/2, R = 1/8)
const waterFrac = (G, ing) => G.P.waterFrac?.[catOf(G, ing)] ?? 0;
const rhoOf = (G, ing) => G.cfg.classes?.[G.cfg.classOf?.[ing]]?.rho ?? 1000;
const cpOf = (G, ing) => G.cfg.classes?.[G.cfg.classOf?.[ing]]?.cp ?? 3500;
/** thickness of a package (m): the piece thickness from Đơn vị và quy cách, else the category default, capped */
export function packThick(G, ing) {
  const t = spec(G, ing).thickMm || G.P.packThick?.[catOf(G, ing)] || G.P.packThickDefault;
  return clamp(t, 3, G.P.packThickMax) / 1000;
}
const freezable = (G, ing) => waterFrac(G, ing) > 0.3;
/** zone temperature (°C) and surface heat-transfer coefficient (W/m²K) */
export function zoneT(G, zone, hour = G.hour) {
  if (zone === "dong") return { T: G.P.freezerT, h: G.P.hAir };
  if (zone === "mat") return { T: G.P.fridgeT, h: G.P.hAir };
  if (zone === "nuoc") return { T: G.P.waterThawT, h: G.P.hWater };
  return { T: ambient(G, hour), h: G.P.hAir };
}
/** hours to freeze (Tz < Tf) or thaw (Tz > Tf) a whole package: t = rho*w*Lf/|Tf-Tz| * (D/(2h) + D²/(8k)) */
export function plankHours(G, ing, Tz, h) {
  const D = packThick(G, ing), dT = Math.abs(G.P.Tf - Tz);
  if (dT < 0.1) return Infinity;
  const k = Tz < G.P.Tf ? G.P.kFrozen : G.P.kThawed;
  return ((rhoOf(G, ing) * waterFrac(G, ing) * G.P.Lf) / dT) * (D / (2 * h) + (D * D) / (8 * k)) / 3600;
}
/** share of shelf life used per hour, by zone and by how much of the package is frozen */
function agingRate(G, lot, zone) {
  const ice = lot.ice || 0;
  if (zone === "dong" || zone === "mat" || zone === "nuoc") return (ice / shelfDays(G, lot.ing, "dong") + (1 - ice) / shelfDays(G, lot.ing, "mat")) / 24;
  return (ice / shelfDays(G, lot.ing, "mat") + (1 - ice) / shelfDays(G, lot.ing, zone)) / 24;
}
/** starting temperature handed to the kitchen: ice still to melt counts as extra cold (latent heat expressed in degrees of unfrozen food) */
export function startT(G, lot) {
  const ice = lot.ice || 0, w = waterFrac(G, lot.ing), cp = cpOf(G, lot.ing);
  if (ice <= 0) return lot.Tc;
  return G.P.Tf - (ice * w * G.P.Lf) / cp - (Math.max(0, G.P.Tf - lot.Tc) * G.P.cpFrozen) / cp;
}
export function iceLabel(lot) { const i = lot.ice || 0; return i >= 0.99 ? "Đông cứng" : i > 0.01 ? `Đông ${Math.round(i * 100)} %` : lot.everFrozen ? "Đã rã đông" : ""; }

// ---------------------------------------------------------------- food safety (risk to the eater)
/** chance that a portion made with this package makes the eater ill: spoiled (A > 1) or left in the danger zone too long */
export function lotRisk(G, lot) {
  const S = G.P.sick || {};
  const per = lot.kind === "dish" || perishable(G, lot.ing) ? 1 : S.nonPerishable ?? 0.3;
  const spoil = Math.max(0, lot.A - 1) * (S.pSpoil ?? 0);
  const abuse = Math.max(0, lot.outH - dangerLimit(G, G.hour)) * (S.pAbuse ?? 0);
  return clamp(per * (spoil + abuse), 0, S.pMax ?? 0.6);
}
/** USDA: perishables out of the cold more than 2 hours (1 hour above 32 °C) are unsafe */
export const dangerLimit = (G, hour) => (ambient(G, hour) > 32 ? G.P.dangerHoursHot : G.P.dangerHours);
export const unsafe = (G, lot) => lot.outH > dangerLimit(G, G.hour);

// ---------------------------------------------------------------- game state
export function newGame(data, cfg, P, seed = 1) {
  const G = { v: VERSION, data, cfg, P, seed, day: 1, hour: P.wakeHour, where: "home", phase: "day", cash: P.startCash, amTe: 0, rep: { nguoi: 1, ma: 1 },
    lots: [], batches: [], nextId: 1, log: [], days: [], burners: [], stats: null, market: null, cart: [], serial: {} };
  // starter pantry: dry goods a new cook already has in the dry cupboard (given, not bought)
  for (const [ing, g] of Object.entries(P.starter || {})) if (data.dm[ing]) {
    const pk = (P.packs[ing] || [])[0] || { unit1: "goi", q2: g, unit2: "g", g, sku: data.dm[ing].code };
    addLot(G, { ing, pack: { ...pk, q2: pk.unit2 === "g" || pk.unit2 === "ml" ? g : pk.q2, g }, cost: 0, zone: "kho", nsx: 1, codeDay: 0, A: 0 });
  }
  startDay(G);
  return G;
}
function startDay(G) {
  G.cart = [];
  G.stats = { day: G.day, spend: 0, revenue: 0, amTe: 0, cogs: 0, waste: 0, wasteItems: [], customers: { nguoi: 0, ma: 0 }, served: { nguoi: 0, ma: 0 },
    leftWait: { nguoi: 0, ma: 0 }, leftNoDish: { nguoi: 0, ma: 0 }, notInterested: { nguoi: 0, ma: 0 }, sick: { nguoi: 0, ma: 0 }, refund: 0,
    sold: {}, repStart: { ...G.rep }, cashStart: G.cash, cooked: [], trips: 0, portions: 0 };
  G.burners = Array.from({ length: G.P.burners }, () => G.hour);
  prepareMarket(G);
}
/** shelf-lot code: 4-letter category prefix + the day the lot went on the shelf (8 digits). A new code every day. */
export function lotCode(G, ing, day) { return `${G.P.catCode?.[catOf(G, ing)] || "KHAC"}${String(Math.max(0, day)).padStart(8, "0")}`; }
/** item number inside its category (TH-001 -> 001) */
export const itemNo = (G, ing) => (G.data.dm[ing]?.code || "X-000").split("-").pop().padStart(3, "0");
/** package code: lot code - item - running number of that item in that lot (THIT00000300-001-0002) */
function packCode(G, ing, day) {
  const base = `${lotCode(G, ing, day)}-${itemNo(G, ing)}`;
  G.serial[base] = (G.serial[base] || 0) + 1;
  return `${base}-${String(G.serial[base]).padStart(4, "0")}`;
}
function addLot(G, o) {
  const ing = o.ing, zone = o.zone, z = zoneT(G, zone), pk = o.pack;
  const lot = { id: `L${G.nextId++}`, kind: "raw", ing, sku: pk.sku, unit1: pk.unit1, q2: pk.q2, unit2: pk.unit2, g: pk.g, grams: pk.g, cost: o.cost,
    unitCostG: pk.g ? o.cost / pk.g : 0, zone, nsx: o.nsx, hsd: o.nsx + (pk.labelDays || labelDays(G, ing)), A: o.A ?? 0, ice: 0, Tc: zone === "mat" ? G.P.fridgeT : z.T,
    everFrozen: false, cycles: 0, outH: 0, boughtDay: G.day, opened: false };
  lot.code = packCode(G, ing, o.codeDay ?? o.nsx);
  G.lots.push(lot); return lot;
}
const say = (G, text) => G.log.push({ day: G.day, hour: G.hour, text });

/** move the clock forward in half-hour steps: packages age where they are, freeze or thaw, and perishables count hours out of the cold */
export function advance(G, toHour) {
  if (toHour < G.hour - 1e-9) throw new Error("Không quay ngược thời gian được.");
  const steps = Math.max(1, Math.ceil((toHour - G.hour) * 2));
  const dt = (toHour - G.hour) / steps;
  for (let i = 0; i < steps; i++) {
    const h = G.hour + dt * (i + 0.5);
    for (const lot of G.lots) {
      if (lot.kind === "dish") {
        lot.A += dt / 24 / dishShelf(G, lot.zone);
        if (OUT_OF_COLD.has(lot.zone)) lot.outH += dt;
        continue;
      }
      lot.A += dt * agingRate(G, lot, lot.zone);
      // freezing / thawing
      if (freezable(G, lot.ing)) {
        const z = zoneT(G, lot.zone, h);
        if (z.T < G.P.Tf) {
          if (lot.ice < 1) { lot.ice = Math.min(1, lot.ice + dt / plankHours(G, lot.ing, z.T, z.h)); lot.Tc = G.P.Tf; if (lot.ice > 0.5 && !lot.freezing) { lot.freezing = true; lot.everFrozen = true; lot.cycles++; } }
          else lot.Tc += (z.T - lot.Tc) * (1 - Math.exp(-dt / G.P.sensTau));
        } else if (lot.ice > 0) { lot.ice = Math.max(0, lot.ice - dt / plankHours(G, lot.ing, z.T, z.h)); lot.Tc = G.P.Tf; if (lot.ice === 0) lot.freezing = false; }
        else lot.Tc += (z.T - lot.Tc) * (1 - Math.exp(-dt / G.P.sensTau));
      } else lot.Tc = zoneT(G, lot.zone, h).T;
      // danger zone: a perishable not frozen solid, outside the fridge (cold water counts only once thawed)
      if (perishable(G, lot.ing) && OUT_OF_COLD.has(lot.zone) && lot.ice < 0.99 && !(lot.zone === "nuoc" && lot.ice > 0)) lot.outH += dt;
    }
  }
  G.hour = toHour;
}

// ---------------------------------------------------------------- moving around in the day
export function openNow(G, hour = G.hour) { return hour >= G.P.storeOpen && hour < G.P.storeClose; }
export function goToMarket(G) {
  if (G.phase !== "day") throw new Error("Giờ này không đi chợ được.");
  if (G.where !== "home") throw new Error("Đang ở siêu thị rồi.");
  let arrive = G.hour + G.P.tripHours;
  if (arrive < G.P.storeOpen) arrive = G.P.storeOpen;
  if (arrive >= G.P.storeClose) throw new Error(`Siêu thị đóng cửa lúc ${fmtH(G.P.storeClose)}.`);
  if (arrive >= G.P.sellOpen) throw new Error(`Đi chợ về không kịp mở quán lúc ${fmtH(G.P.sellOpen)}.`);
  advance(G, arrive); G.where = "market"; G.stats.trips++;
  say(G, `Tới siêu thị lúc ${fmtH(G.hour)}.`);
}
export function goHome(G) {
  if (G.where !== "market") throw new Error("Đang ở nhà.");
  if (G.cart.length) throw new Error(`Giỏ hàng còn ${G.cart.length} món: thanh toán hoặc bỏ ra khỏi giỏ trước khi về.`);
  advance(G, G.hour + G.P.shopHours + G.P.tripHours); G.where = "home";
  for (const l of G.lots) if (l.zone === "tui") l.zone = "ngoai";
  say(G, `Về nhà lúc ${fmtH(G.hour)}. Đồ mới mua để trên bàn bếp: cất vào tủ.`);
}
export function wait(G, hours) {
  if (G.phase !== "day") throw new Error("Chỉ chờ được trong ngày.");
  const to = Math.min(G.hour + hours, G.P.sellOpen);
  if (to <= G.hour) throw new Error(`Đã tới giờ mở quán (${fmtH(G.P.sellOpen)}).`);
  advance(G, to); say(G, `Chờ tới ${fmtH(G.hour)}.`);
}

// ---------------------------------------------------------------- supermarket (Bách hóa XANH style)
/** pack variants sold for an ingredient (sheet Quy cách đóng gói) */
export const packsOf = (G, ing) => G.P.packs?.[ing] || [];
/** Daily prices follow a mean-reverting random walk around the workbook price. Every pack size has lots by production date:
 *  fresh goods arrive every day (today's, yesterday's, the day before's lots), long-life goods get a new lot code each day. */
export function prepareMarket(G) {
  const prev = G.market?.x || {};
  const m = { day: G.day, x: {}, bins: {}, rnd: {} };
  for (const [ing, d] of Object.entries(G.data.dm)) {
    const packs = packsOf(G, ing); if (isWaterCat(d) || !packs.length) continue;
    const r = rng(G.seed, "chợ", G.day, ing);
    const sig = G.P.sigma?.[d.sheet] ?? G.P.sigmaDefault, phi = G.P.pricePhi;
    m.x[ing] = phi * (prev[ing] ?? 0) + sig * Math.sqrt(1 - phi * phi) * gauss(r);
    const rar = G.data.rarity?.[ing] ?? 1;
    const kg = (G.P.stockKg?.[d.sheet] ?? 10) * clamp(1.25 - 0.25 * rar, 0.1, 1.2) * (0.7 + 0.6 * r());
    const L = labelDays(G, ing), bins = [];
    packs.forEach((pk, v) => {
      const units = Math.max(G.P.minStockUnits, Math.round((kg * 1000 * pk.share) / pk.g));
      if (L <= G.P.freshLabelDays) {
        const mix = (Array.isArray(G.P.ageMix) ? G.P.ageMix : [1]).slice(0, Math.max(1, L));
        const tot = mix.reduce((t, x) => t + x, 0);
        mix.forEach((w, age) => bins.push({ v, age, codeDay: G.day - age, units0: Math.max(1, Math.round((units * w) / tot)), bought: 0 }));
      } else bins.push({ v, age: Math.floor(r() * G.P.longAgeShare * L), codeDay: G.day, units0: units, bought: 0 });
    });
    m.bins[ing] = bins; m.rnd[ing] = 0.75 + 0.5 * r();
  }
  G.market = m;
}
/** promotion by freshness: fresh goods sell at the full price; below a freshness level a discount applies (sheet Tham số quán: promo) */
export function promoOf(G, F) {
  const lv = Array.isArray(G.P.promoFresh) ? G.P.promoFresh : [G.P.promoFresh];
  const f = Array.isArray(G.P.promoFactor) ? G.P.promoFactor : [G.P.promoFactor];
  let k = 1, tier = -1;
  lv.forEach((x, i) => { if (F < x) { k = f[i]; tier = i; } });
  return { k, tier, label: k < 1 ? `Giảm ${Math.round((1 - k) * 100)} %` : "" };
}
const inCart = (G, ing, i) => G.cart.filter((c) => c.ing === ing && c.row === i).reduce((t, c) => t + c.units, 0);
/** the shelf at an hour: one row per pack size and production lot, with its lot code, price, promotion, units left, use-by date and freshness.
 *  Lots past their use-by date or spoiled are taken off the shelf. */
export function stall(G, ing, hour = G.hour) {
  const d = G.data.dm[ing], m = G.market;
  if (!d || isWaterCat(d) || !m.bins[ing]) return null;
  const open = openNow(G, hour), packs = packsOf(G, ing);
  const f = clamp((hour - G.P.storeOpen) / (G.P.storeClose - G.P.storeOpen), 0, 1);
  const L = labelDays(G, ing);
  const rows = m.bins[ing].map((b, i) => {
    const pk = packs[b.v];
    const pref = Math.pow(G.P.olderPref, b.age); // other shoppers take the newest lots first
    const remFrac = clamp(1 - G.P.sellThrough * Math.pow(f, G.P.sellShape) * m.rnd[ing] * pref, 0, 1);
    const left = open ? Math.max(0, Math.floor(b.units0 * remFrac + 1e-9) - b.bought - inCart(G, ing, i)) : 0;
    const nsx = G.day - b.age, hsd = nsx + pk.labelDays, hsdLeft = hsd - G.day;
    const A = (b.age + Math.max(0, hour - G.P.storeOpen) / 24) / shelfDays(G, ing, pk.label);
    const F = freshOf(G, { kind: "raw", ing, A, everFrozen: false });
    const pr = promoOf(G, F);
    const base = d.priceG * pk.g * Math.exp(m.x[ing]);
    return { i, v: b.v, pack: pk, age: b.age, nsx, hsd, hsdLeft, code: lotCode(G, ing, b.codeDay), left, base, price: Math.round(base * pr.k), promo: pr, A, fresh: F };
  }).filter((r) => r.hsdLeft >= 0 && r.fresh >= G.data.P.thrK);
  return { ing, cat: d.sheet, sub: d.sub, item: d.code, packs, base: d.priceG * Math.exp(m.x[ing]), change: Math.exp(m.x[ing]) - 1,
    rows, left: rows.reduce((t, r) => t + r.left, 0), open, label: labelZone(G, ing) };
}
// ---------- cart
export const cartTotal = (G) => G.cart.reduce((t, c) => t + c.price * c.units, 0);
/** put units of one shelf row in the cart; refused when the cart would cost more than the cash in hand */
export function addToCart(G, ing, row, units = 1) {
  if (G.where !== "market") throw new Error("Chưa tới siêu thị.");
  if (!openNow(G)) throw new Error("Siêu thị đã đóng cửa.");
  units = Math.round(units);
  if (units < 1) throw new Error("Chọn ít nhất 1 gói.");
  const s = stall(G, ing); const r = s?.rows.find((x) => x.i === row);
  if (!r) throw new Error(`Không còn lô này trên kệ.`);
  if (units > r.left) throw new Error(r.left ? `Kệ chỉ còn ${r.left} ${UNIT1[r.pack.unit1]} ${ing} lô ${r.code}.` : `${ing} lô ${r.code} đã hết.`);
  const add = r.price * units, tot = cartTotal(G);
  if (tot + add > G.cash) throw new Error(`Không đủ tiền: giỏ đang ${fmtN(tot)}, thêm ${fmtN(add)} thành ${fmtN(tot + add)}, chỉ có ${fmtN(G.cash)}.`);
  const c = G.cart.find((x) => x.ing === ing && x.row === row);
  if (c) c.units += units;
  else G.cart.push({ ing, row, units, price: r.price, base: r.base, promo: r.promo.label, code: r.code, pack: r.pack, nsx: r.nsx, hsd: r.hsd, A: r.A, codeDay: G.market.bins[ing][row].codeDay });
  return G.cart;
}
export function removeFromCart(G, idx, units = Infinity) {
  const c = G.cart[idx]; if (!c) return;
  c.units -= Math.min(units, c.units);
  if (c.units <= 0) G.cart.splice(idx, 1);
}
/** pay: every unit in the cart becomes a package with its own code in the shopping bag */
export function checkout(G) {
  if (!G.cart.length) throw new Error("Giỏ hàng trống.");
  const tot = cartTotal(G);
  if (tot > G.cash) throw new Error(`Không đủ tiền: cần ${fmtN(tot)}, chỉ có ${fmtN(G.cash)}.`);
  const out = [];
  for (const c of G.cart) {
    G.market.bins[c.ing][c.row].bought += c.units;
    for (let k = 0; k < c.units; k++) out.push(addLot(G, { ing: c.ing, pack: c.pack, cost: c.price, zone: "tui", nsx: c.nsx, codeDay: c.codeDay, A: c.A }));
  }
  G.cash -= tot; G.stats.spend += tot;
  say(G, `Thanh toán ${G.cart.length} dòng hàng (${out.length} gói): ${fmtN(tot)}.`);
  G.cart = [];
  return out;
}
/** put in the cart enough packs to cover grams: freshest lots first, big packs while far from the need, then the smallest pack that covers the rest */
export function cartFor(G, ing, grams) {
  let need = grams, n = 0;
  while (need > 0.5) {
    const s = stall(G, ing); const rows = s.rows.filter((r) => r.left > 0).sort((a, b) => a.age - b.age || b.pack.g - a.pack.g);
    if (!rows.length) break;
    const fit = rows.filter((r) => r.pack.g >= need).sort((a, b) => a.age - b.age || a.pack.g - b.pack.g)[0];
    const r = fit || rows[0];
    addToCart(G, ing, r.i, 1); need -= r.pack.g; n++;
  }
  return n;
}
/** shortcuts used by tests: add to cart and pay at once */
export function buy(G, ing, units, row = null) {
  const s = stall(G, ing); if (!s) throw new Error(`Siêu thị không bán ${ing}.`);
  const r = row === null ? s.rows.find((x) => x.left > 0) : s.rows.find((x) => x.i === row);
  if (!r) throw new Error(`${ing} đã hết hàng.`);
  addToCart(G, ing, r.i, units); return checkout(G);
}
export function buyFresh(G, ing, grams) { cartFor(G, ing, grams); return checkout(G); }

// ---------------------------------------------------------------- cupboards
export function store(G, lotId, zone) {
  const lot = G.lots.find((l) => l.id === lotId); if (!lot) throw new Error("Không thấy gói hàng.");
  if (G.where !== "home") throw new Error("Về nhà rồi mới cất được.");
  if (!ZONES[zone] || zone === "tui") throw new Error("Chọn chỗ cất.");
  if (lot.zone === zone) return;
  if (zone === "nuoc" && !(lot.ice > 0)) throw new Error("Chỉ ngâm nước để rã đông đồ đang đông.");
  const cap = zoneCap(G, zone);
  if (zoneUse(G, zone) + volumeL(G, lot) > cap + 1e-9) throw new Error(`${ZONES[zone]} không đủ chỗ: còn ${fmtN(cap - zoneUse(G, zone), 1)} lít, gói này cần ${fmtN(volumeL(G, lot), 1)} lít.`);
  if (lot.kind === "dish" && zone === "dong") lot.frozen = true;
  // back into the cold: the danger-zone count stops (USDA counts total time out; it does not reset)
  lot.zone = zone;
}
export function storeMany(G, ids, zone) { let n = 0; for (const id of ids) { store(G, id, zone); n++; } if (n) say(G, `Cất ${n} gói vào ${ZONES[zone]}.`); return n; }
/** what a careful cook does with the counter: perishables in the fridge (freezer if full), the rest in the dry cupboard */
export function autoStore(G) {
  const res = [];
  for (const lot of G.lots.filter((l) => l.zone === "ngoai" && l.kind === "raw")) {
    const want = labelZone(G, lot.ing);
    const order = want === "mat" ? ["mat", "dong"] : ["kho", "mat"];
    let ok = false;
    for (const z of order) { try { store(G, lot.id, z); ok = true; break; } catch { /* full, try next */ } }
    res.push({ lot: lot.id, ing: lot.ing, zone: lot.zone, ok });
  }
  if (res.length) say(G, `Cất tự động ${res.filter((r) => r.ok).length}/${res.length} gói.`);
  return res;
}
/** USDA microwave thawing: fast, edges start to cook, must be cooked right away */
export function thawMicrowave(G, lotId) {
  const lot = G.lots.find((l) => l.id === lotId); if (!lot || !(lot.ice > 0)) throw new Error("Gói này không đông.");
  if (G.where !== "home") throw new Error("Về nhà rồi mới rã đông được.");
  const min = (G.P.microMinPer500g * lot.grams) / 500 * lot.ice;
  advance(G, G.hour + min / 60);
  lot.ice = 0; lot.freezing = false; lot.Tc = G.P.microEndT; lot.zone = "ngoai"; lot.microLoss = (lot.microLoss || 0) + G.P.microLoss;
  say(G, `Rã đông ${lotName(G, lot)} bằng lò vi sóng (${fmtN(min, 0)} phút).`);
  return min;
}
export function discard(G, lotId, reason = "Bỏ") {
  const i = G.lots.findIndex((l) => l.id === lotId); if (i < 0) return;
  const lot = G.lots[i]; const value = lot.kind === "dish" ? lot.costPortion * lot.portions : lot.unitCostG * lot.grams;
  G.stats.waste += value; G.stats.wasteItems.push({ name: lotName(G, lot), value: Math.round(value), reason, cat: lot.kind === "dish" ? "Món đã nấu" : catOf(G, lot.ing) });
  G.lots.splice(i, 1); say(G, `${reason}: ${lotName(G, lot)} (${fmtN(value)}).`);
}
export const lotName = (G, lot) => (lot.kind === "dish" ? `${lot.portions} phần ${lot.name} (đồ thừa)` : `${lot.ing} ${UNIT1[lot.unit1] || ""} ${lot.q2} ${UNIT2[lot.unit2] || ""}${lot.opened ? ` (còn ${fmtN(left2(lot), 1)} ${UNIT2[lot.unit2]})` : ""} [${lot.code}]`);
/** group packages by ingredient category, in the order of the 14 classes */
export function byCategory(G, lots, order) {
  const out = {};
  for (const l of lots) { const c = l.kind === "dish" ? "Món đã nấu" : catOf(G, l.ing); (out[c] ||= []).push(l); }
  const keys = Object.keys(out).sort((a, b) => ((order || []).indexOf(a) + 1 || 99) - ((order || []).indexOf(b) + 1 || 99));
  return keys.map((k) => ({ cat: k, lots: out[k] }));
}
const usableZone = () => true; // bag items count as "on hand" for the shopping list; cooking only happens at home, where the bag is empty
/** stock on hand by ingredient (every package at home counts, spoiled or not: the cook decides) */
export function stockOf(G, ing) { return G.lots.filter((l) => l.kind === "raw" && l.ing === ing && usableZone(l.zone)).reduce((s, l) => s + l.grams, 0); }

// ---------------------------------------------------------------- kitchen
const freeIng = (G, ing) => isWaterCat(G.data.dm[ing]);
/** order the packages of an ingredient would be used in: first to expire first (FEFO) */
const fefo = (G, ing) => G.lots.filter((l) => l.kind === "raw" && l.ing === ing && usableZone(l.zone)).sort((a, b) => daysLeft(G, a) - daysLeft(G, b));
function refOf(G, dishId) { return ((G._refs ||= {})[dishId] ||= buildRef(G.data, G.cfg, dishId)); }
/** the standard pot of a dish: grams of each ingredient, bowls, the roles that decide how many bowls (core roles) */
export function stdPot(G, dishId) {
  return ((G._std ||= {})[dishId] ||= (() => {
    const sc = G.cfg.scripts[dishId];
    const k = runScript(G.data, G.cfg, sc, { roleOf: roleMapper(G.data, dishId) });
    const serve = sc.find((a) => a[0] === "serve");
    const role = roleMapper(G.data, dishId), core = refOf(G, dishId).core;
    const grams = Object.fromEntries(Object.entries(k.bought).filter(([ing]) => !freeIng(G, ing)));
    return { grams, bowls: serve?.[4] || 10, core: Object.keys(grams).filter((i) => core.has(role(i))), minutes: k.t };
  })());
}
/** whole-piece size (g) of what the cook takes: one chicken, one egg; null for goods measured by weight */
function pieceG(G, ing, use) {
  if (!G.cfg.spec?.[ing]?.countUse) return null;
  const tot = use.reduce((t, u) => t + u.g, 0);
  const one = (lot) => (lot.unit2 !== "g" && lot.unit2 !== "ml" ? lot.g / lot.q2 : PIECE_UNITS.has(lot.unit1) ? lot.g : G.cfg.spec[ing].avgG || lot.g);
  return use.reduce((t, u) => t + u.g * one(u.lot), 0) / Math.max(1e-9, tot);
}
/** primary units that are one whole piece (one chicken, one fish, one fruit) */
const PIECE_UNITS = new Set(["con", "cai", "trai", "qua", "cay", "mieng", "nai", "bo2", "lat", "o"]);
/** pot size range (factor of the standard pot) in which the standard technique keeps ≥ 95 points (sheet Cỡ nồi) */
export const potRange = (G, dishId) => G.P.potRange?.[dishId] || { lo: 0.5, hi: 1.5 };

/** What the cook takes for a dish. The cook chooses packages and grams (pick = { ingredient: { lotId: grams } }); untouched ingredients
 *  default to the standard amount, first to expire first. Bowls follow the amounts: bowls = floor(standard bowls × smallest ratio of a
 *  core ingredient to its standard amount). Too much for one pot: split into several pots (each within the pot range). */
export function planDish(G, dishId, pick = null, script = null) {
  const std = script ? null : stdPot(G, dishId);
  let target;
  if (script) { const k = runScript(G.data, G.cfg, script, { roleOf: roleMapper(G.data, dishId) }); target = Object.fromEntries(Object.entries(k.bought).filter(([ing]) => !freeIng(G, ing))); }
  else target = std.grams;
  const need = Object.entries(target).map(([ing, g]) => {
    const all = fefo(G, ing); const use = [];
    const chosen = pick?.[ing];
    if (chosen && Object.keys(chosen).length) {
      for (const [id, want] of Object.entries(chosen)) { const lot = all.find((l) => l.id === id); if (!lot || !(want > 0)) continue; use.push({ lot, g: Math.min(want, lot.grams) }); }
    } else if (all.length && PIECE_UNITS.has(all[0].unit1) && !script) {
      // whole pieces (a chicken, a fish): as many whole pieces as come closest to the standard amount
      const n = Math.max(1, Math.round(g / all[0].g));
      for (const lot of all.slice(0, n)) use.push({ lot, g: lot.grams });
    } else if (all.length && all[0].unit2 !== "g" && all[0].unit2 !== "ml" && !script) {
      // counted units (eggs): whole units
      const one = all[0].g / all[0].q2; let left = Math.max(1, Math.round(g / one)) * one;
      for (const lot of all) { if (left <= 0.01) break; const take = Math.min(left, lot.grams); left -= take; use.push({ lot, g: take }); }
    } else { let left = g; for (const lot of all) { if (left <= 0.01) break; const take = Math.min(left, lot.grams); left -= take; use.push({ lot, g: take }); } }
    const got = use.reduce((t, u) => t + u.g, 0);
    const Fmix = got > 0 ? use.reduce((t, u) => t + u.g * freshOf(G, u.lot), 0) / got : null;
    const warn = [];
    if (use.some((u) => u.lot.ice > 0.05)) warn.push("đang đông");
    if (use.some((u) => freshOf(G, u.lot) < G.data.P.thrK)) warn.push("hư hỏng");
    if (use.some((u) => unsafe(G, u.lot))) warn.push("để ngoài quá giờ");
    return { ing, cat: catOf(G, ing), std: g, need: g, have: stockOf(G, ing), got, chosenG: got, all, use, Fmix, warn, ratio: got / g, picked: !!(chosen && Object.keys(chosen).length) };
  });
  // script from the Bếp thử: exact amounts, one pot
  if (script) return { script, need, short: need.filter((x) => x.got < x.need - 0.5), pots: 1, estBowls: null, fPot: 1 };
  const short = need.filter((x) => x.got <= 0.5);
  const mass = (k) => need.reduce((t, x) => t + x[k], 0);
  const fPot = mass("got") / Math.max(1e-9, mass("std"));
  const r = potRange(G, dishId);
  const pots = Math.max(1, Math.ceil(fPot / r.hi - 1e-9));
  const coreRows = need.filter((x) => std.core.includes(x.ing));
  const rMin = Math.min(...(coreRows.length ? coreRows : need).map((x) => x.ratio));
  const estBowls = short.length ? 0 : Math.floor(std.bowls * rMin / pots + 1e-9) * pots;
  return { need, short, fPot, pots, potF: fPot / pots, range: r, small: fPot / pots < r.lo, estBowls, stdBowls: std.bowls, coreIngs: std.core };
}
/** the script of one pot: the standard technique, every quantity scaled to what the cook put in (per ingredient), water to the pot size */
function potScript(G, dishId, plan, share) {
  const std = stdPot(G, dishId), sc = scaleScript(G.cfg.scripts[dishId], plan.potF, G.cfg.spec);
  const rows = Object.fromEntries(plan.need.map((x) => [x.ing, x]));
  const takes = {}; for (const a of G.cfg.scripts[dishId]) if (a[0] === "take") takes[a[2]] = (takes[a[2]] || 0) + a[3];
  const bowls = Math.max(1, Math.floor(std.bowls * Math.min(...(std.core.length ? std.core : Object.keys(rows)).map((i) => rows[i]?.ratio ?? 1)) / plan.pots + 1e-9));
  const orig = G.cfg.scripts[dishId];
  return sc.map((b, n) => {
    const a = orig[n], x = rows[a[2]];
    if (a[0] === "take" && x) {
      const g = x.got * share;
      const pg = pieceG(G, a[2], x.use);
      if (pg) { b[3] = Math.max(0.5, Math.round(((g / pg) * a[3]) / takes[a[2]] * 2) / 2); b[5] = pg; }
      else b[3] = +((g * a[3]) / takes[a[2]]).toFixed(2);
    }
    if (a[0] === "season" && x) b[3] = +(a[3] * x.ratio / plan.pots).toFixed(2);
    if (a[0] === "marinate") b[2] = a[2].map(([i, q]) => [i, +(q * (rows[i]?.ratio ?? plan.fPot) / plan.pots).toFixed(2)]);
    if (a[0] === "serve") { b[3] = (a[3] || []).map(([i, q]) => [i, +(q * (rows[i]?.ratio ?? plan.fPot) / plan.pots).toFixed(2)]); b[4] = bowls; }
    return b;
  });
}

/** cook what the cook chose; freshness and starting temperature (frozen or not) go into the kitchen; spoiled food raises the risk.
 *  A day's cooking is limited to what one cook can make (maxPortionsDay). */
export function cookDish(G, dishId, pick = null, script = null) {
  if (G.phase !== "day") throw new Error("Giờ này không nấu được.");
  if (G.where !== "home") throw new Error("Đang ở siêu thị: về nhà rồi mới nấu.");
  const plan = planDish(G, dishId, pick, script);
  if (plan.short.length) throw new Error(script ? "Thiếu nguyên liệu: " + plan.short.map((x) => `${x.ing} cần ${fmtN(x.need)} g, có ${fmtN(x.have)} g`).join("; ")
    : "Chưa lấy: " + plan.short.map((x) => x.ing).join(", ") + " (món theo công thức cần đủ các nguyên liệu; muốn bỏ bớt thì nấu ở Bếp thử, chế độ Bếp tự do).");
  let cost = 0; const freshIng = {}, T0Ing = {}; let okAll = 1;
  for (const { ing, got, use } of plan.need) {
    let wF = 0, wT = 0, wR = 0;
    for (const { lot, g } of use) { wF += g * freshOf(G, lot); wT += g * startT(G, lot); wR += g * lotRisk(G, lot); cost += g * lot.unitCostG; }
    freshIng[ing] = wF / got; T0Ing[ing] = wT / got; okAll *= 1 - wR / got;
  }
  const scripts = script ? [script] : Array.from({ length: plan.pots }, () => potScript(G, dishId, plan, 1 / plan.pots));
  const ref = refOf(G, dishId); let bowls = 0, scoreSum = 0, wSum = 0, minutes = 0; const reasons = [];
  for (const sc of scripts) {
    let k;
    try { k = runScript(G.data, G.cfg, sc, { roleOf: roleMapper(G.data, dishId), freshIng, T0Ing }); }
    catch (e) { throw new Error(`Nồi này nấu theo cách chuẩn không thành (${e.message}). Lượng nguyên liệu lệch nhiều so với công thức: chỉnh lại, hoặc nấu ở Bếp thử, chế độ Bếp tự do.`); }
    for (const [ing, g] of Object.entries(k.bought)) if (freeIng(G, ing)) cost += g * (G.data.dm[ing]?.priceG || 0);
    const j = judge(G.data, G.cfg, dishId, k, k.served, ref);
    const n = j.total > 0 ? j.bowl.bowls : 0;
    bowls += n; scoreSum += j.total * j.bowl.bowls; wSum += j.bowl.bowls; minutes = Math.max(minutes, k.t); reasons.push(...j.reasons);
  }
  const score = wSum ? scoreSum / wSum : 0;
  const cap = G.P.maxPortionsDay ?? Infinity, done = G.stats.portions || 0;
  if (done + bowls > cap) throw new Error(`Một người chỉ nấu được khoảng ${cap} phần một ngày: hôm nay đã nấu ${done} phần, mẻ này ${bowls} phần. Bớt nguyên liệu lại.`);
  // take the food out of its packages
  for (const { use } of plan.need) for (const { lot, g } of use) { lot.grams -= g; lot.opened = true; }
  G.lots = G.lots.filter((l) => l.kind !== "raw" || l.grams > 0.5);
  // every pot takes a burner
  let ready = G.hour;
  for (let p = 0; p < scripts.length; p++) { const bi = G.burners.indexOf(Math.min(...G.burners)); const st = Math.max(G.hour, G.burners[bi]); G.burners[bi] = st + minutes / 60; ready = Math.max(ready, G.burners[bi]); }
  const dish = G.data.dishes.find((d) => d.id === dishId);
  const b = { id: `B${G.nextId++}`, dishId, name: dish.name, portions: bowls, left: bowls, score: bowls ? score : 0, reasons: [...new Set(reasons)], cost: Math.round(cost),
    costPortion: cost / Math.max(1, bowls), start: G.hour, ready, price: defaultPrice(G, dish), freshIng, T0Ing, pots: scripts.length, risk: 1 - okAll, day: G.day, reheated: false,
    used: plan.need.flatMap((x) => x.use.map((u) => ({ ing: x.ing, code: u.lot.code, g: u.g }))) };
  G.stats.portions = done + bowls;
  G.batches.push(b); G.stats.cooked.push({ id: b.id, name: b.name, portions: b.portions, score: b.score, cost: b.cost, risk: b.risk });
  say(G, `Nấu ${dish.name}${scripts.length > 1 ? ` (${scripts.length} nồi)` : ""}: ${b.portions} phần, ${fmtN(b.score, 1)} điểm, xong lúc ${fmtH(ready)}${b.risk > 0.005 ? `, rủi ro người ăn ${fmtN(b.risk * 100, 0)} %` : ""}.`);
  return b;
}
/** default selling price: what regulars pay at a real shop (giá khách quen), else the market price */
export const defaultPrice = (G, dish) => (dish.ref > 0 ? dish.ref : dish.market);
/** heat up leftovers so they can be sold again (USDA: reheat to 74 °C); quality drops a little; spoiled or abused leftovers keep their risk */
export function reheat(G, lotId) {
  const lot = G.lots.find((l) => l.id === lotId && l.kind === "dish"); if (!lot) throw new Error("Không thấy món thừa.");
  const score = Math.max(0, lot.score - G.P.reheatLoss - (lot.frozen ? G.P.frozenDishLoss : 0) - (lot.A >= 1 ? G.P.spoiledDishLoss : 0));
  const risk = 1 - (1 - (lot.risk || 0)) * (1 - lotRisk(G, lot));
  const b = { id: `B${G.nextId++}`, dishId: lot.dishId, name: lot.name, portions: lot.portions, left: lot.portions, score, grade: "", reasons: [], cost: 0,
    costPortion: lot.costPortion, start: G.hour, ready: G.hour + 0.25, price: defaultPrice(G, G.data.dishes.find((d) => d.id === lot.dishId)), day: G.day, reheated: true, risk };
  G.batches.push(b); G.lots = G.lots.filter((l) => l !== lot); say(G, `Hâm nóng ${lot.portions} phần ${lot.name} thừa (${fmtN(score, 1)} điểm).`);
  return b;
}

// ---------------------------------------------------------------- night selling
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
function attract(G, dish, score, price) {
  const P = G.data.P;
  const wtp = dish.ref * (P.wtp0 + ((P.wtp1 - P.wtp0) * score) / 100);
  const ps = wtp <= 0 ? 0 : clamp((P.RMAX - price / wtp) / (P.RMAX - P.RMIN), 0, 1);
  const a = Math.pow(score / 100, P.WT / (P.WT + P.WP)) * Math.pow(ps, P.WP / (P.WT + P.WP));
  return { a, wtp };
}
/** a batch keeps its score through the night: the cook keeps it hot (reheats, or brings the stove to the stall) */
export function scoreAt(G, b) { return b.score; }
export function setPrice(G, batchId, price) { const b = G.batches.find((x) => x.id === batchId); if (b) b.price = Math.max(G.data.P.STEP, Math.round(price / G.data.P.STEP) * G.data.P.STEP); }

/** Simulate the night customer by customer: arrivals by hour (Poisson), choice by utility, one cook serving in turn, patience, illness, reputation. */
export function runNight(G) {
  if (G.phase !== "day") throw new Error("Đã bán xong đêm nay.");
  if (G.where !== "home") throw new Error("Về nhà rồi mới mở quán.");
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
  const S = G.P.sick || {};
  for (const c of arrivals) {
    G.stats.customers[c.type]++;
    const C = G.P[c.type];
    const menu = G.batches.filter((b) => b.ready <= c.t && b.score > 0);
    const purse = Math.exp((G.P.wtpSigma ?? 0) * gauss(r));
    const opts = menu.map((b) => {
      const d = dishOf(b), sc = scoreAt(G, b, c.t), { a, wtp } = attract(G, d, sc, b.price);
      let u = b.price <= wtp * purse ? a * preference(G, c.type, d) : 0;
      if (u <= 0) return { u: 0 };
      if (d.needBase && !baseBatch(c.t)) u *= G.P.noBaseFactor;
      return { b, d, u, sc, wtp, avail: b.left > 0 };
    }).filter((o) => o.u > 0);
    const u0 = C.outside ?? 0.3;
    const w = opts.map((o) => Math.pow(o.u, G.P.choiceExp));
    const W = w.reduce((s, x) => s + x, 0) + Math.pow(u0, G.P.choiceExp);
    let x = r() * W, pick = null;
    for (let i = 0; i < opts.length; i++) { x -= w[i]; if (x <= 0) { pick = opts[i]; break; } }
    if (!pick) { G.stats.notInterested[c.type]++; events.push({ ...c, what: "Không gọi món" }); continue; }
    if (!pick.avail) { G.stats.leftNoDish[c.type]++; G.rep[c.type] = clamp(G.rep[c.type] - G.P.repNoDish, G.P.repMin, G.P.repMax); events.push({ ...c, what: `Muốn ${pick.d.name} nhưng hết` }); continue; }
    const items = [pick];
    if (pick.d.needBase) { const bb = baseBatch(c.t); if (bb) items.push({ b: bb, d: dishOf(bb), sc: scoreAt(G, bb, c.t), u: 1 }); }
    if (c.type === "nguoi" && r() < (C.sideProb ?? 0)) {
      const side = opts.filter((o) => o.avail && o.b !== pick.b && ["Canh", "Rau", "Món kèm đạm"].includes(o.d.meal)).sort((a, b) => b.u - a.u)[0];
      if (side) items.push(side);
    }
    const service = items.reduce((s, o) => s + Math.max(G.P.minServeMin, o.d.assembly || G.P.minServeMin), 0) / 60;
    const start = Math.max(c.t, serverFree), waitMin = (start - c.t) * 60;
    if (waitMin > C.patience) { G.stats.leftWait[c.type]++; G.rep[c.type] = clamp(G.rep[c.type] - G.P.repWait, G.P.repMin, G.P.repMax); events.push({ ...c, what: `Bỏ về sau ${Math.round(waitMin)} phút chờ` }); continue; }
    if (start + service > close) { G.stats.leftWait[c.type]++; events.push({ ...c, what: "Tới lúc đóng quán" }); continue; }
    serverFree = start + service;
    let pay = 0, sat = 0, pOk = 1;
    for (const o of items) {
      if (o.b.left <= 0) continue;
      o.b.left--; pay += o.b.price; G.stats.sold[o.b.id] = (G.stats.sold[o.b.id] || 0) + 1;
      G.stats.cogs += o.b.costPortion; pOk *= 1 - (o.b.risk || 0);
      const wtp = attract(G, o.d, o.sc, o.b.price).wtp;
      sat += clamp((o.sc / 100) * Math.sqrt(wtp / o.b.price), 0, 1.3) / items.length;
    }
    const sick = r() < 1 - pOk;
    let what = `Ăn ${items.map((o) => o.d.name).join(" + ")}`;
    if (sick) {
      G.stats.sick[c.type]++; sat = 0;
      G.rep[c.type] = clamp(G.rep[c.type] - (c.type === "ma" ? S.repMa : S.repNguoi), G.P.repMin, G.P.repMax);
      if (c.type === "nguoi" && S.refund) { G.stats.refund += pay; pay = 0; }
      what += c.type === "ma" ? ", sau đó ma bị trúng độc âm, oán quán" : ", sau đó đau bụng, đòi lại tiền";
    }
    if (c.type === "ma") { G.amTe += pay; G.stats.amTe += pay; } else { G.cash += pay; G.stats.revenue += pay; }
    G.stats.served[c.type]++;
    if (!sick) G.rep[c.type] = clamp(G.rep[c.type] + G.P.repK * (sat - G.P.repSatRef), G.P.repMin, G.P.repMax);
    events.push({ ...c, what, pay, wait: Math.round(waitMin), sat: +sat.toFixed(2), sick });
  }
  G.stats.events = events;
  advance(G, close); G.phase = "close";
  say(G, `Đóng quán lúc ${fmtH(close)}: phục vụ ${G.stats.served.nguoi} khách người, ${G.stats.served.ma} khách ma${G.stats.sick.nguoi + G.stats.sick.ma ? `, ${G.stats.sick.nguoi + G.stats.sick.ma} khách bị ngộ độc` : ""}.`);
  return events;
}

// ---------------------------------------------------------------- closing and summary
/** leftovers go to the fridge, the freezer or the bin; nothing raw is thrown away automatically (the cook decides) */
export function closeShop(G, keep = {}) {
  if (G.phase !== "close") throw new Error("Chưa đóng quán.");
  for (const b of G.batches) {
    if (b.left <= 0) continue;
    const zone = keep[b.id] ?? (b.reheated ? "bo" : "mat");
    const value = b.left * b.costPortion;
    if (zone === "bo") { G.stats.waste += value; G.stats.wasteItems.push({ name: `${b.left} phần ${b.name}`, value: Math.round(value), reason: "Bỏ món thừa", cat: "Món đã nấu" }); continue; }
    const lot = { id: `L${G.nextId++}`, kind: "dish", dishId: b.dishId, name: b.name, portions: b.left, score: b.score, costPortion: b.costPortion, zone, A: 0, frozen: zone === "dong",
      outH: 0, risk: b.risk || 0, code: `MON-${dateOf(G, G.day).replaceAll("/", "")}-${String(G.nextId).padStart(4, "0")}`, nsx: G.day, hsd: G.day + Math.floor(dishShelf(G, zone)) };
    if (zoneUse(G, zone) + volumeL(G, lot) > zoneCap(G, zone)) { G.stats.waste += value; G.stats.wasteItems.push({ name: `${b.left} phần ${b.name}`, value: Math.round(value), reason: "Tủ đầy, bỏ", cat: "Món đã nấu" }); continue; }
    G.lots.push(lot);
  }
  G.batches = [];
  const s = G.stats;
  s.invValue = Math.round(G.lots.reduce((t, l) => t + (l.kind === "dish" ? l.costPortion * l.portions : l.unitCostG * l.grams), 0));
  s.spoiled = G.lots.filter((l) => l.kind === "raw" && freshOf(G, l) < G.data.P.thrK).length;
  s.profit = Math.round(s.revenue - s.cogs - s.waste);
  s.cashEnd = G.cash; s.repEnd = { ...G.rep };
  G.days.push(JSON.parse(JSON.stringify({ ...s, events: undefined })));
  G.phase = "summary";
  return s;
}
/** sleep: the night passes (every package ages one more day where it is), then a new day starts at the wake-up hour */
export function nextDay(G) {
  if (G.phase !== "summary") throw new Error("Tổng kết ngày trước đã.");
  advance(G, 24 + G.P.wakeHour); G.day++; G.hour = G.P.wakeHour; G.phase = "day"; G.where = "home";
  startDay(G); say(G, `Ngày ${G.day} (${dateOf(G, G.day)}).`);
}

// ---------------------------------------------------------------- save / load
export function saveGame(G) { const { data, cfg, _refs, _std, ...rest } = G; return JSON.stringify(rest); }
export function loadGame(data, cfg, P, json) {
  const G = JSON.parse(json);
  if (G.v !== VERSION) throw new Error("Tệp tiến trình của bản cũ, không dùng được với bản này.");
  return Object.assign(G, { data, cfg, P });
}

// ---------------------------------------------------------------- formatting
export const fmtN = (x, d = 0) => Number(x).toLocaleString("vi-VN", { maximumFractionDigits: d });
export const fmtH = (h) => { const hh = Math.floor(h) % 24, mm = Math.round((h - Math.floor(h)) * 60); return `${String(mm === 60 ? (hh + 1) % 24 : hh).padStart(2, "0")}:${String(mm === 60 ? 0 : mm).padStart(2, "0")}`; };
