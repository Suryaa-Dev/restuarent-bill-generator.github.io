import React, { useEffect, useState } from 'react';
import { Plus, Minus, ArrowLeft } from 'lucide-react';
import { tp } from '../../../../i18n/paymentExtra';
import { translateItemName, translatePortion } from '../../../../i18n/translations';
import { fetchPaymentLog } from '../../../../services/billsService';

/* Payment details, shown inside the cart drawer / bill panel (same place as the Tokens panel):
     totals (total · paid · remaining)
     item-wise table: ordered · paid (+ / − to correct) · left
     payment history of this bill, newest first (kept even after more dishes are added) */

const KIND_STYLE = {
    paid: 'bg-emerald-100 text-emerald-800',
    reversed: 'bg-red-100 text-red-700',
    adjusted: 'bg-amber-100 text-amber-800',
};
const KIND_LABEL = { paid: 'kindPaid', reversed: 'kindReversed', adjusted: 'kindAdjusted' };

const money = (n) => `₹${n}`;
const signed = (n) => (n > 0 ? `+₹${n}` : n < 0 ? `−₹${Math.abs(n)}` : `₹0`);
const fmtWhen = (iso) => new Date(iso).toLocaleString('en-IN', {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata',
});

function HistoryLine({ entry, lang }) {
    const d = entry.detail || {};
    let text = '';
    if (entry.kind === 'adjusted') {
        text = tp('correctionLine', lang, { name: translateItemName(d.name, lang), from: d.from, to: d.to, ordered: d.ordered });
    } else {
        text = (d.lines || []).map(l => `${l.qty}× ${translateItemName(l.name, lang)}`).join(', ');
    }
    return (
        <li className="py-2 border-b border-gray-200 last:border-0">
            <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                    <span className={`text-[10px] font-bold rounded-full px-2 py-0.5 shrink-0 ${KIND_STYLE[entry.kind] || 'bg-gray-100 text-gray-700'}`}>
                        {tp(KIND_LABEL[entry.kind] || 'kindAdjusted', lang)}
                    </span>
                    <span className="text-xs text-gray-500 truncate">{fmtWhen(entry.created_at)}</span>
                </div>
                <span className={`font-bold shrink-0 ${Number(entry.amount) < 0 ? 'text-red-600' : 'text-gray-800'}`}>
                    {signed(Number(entry.amount))}
                </span>
            </div>
            {text && <p className="text-xs text-gray-600 mt-1">{text}</p>}
            {entry.by_user && <p className="text-[10px] text-gray-400 mt-0.5">{entry.by_user}</p>}
        </li>
    );
}

export default function PaymentPanel({ branch, table, summary, canEdit, onAdjust, onBack, lang }) {
    const [history, setHistory] = useState(null); // null = loading

    // reloads whenever the bill's payment changes on this screen
    const refreshKey = `${summary.paid}|${summary.total}|${summary.lines.length}`;
    useEffect(() => {
        let alive = true;
        fetchPaymentLog(branch, table)
            .then((rows) => { if (alive) setHistory(rows); })
            .catch((err) => { console.error('Payment history not loaded:', err); if (alive) setHistory([]); });
        return () => { alive = false; };
    }, [branch, table, refreshKey]);

    const tiles = [
        { label: tp('totalBill', lang), value: summary.total, cls: 'bg-gray-800 text-white' },
        { label: tp('paidSoFar', lang), value: summary.paid, cls: 'bg-emerald-600 text-white' },
        { label: tp('remainingAmount', lang), value: summary.remaining, cls: summary.remaining > 0 ? 'bg-orange-500 text-white' : 'bg-gray-200 text-gray-600' },
    ];

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
                <button
                    onClick={onBack}
                    className="flex items-center gap-1 px-3 py-2 rounded-xl bg-gray-100 text-gray-700 font-semibold text-sm active:bg-gray-200"
                >
                    <ArrowLeft size={16} /> {tp('backToBill', lang)}
                </button>
                <h4 className="font-bold text-gray-800 truncate">{tp('paymentDetails', lang)}</h4>
            </div>
            <div className="grid grid-cols-3 gap-2">
                {tiles.map((tile) => (
                    <div key={tile.label} className={`rounded-xl p-2 text-center ${tile.cls}`}>
                        <p className="text-[11px] font-semibold opacity-90">{tile.label}</p>
                        <p className="text-lg font-bold leading-tight">{money(tile.value)}</p>
                    </div>
                ))}
            </div>

            <div>
                <h4 className="font-bold text-gray-800 mb-1">{tp('items', lang)}</h4>
                {canEdit && <p className="text-xs text-gray-500 mb-2">{tp('tapToEdit', lang)}</p>}
                {summary.lines.length === 0 ? (
                    <p className="text-sm text-gray-400">—</p>
                ) : (
                    <ul>
                        <li className="grid grid-cols-[1fr_auto] gap-2 text-[11px] font-semibold text-gray-500 pb-1 border-b">
                            <span />
                            <span className="text-right">{tp('ordered', lang)} · {tp('paidQty', lang)} · {tp('leftQty', lang)}</span>
                        </li>
                        {summary.lines.map((line) => (
                            <li key={line.key} className="py-2 border-b border-gray-200">
                                <div className="flex items-center justify-between gap-2">
                                    <p className="font-medium text-gray-800 min-w-0 truncate">
                                        {translateItemName(line.name, lang)}
                                        <span className="text-gray-500 font-normal"> ({translatePortion(line.portion, lang)})</span>
                                    </p>
                                    <span className="text-xs text-gray-500 shrink-0">{line.ordered}</span>
                                </div>
                                <div className="flex items-center justify-between gap-2 mt-1.5">
                                    <div className="flex items-center gap-2">
                                        <button
                                            onClick={() => onAdjust(line.key, line.paid - 1)}
                                            disabled={!canEdit || line.paid <= 0}
                                            aria-label="−"
                                            className="w-8 h-8 rounded-full bg-gray-200 flex items-center justify-center active:bg-gray-300 disabled:opacity-30"
                                        >
                                            <Minus size={14} />
                                        </button>
                                        <span className="w-14 text-center font-bold text-emerald-700">{line.paid}</span>
                                        <button
                                            onClick={() => onAdjust(line.key, line.paid + 1)}
                                            disabled={!canEdit || line.paid >= line.ordered}
                                            aria-label="+"
                                            className="w-8 h-8 rounded-full bg-emerald-600 text-white flex items-center justify-center active:bg-emerald-700 disabled:opacity-30"
                                        >
                                            <Plus size={14} />
                                        </button>
                                    </div>
                                    <span className={`text-sm font-bold ${line.remaining > 0 ? 'text-orange-600' : 'text-gray-400'}`}>
                                        {tp('leftQty', lang)} {line.remaining}
                                    </span>
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </div>

            <div>
                <h4 className="font-bold text-gray-800 mb-1">{tp('paymentHistory', lang)}</h4>
                {history === null ? (
                    <p className="text-sm text-gray-400">…</p>
                ) : history.length === 0 ? (
                    <p className="text-sm text-gray-400">{tp('noHistory', lang)}</p>
                ) : (
                    <ul>
                        {history.map((entry) => <HistoryLine key={entry.id} entry={entry} lang={lang} />)}
                    </ul>
                )}
            </div>
        </div>
    );
}