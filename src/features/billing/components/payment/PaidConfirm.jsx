import React from 'react';
import { tp } from '../../../../i18n/paymentExtra';

// Confirmation prompt shown above the footer buttons when Paid is tapped.
// Nothing is changed until Confirm is pressed.
export default function PaidConfirm({ action, summary, lang, onCancel, onConfirm }) {
    const isPay = action === 'pay';
    const amount = isPay ? summary.remaining : summary.paid;
    return (
        <div role="alertdialog" aria-live="assertive" className="rounded-xl border-2 border-emerald-500 bg-emerald-50 p-3 space-y-2">
            <p className="font-bold text-gray-900">{tp(isPay ? 'confirmPayTitle' : 'confirmReverseTitle', lang)}</p>
            <p className="text-sm text-gray-700">{tp(isPay ? 'confirmPayBody' : 'confirmReverseBody', lang, { amount: `₹${amount}` })}</p>
            <div className="flex gap-2">
                <button
                    onClick={onCancel}
                    className="flex-1 py-2.5 rounded-xl bg-white border border-gray-300 font-semibold text-gray-700 active:bg-gray-100"
                >
                    {tp('cancel', lang)}
                </button>
                <button
                    onClick={onConfirm}
                    className={`flex-1 py-2.5 rounded-xl font-bold text-white ${isPay ? 'bg-emerald-600 active:bg-emerald-700' : 'bg-red-600 active:bg-red-700'}`}
                >
                    {tp('confirm', lang)}
                </button>
            </div>
        </div>
    );
}
