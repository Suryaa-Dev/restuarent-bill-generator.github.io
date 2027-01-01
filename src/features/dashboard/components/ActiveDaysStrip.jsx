import React, { useEffect, useMemo, useState } from 'react';
import { useDt } from '../../../i18n/dashExtra';
import { fetchCompletedBills } from '../../../services/reportsService';
import { addDaysToKey, resolveRange, toISTParts, todayISTKey } from '../../../shared/utils/time';

/* Active days strip (hidden for Today and Yesterday).
   A day is active when 10 or more bills were completed on it (IST calendar day).
   Shows N/7 and N/30 (last 7 / 30 days), and N/Total for the custom range when the
   dashboard's date filter is set to Custom Range. "More" shows the rule and how many
   days in the window had fewer than 10 bills (days with no bills included). */

const MIN_BILLS_ACTIVE = 10;
const COLUMNS = 'completed_at';

// bills per IST day: Map(dateKey -> count)
function countPerDay(rows) {
    const perDay = new Map();
    rows.forEach((r) => {
        const key = toISTParts(r.completed_at).dateKey;
        perDay.set(key, (perDay.get(key) || 0) + 1);
    });
    return perDay;
}

// active days between startKey and endKey (inclusive), out of `total` days
function windowStats(perDay, startKey, endKey, total) {
    let active = 0;
    for (let k = startKey; k <= endKey; k = addDaysToKey(k, 1)) {
        if ((perDay.get(k) || 0) >= MIN_BILLS_ACTIVE) active += 1;
    }
    return { active, total };
}

export default function ActiveDaysStrip({ branch, refreshKey, dateRange, range, bills, loading }) {
    const L = useDt();
    const [open, setOpen] = useState(false);
    const [perDay30, setPerDay30] = useState(null); // bills per day, last 30 days
    const hidden = dateRange === 'today' || dateRange === 'yesterday';

    useEffect(() => {
        if (hidden) return undefined;
        let alive = true;
        fetchCompletedBills({ range: resolveRange('last30days'), branch, columns: COLUMNS })
            .then((rows) => { if (alive) setPerDay30(countPerDay(rows)); })
            .catch((err) => { console.error('Active days not loaded:', err); });
        return () => { alive = false; };
    }, [branch, refreshKey, hidden]);

    const stats = useMemo(() => {
        if (!perDay30) return null;
        const today = todayISTKey();
        const custom = dateRange === 'custom' && range && !loading
            ? windowStats(countPerDay(bills), range.startKey, range.endKey, range.days)
            : null;
        return {
            s7: windowStats(perDay30, addDaysToKey(today, -6), today, 7),
            s30: windowStats(perDay30, addDaysToKey(today, -29), today, 30),
            custom,
        };
    }, [perDay30, bills, dateRange, range, loading]);

    if (hidden) return null;

    const fmt = (s) => (s ? `${s.active}/${s.total}` : '…');
    // "fewer than 10 bills" days in the window the More text describes (custom range if chosen)
    const detail = stats ? (stats.custom || stats.s30) : null;

    return (
        <div className="max-w-7xl mx-auto px-4 mt-4">
            <div className="bg-white rounded-xl border border-gray-200 px-4 py-2.5 text-sm">
                <div className="flex items-center justify-between gap-3">
                    <p className="text-gray-700 min-w-0">
                        <span className="font-semibold">{L('Active days')}</span>{' '}
                        <span className="font-bold text-orange-600">{fmt(stats?.s7)}</span>
                        <span className="text-gray-500"> ({L('7 days')})</span>
                        <span className="text-gray-300 mx-2">·</span>
                        <span className="font-bold text-orange-600">{fmt(stats?.s30)}</span>
                        <span className="text-gray-500"> ({L('30 days')})</span>
                        {stats?.custom && (
                            <>
                                <span className="text-gray-300 mx-2">·</span>
                                <span className="font-bold text-orange-600">{fmt(stats.custom)}</span>
                                <span className="text-gray-500"> ({L('custom range')})</span>
                            </>
                        )}
                    </p>
                    <button
                        onClick={() => setOpen((o) => !o)}
                        aria-expanded={open}
                        className="shrink-0 text-xs font-semibold text-orange-600 hover:text-orange-700"
                    >
                        {open ? L('less') : L('more')}
                    </button>
                </div>

                {open && detail && (
                    <ul className="mt-2 pt-2 border-t border-gray-100 space-y-1 text-xs text-gray-600">
                        <li>{L('Only days with 10 or more bills are counted as active days.')}</li>
                        <li>{L('{m} days had fewer than 10 bills.', { m: detail.total - detail.active })}</li>
                    </ul>
                )}
            </div>
        </div>
    );
}