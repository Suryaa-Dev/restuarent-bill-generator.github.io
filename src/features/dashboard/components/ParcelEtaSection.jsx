import React, { useEffect, useMemo, useState } from 'react';
import { Clock, Target, Timer, TrendingUp, ChevronRight, X, ShoppingBag, Flag } from 'lucide-react';
import { fetchKitchens } from '../../../services/kitchensService';
import { useDt } from '../../../i18n/dashExtra';
import { fetchTimelineRows } from '../../../services/reportsService';
import { ChartCard, InsightCard } from './shared';
import { parcelOutcomes } from '../../billing/utils/parcelEta';

/* Parcel Analysis -> "Ready-time estimates": the time told to the customer (saved when the parcel
   token was sent) against the real time (token sent -> last dish served). The billing screen uses
   the same comparison to correct its future estimates.                                        */

const COLUMNS = 'bill_id, token_no, table_number, is_parcel, item_name, portion, category, qty, kitchen_id, sent_at, served_at, eta_minutes, cleared_at';
const ON_TIME_GRACE = 2; // ready up to 2 min after the promised time still counts as on time
const ist12 = (v) => new Date(v).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
const avg = (l) => (l.length ? l.reduce((s, n) => s + n, 0) / l.length : null);
const istTime = (v) => new Date(v).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true });
const PAGE = 15;

export default function ParcelEtaSection({ range, branch }) {
    const [rows, setRows] = useState([]);
    const [state, setState] = useState('loading'); // loading | ok | missing
    const L = useDt();
    const fmt = (m) => (m === null ? '—' : L('{m} min', { m: Math.round(m) }));
    const [open, setOpen] = useState(null);        // tapped parcel -> its dishes
    const [shown, setShown] = useState(PAGE);
    const [kitchens, setKitchens] = useState([]);
    useEffect(() => {
        let alive = true;
        fetchKitchens().then(k => { if (alive) setKitchens(k || []); }).catch(() => {});
        return () => { alive = false; };
    }, []);
    const kitchenName = (id) => kitchens.find(k => k.id === id)?.name || '';

    useEffect(() => {
        if (!range) return undefined;
        let alive = true;
        setState('loading');
        fetchTimelineRows({ range, branch, columns: COLUMNS })
            .then(data => { if (alive) { setRows(data); setState('ok'); } })
            .catch(() => { if (alive) setState('missing'); }); // database not updated yet
        return () => { alive = false; };
    }, [range, branch]);

    // one record per parcel token, built exactly like the billing screen's learning does
    // (all dishes served, rows agree on the promised minutes, real time from the token's first send)
    const parcels = useMemo(() => parcelOutcomes(rows).map(p => ({
        ...p,
        sent: p.sentAt,
        // short list of what was in it, e.g. "Hakka Noodles ×2, Butter Naan ×3"
        summary: p.rows.map(r => `${r.item_name} ×${r.qty || 1}`).join(', '),
    })), [rows]);
    const diffText = (p) => (p.diff > ON_TIME_GRACE ? L('{n} min late', { n: Math.round(p.diff) })
        : p.diff < -1 ? L('{n} min early', { n: Math.round(-p.diff) }) : L('on time'));

    const s = useMemo(() => {
        const onTime = parcels.filter(p => p.diff <= ON_TIME_GRACE).length;
        return {
            n: parcels.length,
            eta: avg(parcels.map(p => p.eta)),
            actual: avg(parcels.map(p => p.actual)),
            onTimePct: parcels.length ? Math.round((onTime / parcels.length) * 100) : null,
            late: avg(parcels.filter(p => p.diff > ON_TIME_GRACE).map(p => p.diff)),
            buckets: [
                ['Early by 5+ min', parcels.filter(p => p.diff <= -5).length, 'bg-blue-500'],
                ['Close to the estimate', parcels.filter(p => p.diff > -5 && p.diff <= ON_TIME_GRACE).length, 'bg-green-500'],
                ['Late by 3–10 min', parcels.filter(p => p.diff > ON_TIME_GRACE && p.diff <= 10).length, 'bg-orange-500'],
                ['Late by 10+ min', parcels.filter(p => p.diff > 10).length, 'bg-red-500'],
            ],
        };
    }, [parcels]);

    return (
        <ChartCard title={L('Ready-time estimates')} subtitle={L('The time told to the customer when the parcel token was sent, compared with when the last dish was really served')}>
            {state === 'loading' ? <p className="text-sm text-gray-400">{L('Loading…')}</p>
                : state === 'missing' ? <p className="text-sm text-gray-500">{L('Estimates will appear here once the database update for parcel times has been run.')}</p>
                : s.n === 0 ? <p className="text-sm text-gray-500">{L('No parcel with an estimate was fully served in this period yet. Mark every parcel dish as served to track the real time.')}</p>
                : (
                    <div className="space-y-5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                            <InsightCard icon={<Target size={22} />} title={L('Ready on time')} value={`${s.onTimePct}%`} subtitle={L('of {n} parcels (up to {g} min late counts)', { n: s.n, g: ON_TIME_GRACE })} color="bg-green-500" />
                            <InsightCard icon={<Clock size={22} />} title={L('Time told to customers')} value={fmt(s.eta)} subtitle={L('average estimate')} color="bg-purple-500" />
                            <InsightCard icon={<Timer size={22} />} title={L('Real time')} value={fmt(s.actual)} subtitle={L('average, token sent → last dish served')} color="bg-orange-500" />
                            <InsightCard icon={<TrendingUp size={22} />} title={L('When late, by')} value={fmt(s.late)} subtitle={L('average extra wait')} color="bg-red-500" />
                        </div>

                        <div className="space-y-2">
                            {s.buckets.map(([label, n, color]) => (
                                <div key={label} className="flex items-center gap-3 text-sm">
                                    <span className="w-44 shrink-0 text-gray-700">{L(label)}</span>
                                    <div className="flex-1 h-3 rounded bg-gray-100 overflow-hidden">
                                        <div className={`h-full ${color}`} style={{ width: `${s.n ? (n / s.n) * 100 : 0}%` }} />
                                    </div>
                                    <span className="w-10 text-right font-semibold tabular-nums">{n}</span>
                                </div>
                            ))}
                        </div>

                        {/* every parcel: tap one to see its dishes */}
                        <div>
                            <p className="text-sm font-bold text-gray-800 mb-2">{L('Parcel orders')} <span className="font-normal text-gray-400">· {L('tap one to see its dishes')}</span></p>
                            <div className="divide-y border border-gray-200 rounded-xl overflow-hidden">
                                {parcels.slice(0, shown).map(p => (
                                    <button key={p.key} type="button" onClick={() => setOpen(p)} className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-gray-50 active:bg-gray-100">
                                        <div className="shrink-0 text-center rounded-lg bg-purple-100 text-purple-800 px-2 py-1">
                                            <p className="text-xs font-bold leading-tight">#{p.token}</p>
                                            <p className="text-[10px] leading-tight">{ist12(p.sent)}</p>
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-sm font-medium text-gray-900 truncate">{p.summary}</p>
                                            <p className="text-xs text-gray-500">{L('Estimated')} {fmt(p.eta)} · {L('Real')} {fmt(p.actual)}</p>
                                        </div>
                                        <span className={`shrink-0 text-xs font-bold ${p.diff > ON_TIME_GRACE ? 'text-red-600' : 'text-green-700'}`}>{diffText(p)}</span>
                                        <ChevronRight size={16} className="shrink-0 text-gray-300" />
                                    </button>
                                ))}
                            </div>
                            {parcels.length > shown && (
                                <button onClick={() => setShown(n => n + PAGE)} className="mt-2 text-sm font-semibold text-orange-600">
                                    {L('Show more ({n} more)', { n: parcels.length - shown })}
                                </button>
                            )}
                        </div>
                    </div>
                )}

            {/* one parcel in detail: every dish, when it was served, which one held it up */}
            {open && (() => {
                const sent = open.sentAt;
                const last = Math.max(...open.rows.map(r => Date.parse(r.served_at)));
                const dishes = [...open.rows].sort((a, b) => Date.parse(a.served_at) - Date.parse(b.served_at));
                return (
                    <div className="fixed inset-0 z-[60] bg-black/50 flex items-end md:items-center justify-center" onClick={() => setOpen(null)}>
                        <div className="bg-white w-full md:max-w-lg rounded-t-2xl md:rounded-2xl max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
                            <div className="flex items-start justify-between gap-3 p-4 border-b bg-purple-50 rounded-t-2xl">
                                <div>
                                    <p className="text-lg font-bold text-purple-900 flex items-center gap-2"><ShoppingBag size={18} /> #{open.token} · T{open.table}</p>
                                    <p className="text-xs text-gray-600">{L('Sent')} {ist12(sent)} · {L('{n} dishes', { n: open.qty })}</p>
                                </div>
                                <button onClick={() => setOpen(null)} aria-label={L('Close')} className="p-1.5 rounded-full hover:bg-black/5"><X size={20} /></button>
                            </div>
                            <div className="grid grid-cols-3 gap-2 p-4 border-b text-center">
                                <div className="rounded-lg bg-gray-50 p-2"><p className="text-[11px] text-gray-500">{L('Estimated')}</p><p className="font-bold text-gray-900">{fmt(open.eta)}</p></div>
                                <div className="rounded-lg bg-gray-50 p-2"><p className="text-[11px] text-gray-500">{L('Real')}</p><p className="font-bold text-gray-900">{fmt(open.actual)}</p></div>
                                <div className={`rounded-lg p-2 ${open.diff > ON_TIME_GRACE ? 'bg-red-50' : 'bg-green-50'}`}><p className="text-[11px] text-gray-500">{L('Result')}</p><p className={`font-bold ${open.diff > ON_TIME_GRACE ? 'text-red-700' : 'text-green-700'}`}>{diffText(open)}</p></div>
                            </div>
                            <div className="flex-1 overflow-y-auto divide-y">
                                {dishes.map((r, i) => {
                                    const isLast = Date.parse(r.served_at) === last;
                                    return (
                                        <div key={i} className={`flex items-center gap-3 px-4 py-2.5 ${isLast ? 'bg-amber-50' : ''}`}>
                                            <div className="flex-1 min-w-0">
                                                <p className="text-sm font-semibold text-gray-900 truncate">{r.item_name} <span className="text-gray-500 font-medium">× {r.qty || 1}</span></p>
                                                <p className="text-[11px] text-gray-500 truncate">
                                                    {[r.portion, r.category, kitchenName(r.kitchen_id)].filter(Boolean).join(' · ')}
                                                </p>
                                                {isLast && <p className="text-[11px] font-semibold text-amber-700 flex items-center gap-1"><Flag size={10} /> {L('Last dish ready: the parcel waited for this one')}</p>}
                                            </div>
                                            <div className="shrink-0 text-right">
                                                <p className="font-bold text-gray-900 tabular-nums">{fmt((Date.parse(r.served_at) - sent) / 60000)}</p>
                                                <p className="text-[11px] text-gray-500 tabular-nums">{L('served')} {istTime(r.served_at)}</p>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                );
            })()}
        </ChartCard>
    );
}