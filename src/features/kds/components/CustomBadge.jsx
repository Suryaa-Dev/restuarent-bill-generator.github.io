import React from 'react';
import { ListChecks, ShoppingBag, ArrowUp, ArrowDown } from 'lucide-react';
import { ts } from '../../../i18n/serveExtra';
import { t } from '../../../i18n/translations';

/* "This item has customised portions" marker, used on KDS boxes, item rows and token cards.

   Solid indigo (the same colour the modifier names use everywhere) with a white ListChecks icon.
   A small, softly blurred white highlight travels around its edge (.kds-orbit in index.css);
   with reduced motion it stands still. The boxes themselves have no animation.            */

const BASE = 'kds-orbit flex items-center justify-center rounded-full bg-indigo-600 text-white border-2 border-indigo-600 shadow-sm';

/* Badges on the TOP-RIGHT border of a KDS box, always in this order (left to right):
       [↑2 / ↓1]  [customised]  [parcel]
   - arrow: quantity added / cancelled (shown for a while after the change, as before)
   - customised: some waiting portion has preparation instructions
   - parcel: some waiting portion is for a parcel order
   Each one is there only while it applies, so it disappears once those portions are served. */
export function BoxBadges({ flag, custom, parcel, small, lang }) {
    if (!flag && !custom && !parcel) return null;
    const up = flag?.dir === 'up';
    const FlagIcon = up ? ArrowUp : ArrowDown;
    const h = small ? 'h-[18px]' : 'h-5 md:h-6';
    const w = small ? 'w-6' : 'w-7 md:w-8';
    return (
        <span className={`absolute z-20 flex items-center gap-1 ${small ? '-top-2 right-1.5' : '-top-2.5 right-3'}`}>
            {flag && (
                <span className={`flex items-center gap-0.5 rounded-full bg-white border font-extrabold tabular-nums shadow-sm ${h} ${small ? 'px-1 text-[10px]' : 'px-2 text-[11px] md:text-xs'} ${up ? 'text-green-700 border-green-300' : 'text-red-700 border-red-300'}`}>
                    <FlagIcon size={small ? 10 : 13} strokeWidth={3} />{flag.n}
                </span>
            )}
            {custom && (
                <span title={ts('customizedItem', lang)} aria-label={ts('customizedItem', lang)} className={`${BASE} relative ${h} ${w}`}>
                    <ListChecks size={small ? 11 : 13} strokeWidth={2.75} />
                </span>
            )}
            {parcel && (
                <span title={t('parcelBadge', lang)} aria-label={t('parcelBadge', lang)} className={`relative flex items-center justify-center rounded-full bg-purple-600 text-white border-2 border-purple-600 shadow-sm ${h} ${w}`}>
                    <ShoppingBag size={small ? 11 : 13} strokeWidth={2.5} />
                </span>
            )}
        </span>
    );
}

// token card header, next to the timer
export function CustomInlineBadge({ lang }) {
    return (
        <span title={ts('customizedItem', lang)} aria-label={ts('customizedItem', lang)} className={`${BASE} relative h-6 w-7 shrink-0`}>
            <ListChecks size={14} strokeWidth={2.75} />
        </span>
    );
}

// one-line item row (below the boxes)
export function CustomRowBadge({ lang }) {
    return (
        <span title={ts('customizedItem', lang)} aria-label={ts('customizedItem', lang)} className={`${BASE} relative h-5 w-6 shrink-0`}>
            <ListChecks size={12} strokeWidth={2.75} />
        </span>
    );
}