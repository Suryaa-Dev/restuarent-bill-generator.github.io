import React, { useEffect, useState } from 'react';
import { CalendarCheck } from 'lucide-react';
import { useDt } from '../../../i18n/dashExtra';
import { fetchCompletedBills } from '../../../services/reportsService';
import { resolveRange, toISTParts, todayISTKey } from '../../../shared/utils/time';

/* A day counts as "active" when more than 10 bills were completed on it (IST calendar day).
   For "All Branches" the bills of every branch are counted together for that day.
   Two counts: the last 30 days (fixed), and a custom range chosen right here. */

const COLUMNS = 'completed_at';
const MIN_BILLS_PER_ACTIVE_DAY = 10; // active = more than this many bills

// IST days with more than MIN_BILLS_PER_ACTIVE_DAY completed bills
function countActiveDays(rows) {
    const billsPerDay = new Map();
    rows.forEach((r) => {
        const key = toISTParts(r.completed_at).dateKey;
        billsPerDay.set(key, (billsPerDay.get(key) || 0) + 1);
    });
    let active = 0;
    billsPerDay.forEach((count) => { if (count > MIN_BILLS_PER_ACTIVE_DAY) active += 1; });
    return active;
}

const pct = (active, total) => (total > 0 ? Math.round((active / total) * 100) : 0);

export default function ActiveDaysStrip({ branch, refreshKey }) {
    const L = useDt();
    const thisMonthStart = `${todayISTKey().slice(0, 8)}01`;
    const [from, setFrom] = useState(thisMonthStart);
    const [to, setTo] = useState(todayISTKey());
    const [stats, setStats] = useState({ last30: null, custom: null });
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let alive = true;
        // the 30-day window and today are recomputed on each refresh (so a new day is picked up)
        const last30 = resolveRange('last30days');
        const custom = resolveRange('custom', from, to);
        const jobs = [['last30', last30], ['custom', custom]].map(async ([key, r]) => {
            if (!r) return [key, null];
            const rows = await fetchCompletedBills({ range: r, branch, columns: COLUMNS });
            return [key, { active: countActiveDays(rows), total: r.days }];
        });
        setFailed(false);
        Promise.all(jobs)
            .then((entries) => { if (alive) setStats(Object.fromEntries(entries)); })
            .catch((err) => { console.error('Active days not loaded:', err); if (alive) setFailed(true); });
        return () => { alive = false; };
    }, [branch, refreshKey, from, to]);

    const renderCount = (s) => {
        if (!s) return <span className="text-gray-400">…</span>;
        return (
            <>
                <span className="text-lg font-bold text-orange-600">{s.active}<span className="text-gray-400 font-semibold"> / {s.total}</span></span>
                <span className="text-xs text-gray-500 ml-2">
                    {L('{pct}% open · {closed} closed', { pct: pct(s.active, s.total), closed: s.total - s.active })}
                </span>
            </>
        );
    };

    return (
        <div className="max-w-7xl mx-auto px-4 mt-4">
            <div className="bg-white rounded-xl shadow-sm border border-gray-200 px-4 py-3 flex flex-wrap items-center gap-x-6 gap-y-2">
                <div className="flex items-center gap-2 text-sm">
                    <CalendarCheck size={16} className="text-orange-500 shrink-0" />
                    <span className="font-semibold text-gray-800" title={L('A day counts when it has more than 10 bills')}>{L('Active days (10+ bills) · last 30 days')}</span>
                    {renderCount(stats.last30)}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-semibold text-gray-800" title={L('A day counts when it has more than 10 bills')}>{L('Active days (10+ bills) · custom')}</span>
                    <input
                        type="date"
                        value={from}
                        max={to || undefined}
                        onChange={(e) => setFrom(e.target.value)}
                        aria-label={L('From')}
                        className="px-2 py-1 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
                    />
                    <span className="text-gray-400">{L('to')}</span>
                    <input
                        type="date"
                        value={to}
                        min={from || undefined}
                        max={todayISTKey()}
                        onChange={(e) => setTo(e.target.value)}
                        aria-label={L('To')}
                        className="px-2 py-1 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
                    />
                    {from && to ? renderCount(stats.custom) : <span className="text-xs text-gray-500">{L('Pick a start and an end date.')}</span>}
                </div>

                {failed && <span className="text-xs text-red-600">{L('Could not load active days.')}</span>}
            </div>
        </div>
    );
}