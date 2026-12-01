import React from 'react';
import { ReceiptIndianRupee, Check } from 'lucide-react';

// Bill icon for the Paid toggle (cart drawer + desktop bill panel); a tick appears on it once paid.
export default function PaidIcon({ paid, size = 20 }) {
    return (
        <span className="relative inline-flex">
            <ReceiptIndianRupee size={size} className="shrink-0" />
            {paid && (
                <span className="absolute -top-1.5 -right-2 w-3.5 h-3.5 rounded-full bg-white text-emerald-600 flex items-center justify-center shadow">
                    <Check size={10} strokeWidth={4} />
                </span>
            )}
        </span>
    );
}
