import { toISTParts } from '../../../shared/utils/time';

/* =====================================================================
   Parcel "Estimated Time" — how long until a parcel order is ready.

   1. WHAT THE KITCHENS DO (learned from the timing log, item_timeline)
      Every served dish gives "sent -> served" = lead time (cooking + any waiting before it).
      The QUICK end of those times (25th percentile, outliers trimmed) is taken as the dish's
      cooking time. Few samples are pulled towards a broader value, step by step:
            dish + portion  ->  dish  ->  kitchen + category  ->  kitchen  ->  all dishes  ->  10 min
      With enough data the kitchen also learns
        - how much longer each extra plate in one batch takes (default +15 % a plate)
        - which hours run slower or faster than usual (lunch / dinner rush)

   2. THE KITCHEN QUEUE RIGHT NOW
      Every kitchen works on its own, at the same time as the others. A kitchen has N cooks
      (Kitchen settings -> "Cooks working at the same time"; a Chinese kitchen defaults to ONE
      cook = strictly one dish after the other, the others to two). Waiting dishes are cooked
      oldest first (that is also how urgency builds up). A dish that has waited a while is assumed
      to be on the stove already and only its remaining time counts.
      The parcel's own dishes only share a pan with the SAME dish when that batch has not started
      and stays small — batching is a small bonus, never the plan.

   3. PACKING + CORRECTION FROM PAST PARCELS
      Every parcel token stores what was promised. "token sent -> its last dish served" is the
      real time (never the bill clear time). Each past parcel counts ONCE. The correction factor
      comes from the past parcels most like this one (same dishes, quantities, portions, kitchens),
      falls back to parcels from the same kitchens, then all parcels, and needs several parcels
      before it moves far from 1. It leans slightly to the slow side, so promises are realistic.
   ===================================================================== */

export const DEFAULT_COOK_MIN = 10;
const MIN_COOK = 2;
const MAX_COOK = 45;
const PACK_MIN = 2;
const STARTED_SHARE = 0.35;   // a batch older than 35 % of its cooking time is assumed started
const MAX_JOIN = 3;           // at most this many plates in one shared pan
const MIN_SAMPLES = 3;
const SHRINK = 3;             // "virtual samples" of the broader value when few real ones exist
const DEFAULT_PER_PLATE = 0.15;
const REALISTIC_Q = 0.6;      // correction quantile (slightly on the slow side of the middle)
const IST_HOUR = (iso) => { try { return toISTParts(iso).hour; } catch { return null; } };

const dishKeyOf = (name, category) => `${name}||${category || ''}`;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const minutesBetween = (a, b) => (Date.parse(b) - Date.parse(a)) / 60000;

function percentile(list, p) {
    if (!list.length) return null;
    const v = [...list].sort((a, b) => a - b);
    const i = (v.length - 1) * p;
    const lo = Math.floor(i), hi = Math.ceil(i);
    return v[lo] + (v[hi] - v[lo]) * (i - lo);
}
const median = (list) => percentile(list, 0.5);

// drop values far above the rest (a Serve tap forgotten for a while) once there is enough data
function trimHigh(list) {
    if (list.length < 5) return list;
    const q1 = percentile(list, 0.25), q3 = percentile(list, 0.75);
    const cap = q3 + 1.5 * (q3 - q1);
    return list.filter(x => x <= cap);
}

// weighted quantile of { v, w }[]
function wQuantile(items, p) {
    const list = items.filter(x => x.w > 0).sort((a, b) => a.v - b.v);
    const total = list.reduce((s, x) => s + x.w, 0);
    if (!total) return null;
    let acc = 0;
    for (const x of list) { acc += x.w; if (acc >= total * p) return x.v; }
    return list[list.length - 1].v;
}
const effectiveN = (items) => {
    const s = items.reduce((a, x) => a + x.w, 0);
    const s2 = items.reduce((a, x) => a + x.w * x.w, 0);
    return s2 > 0 ? (s * s) / s2 : 0;
};
// pull `value` (seen n times) towards `prior`
const shrink = (value, n, prior, k = SHRINK) => (value == null || !n ? prior : (n * value + k * prior) / (n + k));

// one cook unless set: a Chinese kitchen works one wok, the others default to two
export function cooksOf(kitchen) {
    const set = Number(kitchen?.kdsConfig?.etaCooks);
    if (set >= 1) return Math.min(6, Math.round(set));
    return /chinese|chines|chiness/i.test(kitchen?.name || '') ? 1 : 2;
}
export const defaultCooksOf = (kitchen) => (/chinese|chines|chiness/i.test(kitchen?.name || '') ? 1 : 2);

/* ---------- past parcels: one record per parcel token ----------
   rows: item_timeline rows. A parcel counts only when all its dishes were served and its rows
   agree on the promised minutes (otherwise the record is not trusted). */
export function parcelOutcomes(rows) {
    const m = new Map();
    (rows || []).forEach(r => {
        if (!r.is_parcel || !r.token_no || !r.sent_at) return;
        const k = `${r.bill_id}|${r.token_no}`;
        if (!m.has(k)) m.set(k, { key: k, token: r.token_no, table: r.table_number, rows: [] });
        m.get(k).rows.push(r);
    });
    const out = [];
    m.forEach(p => {
        const rs = p.rows;
        if (rs.some(r => !r.served_at)) return;              // something never marked served
        const agreed = (field) => {
            const vals = rs.map(r => Number(r[field])).filter(v => v > 0);
            if (!vals.length) return null;
            const counts = new Map();
            vals.forEach(v => counts.set(v, (counts.get(v) || 0) + 1));
            const [best, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
            return n >= Math.ceil(rs.length * 2 / 3) ? best : undefined; // undefined = rows disagree
        };
        const eta = agreed('eta_minutes');
        if (!(eta > 0)) return;
        const base = agreed('eta_base_minutes');
        const sent = Math.min(...rs.map(r => Date.parse(r.sent_at)));   // the token's first send
        const done = Math.max(...rs.map(r => Date.parse(r.served_at)));
        const actual = (done - sent) / 60000;
        if (!(actual > 0 && actual <= 180)) return;
        const dishes = new Map();
        const portions = new Set();
        const kitchens = new Set();
        let qty = 0;
        rs.forEach(r => {
            const dk = dishKeyOf(r.item_name, r.category);
            dishes.set(dk, (dishes.get(dk) || 0) + (r.qty || 1));
            if (r.portion) portions.add(r.portion);
            if (r.kitchen_id) kitchens.add(r.kitchen_id);
            qty += r.qty || 1;
        });
        out.push({
            key: p.key, token: p.token, table: p.table, sentAt: sent, eta, base: base > 0 ? base : null,
            actual, diff: actual - eta, dishes, portions, kitchens, qty, dishCount: rs.length, rows: rs,
        });
    });
    return out.sort((a, b) => b.sentAt - a.sentAt);
}

/* ---------- per bill: what was promised and how long each parcel token really took ----------
   -> Map billId -> [{ token, eta, actual, done }] (done = every dish of the token was served;
   actual = token sent -> its last dish served, in minutes) */
export function parcelTimesByBill(rows) {
    const tokens = new Map();
    (rows || []).forEach(r => {
        if (!r.is_parcel || !r.token_no || !r.sent_at) return;
        const k = `${r.bill_id}|${r.token_no}`;
        if (!tokens.has(k)) tokens.set(k, { bill: r.bill_id, token: r.token_no, rows: [] });
        tokens.get(k).rows.push(r);
    });
    const out = new Map();
    tokens.forEach(t => {
        const etas = t.rows.map(r => Number(r.eta_minutes)).filter(v => v > 0);
        const counts = new Map();
        etas.forEach(v => counts.set(v, (counts.get(v) || 0) + 1));
        const eta = etas.length ? [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0] : null;
        const done = t.rows.every(r => r.served_at);
        const sent = Math.min(...t.rows.map(r => Date.parse(r.sent_at)));
        const last = Math.max(...t.rows.filter(r => r.served_at).map(r => Date.parse(r.served_at)));
        const actual = done && last > sent ? Math.round((last - sent) / 60000) : null;
        if (!out.has(t.bill)) out.set(t.bill, []);
        out.get(t.bill).push({ token: t.token, eta, actual, done });
    });
    out.forEach(list => list.sort((a, b) => a.token.localeCompare(b.token)));
    return out;
}

/* ---------- 1. learning ---------- */
export function buildEtaStats(rows, now = Date.now()) {
    const samples = [];
    (rows || []).forEach(r => {
        if (!r.sent_at || !r.served_at) return;
        const m = minutesBetween(r.sent_at, r.served_at);
        if (!(m >= 0.5 && m <= 120)) return; // instant or forgotten Serve taps are ignored
        samples.push({
            m,
            dish: dishKeyOf(r.item_name, r.category),
            dishPortion: `${dishKeyOf(r.item_name, r.category)}||${r.portion || ''}`,
            kitchen: r.kitchen_id || '',
            kcat: `${r.kitchen_id || ''}||${r.category || ''}`,
            qty: Math.max(1, Number(r.qty) || 1),
            hour: IST_HOUR(r.sent_at),
        });
    });

    // a) extra time per extra plate in one batch, per kitchen: compare a dish's multi-plate lines
    //    with its single-plate lines
    const singles = new Map();
    samples.forEach(s => { if (s.qty === 1) { if (!singles.has(s.dish)) singles.set(s.dish, []); singles.get(s.dish).push(s.m); } });
    const singleMed = new Map([...singles].filter(([, l]) => l.length >= 2).map(([k, l]) => [k, median(l)]));
    const incByKitchen = new Map();
    const incAll = [];
    samples.forEach(s => {
        const one = singleMed.get(s.dish);
        if (s.qty < 2 || !one) return;
        const inc = (s.m / one - 1) / (Math.min(s.qty, 8) - 1);
        if (!incByKitchen.has(s.kitchen)) incByKitchen.set(s.kitchen, []);
        incByKitchen.get(s.kitchen).push(inc);
        incAll.push(inc);
    });
    const incGlobal = incAll.length >= 6 ? clamp(median(incAll), 0.05, 0.35) : DEFAULT_PER_PLATE;
    const perPlate = new Map();
    incByKitchen.forEach((l, k) => perPlate.set(k, l.length >= 6 ? clamp(shrink(median(l), l.length, incGlobal, 6), 0.05, 0.35) : incGlobal));
    const plateFactor = (kitchen, qty) => 1 + (perPlate.get(kitchen) ?? incGlobal) * (Math.min(qty, 8) - 1);

    // b) one-plate equivalent of each sample
    samples.forEach(s => { s.n = s.m / plateFactor(s.kitchen, s.qty); });

    // c) cooking time per level (quick end of the lead times), each level pulled to the next broader one
    const group = (field) => {
        const g = new Map();
        samples.forEach(s => { if (!g.has(s[field])) g.set(s[field], []); g.get(s[field]).push(s.n); });
        return g;
    };
    const quick = (list) => percentile(trimHigh(list), 0.25);
    const allQuick = samples.length >= MIN_SAMPLES ? quick(samples.map(s => s.n)) : null;
    const global = clamp(shrink(allQuick, samples.length, DEFAULT_COOK_MIN), MIN_COOK, MAX_COOK);
    const level = (field, priorOf) => {
        const out = new Map();
        group(field).forEach((list, key) => out.set(key, { cook: clamp(shrink(quick(list), list.length, priorOf(key)), MIN_COOK, MAX_COOK), n: list.length }));
        return out;
    };
    const kitchenLvl = level('kitchen', () => global);
    const kcatLvl = level('kcat', (k) => kitchenLvl.get(k.split('||')[0])?.cook ?? global);
    // the dish level needs to know its kitchen/category: take them from its samples
    const dishHome = new Map();
    samples.forEach(s => { if (!dishHome.has(s.dish)) dishHome.set(s.dish, s); });
    const dishLvl = level('dish', (k) => { const h = dishHome.get(k); return kcatLvl.get(h?.kcat)?.cook ?? kitchenLvl.get(h?.kitchen)?.cook ?? global; });
    const portionLvl = level('dishPortion', (k) => dishLvl.get(k.split('||').slice(0, 2).join('||'))?.cook ?? global);

    // d) busy / quiet hours per kitchen: how lead times at that hour compare with the usual
    const hourly = new Map();
    samples.forEach(s => {
        if (s.hour == null) return;
        const usual = dishLvl.get(s.dish)?.cook;
        if (!usual) return;
        const k = s.kitchen;
        if (!hourly.has(k)) hourly.set(k, Array.from({ length: 24 }, () => []));
        hourly.get(k)[s.hour].push(s.n / usual);
    });
    const kitchenRatio = new Map();
    hourly.forEach((hours, k) => kitchenRatio.set(k, median(hours.flat()) || 1));
    const hourFactor = (kitchen, hour) => {
        const hours = hourly.get(kitchen);
        if (!hours || hour == null) return 1;
        const near = [...hours[(hour + 23) % 24], ...hours[hour], ...hours[(hour + 1) % 24]];
        if (near.length < 8) return 1;
        return clamp(median(near) / (kitchenRatio.get(kitchen) || 1), 0.85, 1.35);
    };

    const outcomes = parcelOutcomes(rows).filter(o => now - o.sentAt < 45 * 86400000);

    return {
        global, kitchenLvl, kcatLvl, dishLvl, portionLvl, perPlate, incGlobal, hourFactor,
        outcomes, samples: samples.length, parcelsCompared: outcomes.length,
    };
}

export const EMPTY_ETA_STATS = buildEtaStats([]);

// one plate of a dish, in minutes, at this hour
function cookMinutes(stats, { name, category, portion, kitchenId }, hour) {
    const dk = dishKeyOf(name, category);
    const base = stats.portionLvl.get(`${dk}||${portion || ''}`)?.cook
        ?? stats.dishLvl.get(dk)?.cook
        ?? stats.kcatLvl.get(`${kitchenId || ''}||${category || ''}`)?.cook
        ?? stats.kitchenLvl.get(kitchenId || '')?.cook
        ?? stats.global ?? DEFAULT_COOK_MIN;
    return base * stats.hourFactor(kitchenId || '', hour);
}
const batchMinutes = (stats, kitchenId, cook, qty) =>
    cook * (1 + (stats.perPlate.get(kitchenId || '') ?? stats.incGlobal ?? DEFAULT_PER_PLATE) * (Math.min(qty, 8) - 1));

/* ---------- 3. correction from similar past parcels ---------- */
function similarity(a, b) {
    let mn = 0, mx = 0;
    new Set([...a.dishes.keys(), ...b.dishes.keys()]).forEach(k => {
        const x = a.dishes.get(k) || 0, y = b.dishes.get(k) || 0;
        mn += Math.min(x, y); mx += Math.max(x, y);
    });
    const dish = mx ? mn / mx : 0;
    const jac = (s, t) => { if (!s.size && !t.size) return 1; let i = 0; s.forEach(x => { if (t.has(x)) i += 1; }); return i / (s.size + t.size - i); };
    const qty = Math.max(0, 1 - Math.abs(Math.log(a.qty / b.qty)) / Math.log(4));
    return 0.45 * dish + 0.2 * jac(a.kitchens, b.kitchens) + 0.2 * qty + 0.15 * jac(a.portions, b.portions);
}

export function correctionFor(stats, parcel, now = Date.now()) {
    const list = (stats.outcomes || []).map(o => {
        const ref = o.base || o.eta;              // older parcels have only the promised minutes
        const r = Math.log(o.actual / ref);
        if (!Number.isFinite(r) || Math.abs(r) > Math.log(3)) return null; // nonsense record
        const recency = Math.exp(-(now - o.sentAt) / (21 * 86400000));
        return { o, v: r, recency, trust: o.base ? 1 : 0.5 };
    }).filter(Boolean);
    if (!list.length) return { factor: 1, basis: 0 };

    const level = (items) => ({ q: wQuantile(items, REALISTIC_Q), n: effectiveN(items) });
    const all = level(list.map(x => ({ v: x.v, w: x.recency * x.trust })));
    const sameKitchens = level(list
        .filter(x => x.o.kitchens.size === parcel.kitchens.size && [...parcel.kitchens].every(k => x.o.kitchens.has(k)))
        .map(x => ({ v: x.v, w: x.recency * x.trust })));
    const similar = level(list.map(x => {
        const s = similarity(parcel, x.o);
        return { v: x.v, w: s >= 0.25 ? s * s * x.recency * x.trust : 0 };
    }));

    const g = shrink(all.q, all.n, 0, 5);
    const k = shrink(sameKitchens.q, sameKitchens.n, g, 4);
    const r = shrink(similar.q, similar.n, k, 3);
    return { factor: clamp(Math.exp(r), 0.85, 1.6), basis: Math.round(similar.n * 10) / 10 };
}

/* ---------- 2. the estimate ----------
   parcelLines : the parcel's dishes still to cook [{ name, category, portion, qty, kitchenId, since? }]
                 since = when the dish reached the kitchen (already-sent dishes); default now
   tokens      : live tokens of the branch (every table / parcel)
   excludeTokenIds : tokens whose dishes ARE this parcel (not counted twice)
   kitchens    : kitchen rows (for the number of cooks)
   -> { minutes, readyAt, base } or null when nothing needs cooking
      minutes = rounded minutes to tell the customer, base = raw model minutes (before correction) */
export function estimateParcel({ parcelLines, tokens, now = Date.now(), stats = EMPTY_ETA_STATS, excludeTokenIds = [], kitchens = [] }) {
    const mine = (parcelLines || []).filter(l => l.kitchenId && l.qty > 0);
    if (!mine.length) return null;
    const skip = new Set(excludeTokenIds);
    const hour = IST_HOUR(new Date(now).toISOString());
    const cooks = new Map((kitchens || []).map(k => [k.id, cooksOf(k)]));

    // the live queue, per kitchen: one batch per dish+portion of a table/parcel order
    const queues = new Map();
    const queueOf = (kid) => { if (!queues.has(kid)) queues.set(kid, []); return queues.get(kid); };
    (tokens || []).forEach(tk => {
        if (tk.status !== 'active' || skip.has(tk.id)) return;
        (tk.items || []).forEach(it => {
            if (it.removed || it.served || !it.kitchenId || !(it.qty > 0)) return;
            const since = Date.parse(it.addedAt || tk.createdAt) || now;
            const key = `${dishKeyOf(it.name, it.category)}||${it.portion || ''}`;
            const q = queueOf(it.kitchenId);
            // the same dish for the same order (several lines / mods) is one batch
            const same = q.find(b => b.key === key && b.order === tk.id);
            if (same) { same.qty += it.qty; same.since = Math.min(same.since, since); return; }
            q.push({ key, order: tk.id, line: it, qty: it.qty, since, mine: false });
        });
    });

    // the parcel's dishes: share a pan only with the same dish that has not started and stays small
    const FRESH_MS = 2 * 60000; // reached the kitchen just now (a new token / dishes just added)
    mine.forEach(l => {
        const since = Math.min(now, l.since || now);
        const isFresh = now - since < FRESH_MS;
        const key = `${dishKeyOf(l.name, l.category)}||${l.portion || ''}`;
        const q = queueOf(l.kitchenId);
        const cook = cookMinutes(stats, l, hour);
        const joinable = isFresh && q.find(b => !b.mine && b.key === key
            && (now - b.since) / 60000 <= cook * STARTED_SHARE && b.qty + l.qty <= MAX_JOIN);
        if (joinable) { joinable.qty += l.qty; joinable.mine = true; return; }
        q.push({ key, order: 'parcel', line: l, qty: l.qty, since: isFresh ? now + 1 : since, mine: true });
    });

    // each kitchen on its own: oldest first, `cooks` batches at a time
    let ready = 0;
    queues.forEach((batches, kid) => {
        if (!batches.some(b => b.mine)) return;
        const slots = Array(cooks.get(kid) || 2).fill(0);
        [...batches].sort((a, b) => a.since - b.since).forEach(b => {
            const cook = cookMinutes(stats, { ...b.line, kitchenId: kid }, hour);
            const full = batchMinutes(stats, kid, cook, b.qty);
            const age = Math.max(0, (now - b.since) / 60000);
            const started = age > cook * STARTED_SHARE;
            const duration = started ? Math.max(full * 0.25, full - age) : full;
            const i = slots.indexOf(Math.min(...slots));
            slots[i] += duration;
            if (b.mine) ready = Math.max(ready, slots[i]);
        });
    });

    const base = ready + PACK_MIN;
    const parcel = {
        dishes: new Map(),
        portions: new Set(mine.map(l => l.portion).filter(Boolean)),
        kitchens: new Set(mine.map(l => l.kitchenId)),
        qty: mine.reduce((s, l) => s + l.qty, 0),
    };
    mine.forEach(l => { const k = dishKeyOf(l.name, l.category); parcel.dishes.set(k, (parcel.dishes.get(k) || 0) + l.qty); });
    const { factor } = correctionFor(stats, parcel, now);

    const minutes = roundEtaMinutes(Math.max(3, base * factor));
    return { minutes, readyAt: now + minutes * 60000, base: Math.round(base * 10) / 10, factor };
}

/* A parcel token was changed (dishes added / removed). Check its ready time again, counted from
   when the token was FIRST sent. -> null when nothing to cook or the promise hardly moves
   (so the time told to the customer doesn't wobble), else { minutes, readyAt, base }
   (minutes / base counted from the first send, like when the token was created). */
export function reEstimateParcel({ token, items, tokens, now = Date.now(), stats = EMPTY_ETA_STATS, kitchens = [] }) {
    const sentAt = Date.parse(token.createdAt) || now;
    const lines = (items || [])
        .filter(it => !it.removed && !it.served && it.kitchenId && it.qty > 0)
        .map(it => ({ ...it, since: Date.parse(it.addedAt) || sentAt }));
    const fresh = estimateParcel({ parcelLines: lines, tokens, now, stats, excludeTokenIds: [token.id], kitchens });
    if (!fresh) return null;
    const elapsed = Math.max(0, (now - sentAt) / 60000);
    const minutes = roundEtaMinutes(Math.max(3, elapsed + fresh.minutes));
    const readyAt = sentAt + minutes * 60000;
    const old = Date.parse(token.etaAt);
    if (Number.isFinite(old) && Math.abs(readyAt - old) < 2.5 * 60000) return null;
    return { minutes, readyAt, base: Math.round((elapsed + fresh.base) * 10) / 10 };
}

// what staff tell the customer: exact under 10 min, then rounded up to 5 minutes
export const roundEtaMinutes = (m) => (m <= 10 ? Math.max(1, Math.ceil(m)) : Math.ceil(m / 5) * 5);