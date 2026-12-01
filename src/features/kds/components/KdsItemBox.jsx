import React from 'react';
import { translateItemName, translatePortion } from '../../../i18n/translations';
import { BORDER, portionList } from '../utils/kds';
import { shortName } from './KdsItemRow';
import { BoxBadges } from './CustomBadge';

/* Item box for the dish groups below the four main boxes (3 per row):

        ┌──────── ▲2 ✓ 🛍 ┐   <- badges on the top-right border: arrow, customised, parcel
        │ Tadka Manch.     │   <- item name
        │ ┌────┐  ┌────┐   │
        │ │ 0  │  │ 2  │   │   <- one cell per portion (zero stays visible but faded)
        │ └Half┘  └Full┘   │      with the full portion name
        └──────────────────┘

   The border colour is the timer urgency colour. A box exists only while the dish has pending quantity. */

// Half always comes first, then Full, then any other portion in menu order
const rank = (p, i) => (p === 'Half' ? -2 : p === 'Full' ? -1 : i);

export default function KdsItemBox({ name, entry, options, colorKey, flag, onClick, lang }) {
    const full = translateItemName(name, lang);
    const list = portionList(entry.portions, options, true)
        .map(([p, q], i) => ({ p, q, r: rank(p, i) }))
        .sort((a, b) => a.r - b.r);
    const custom = (entry.custom || 0) > 0;
    const parcel = (entry.parcel || 0) > 0;

    return (
        <button
            onClick={onClick}
            title={full}
            className={`relative min-w-0 bg-white rounded-lg border-2 px-1.5 pt-2 pb-1.5 text-left active:bg-gray-50 ${BORDER[colorKey || 'none']}`}
        >
            <BoxBadges flag={flag} custom={custom} parcel={parcel} small lang={lang} />

            <span className="block truncate text-[14px] leading-[16px] font-extrabold text-gray-900">{shortName(full)}</span>

            <span className={`mt-1 grid gap-1 ${list.length >= 3 ? 'grid-cols-3' : list.length === 2 ? 'grid-cols-2' : 'grid-cols-1'}`}>
                {list.map(({ p, q }) => (
                    <span key={p} className="min-w-0 rounded-md border border-gray-200 bg-gray-50 py-0.5 text-center">
                        <span className={`block text-[20px] leading-[20px] font-black tabular-nums ${q > 0 ? 'text-gray-900' : 'text-gray-300'}`}>{q}</span>
                        <span className="block truncate px-0.5 text-[10px] leading-[12px] font-bold text-gray-500">{translatePortion(p, lang)}</span>
                    </span>
                ))}
            </span>
        </button>
    );
}