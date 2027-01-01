import React, { useMemo, useState } from 'react';
import { useDt } from '../../../i18n/dashExtra';
import { addDaysToKey, toISTParts, todayISTKey } from '../../../shared/utils/time';

/* Active days strip, for the dashboard's current date filter only:
     Last 7 Days  -> Active days N/7
     Last 30 Days -> Active days N/30
     Custom Range -> Active days N/Total
     Today / Yesterday -> hidden
   A day is active when 10 or more bills were completed on it (IST calendar day).
   Today is never counted while it is still in progress; it counts once the day is over.
   "More" shows the rule and how many days in the window had fewer than 10 bills. */

const MIN_BILLS_ACTIVE = 10;

// bills per IST day: Map(dateKey -> count)
function countPerDay(rows) {
    const perDay = new Map();
    rows.forEach((r) => {
        const key = toISTParts(r.completed_at).dateKey;
        perDay.set(key, (perDay.get(key) || 0) + 1);
    });
    return perDay;
}

export default function ActiveDaysStrip({ dateRange, range, bills, loading }) {
    const L = useDt();
    const [open, setOpen] = useState(false);
    const hidden = dateRange === 'today' || dateRange === 'yesterday';

    const stats = useMemo(() => {
        if (hidden || loading || !range) return null;
        const today = todayISTKey();
        // completed days only: stop the count before today
        const lastCompleted = range.endKey < today ? range.endKey : addDaysToKey(today, -1);
        const perDay = countPerDay(bills);
        let active = 0;
        for (let k = range.startKey; k <= lastCompleted; k = addDaysToKey(k, 1)) {
            if ((perDay.get(k) || 0) >= MIN_BILLS_ACTIVE) active += 1;
        }
        return { active, total: range.days };
    }, [hidden, loading, range, bills]);

    if (hidden) return null;

    return (
        <div className="max-w-7xl mx-auto px-4 mt-4">
            <div className="bg-white rounded-xl border border-gray-200 px-4 py-2.5 text-sm">
                <div className="flex items-center justify-between gap-3">
                    <p className="text-gray-700 min-w-0">
                        <span className="font-semibold">{L('Active days')}</span>{' '}
                        <span className="font-bold text-orange-600">
                            {stats ? `${stats.active}/${stats.total}` : '…'}
                        </span>
                    </p>
                    <button
                        onClick={() => setOpen((o) => !o)}
                        aria-expanded={open}
                        className="shrink-0 text-xs font-semibold text-orange-600 hover:text-orange-700"
                    >
                        {open ? L('less') : L('more')}
                    </button>
                </div>

                {open && stats && (
                    <ul className="mt-2 pt-2 border-t border-gray-100 space-y-1 text-xs text-gray-600">
                        <li>{L('Only days with 10 or more bills are counted as active days.')}</li>
                        <li>{L('{m} days had fewer than 10 bills.', { m: stats.total - stats.active })}</li>
                    </ul>
                )}
            </div>
        </div>
    );
}