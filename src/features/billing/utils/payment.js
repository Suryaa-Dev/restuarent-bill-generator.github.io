import { lineKey } from '../../kitchens/utils/kitchenLogic';

/* Payment bookkeeping for one open bill.

   A dish can sit on the bill as more than one line (added at different times, or customised
   differently). Lines with the same lineKey are one dish for payment, so paid quantities are
   stored per dish:   bills.paid_items = { "<lineKey>": paidQty, ... }

   Money is always worked out from the lines, never stored separately:
     total     = Σ price × ordered qty
     paid      = Σ price × paid qty   (paid qty is never more than the ordered qty)
     remaining = total − paid                                                       */

const groupLines = (items) => {
    const groups = new Map();
    (items || []).forEach((line) => {
        const key = lineKey(line);
        const g = groups.get(key);
        if (g) g.ordered += Number(line.qty) || 0;
        else groups.set(key, {
            key,
            name: line.name,
            portion: line.portion,
            price: Number(line.price) || 0,
            ordered: Number(line.qty) || 0,
        });
    });
    return [...groups.values()];
};

// Summary of the bill for the payment screens. paidMap = { dishKey: paid qty }.
export function paySummary(items, paidMap = {}) {
    const lines = groupLines(items).map((g) => {
        const paid = Math.min(Math.max(0, Math.round(Number(paidMap?.[g.key]) || 0)), g.ordered);
        return { ...g, paid, remaining: g.ordered - paid };
    });
    const total = lines.reduce((sum, l) => sum + l.price * l.ordered, 0);
    const paid = lines.reduce((sum, l) => sum + l.price * l.paid, 0);
    return {
        lines,
        total,
        paid,
        remaining: total - paid,
        // every dish on the bill is paid in full (an empty bill is never "paid")
        fullyPaid: lines.length > 0 && lines.every((l) => l.paid === l.ordered),
    };
}

// The paid map that results from clamping paidMap to the current lines (drops zero entries).
export function normalizePaid(items, paidMap = {}) {
    const out = {};
    paySummary(items, paidMap).lines.forEach((l) => { if (l.paid > 0) out[l.key] = l.paid; });
    return out;
}

// Everything paid: every dish at its ordered quantity.
export function fullPaidMap(items) {
    const out = {};
    groupLines(items).forEach((g) => { out[g.key] = g.ordered; });
    return out;
}

// Older bills only stored one amount (bills.paid_amount). Spread that amount over the dishes in
// the order they were added, so their paid state carries over to the item-wise model.
export function allocatePaid(items, amount) {
    let budget = Number(amount) || 0;
    const out = {};
    groupLines(items).forEach((g) => {
        if (budget <= 0) return;
        const q = g.price > 0 ? Math.min(g.ordered, Math.floor(budget / g.price + 1e-9)) : g.ordered;
        if (q > 0) {
            out[g.key] = q;
            budget -= q * g.price;
        }
    });
    return out;
}
