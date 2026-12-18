import React from 'react';
import { Lock, ShoppingBag } from 'lucide-react';
import { t } from '../../../i18n/translations';

// same three status dots as the phone's All Tables screen (top-right): red = unsent items,
// orange = sent / not served, green = all served. Only the current status lights up.
// Border turns green once the whole bill is paid (isFullyPaid), and goes back to its colour when unpaid.
const STATUS_DOTS = [['red', 'bg-red-500'], ['orange', 'bg-orange-500'], ['green', 'bg-green-500']];

const DesktopTableGrid = ({ tables, bills, parcels, statuses, lockedTables = {}, isFullyPaid = () => false, selectedTable, onSelectTable, lang }) => {
    const getTotal = (tableNum) => {
        const bill = bills[tableNum] || [];
        return bill.reduce((sum, item) => sum + item.price * item.qty, 0);
    };

    return (
        <div className="hidden md:block w-[18%] bg-white p-3 border-r border-gray-200 overflow-y-auto">

            <div className="grid grid-cols-2 gap-2">
                {tables.map(num => {
                    const total = getTotal(num);
                    const isSelected = selectedTable === num;
                    const locked = !!lockedTables[num]; // another device has this table's cart open
                    const paid = total > 0 && isFullyPaid(num);

                    return (
                        <button
                            key={num}
                            onClick={() => onSelectTable(num)}
                            className={`relative aspect-square rounded-xl border p-2 flex flex-col
                                items-center justify-center transition-all duration-150 select-none
                                ${isSelected
                                    ? 'bg-orange-500 text-white border-orange-500 shadow-lg scale-[1.04]'
                                    : paid
                                        ? 'bg-green-50 text-gray-800 border-green-500 shadow-sm hover:bg-green-100'
                                        : total > 0
                                            ? 'bg-orange-50 text-gray-800 border-orange-200 shadow-sm hover:bg-orange-100'
                                            : 'bg-gray-50 text-gray-500 border-gray-300 hover:bg-gray-300 shadow-sm'
                                }
                            `}
                        >

                            {/* in use on another device */}
                            {locked && <Lock size={12} className={`absolute top-1.5 left-1.5 ${isSelected ? 'text-white' : 'text-red-500'}`} aria-label="in use" />}

                            {/* status dots: pinned top-right (on a white pill so they stay visible on the orange selected box) */}
                            {statuses && (
                                <span className="absolute top-1.5 right-1.5 flex gap-0.5 rounded-full bg-white/90 px-1 py-0.5" aria-hidden="true">
                                    {STATUS_DOTS.map(([key, on]) => (
                                        <span key={key} className={`w-1.5 h-1.5 rounded-full ${statuses[num] === key ? on : 'bg-gray-300'}`} />
                                    ))}
                                </span>
                            )}

                            {/* parcel badge: bottom, so it never covers the dots */}
                            {total > 0 && parcels[num] && (
                                <span className="absolute bottom-1.5 left-1/2 -translate-x-1/2 text-[9px] font-bold text-white bg-purple-600 rounded-full px-1.5 py-0.5 flex items-center gap-1 leading-none whitespace-nowrap">
                                    <ShoppingBag size={9} /> {t('parcelBadge', lang)}
                                </span>
                            )}
                            <span className="text-base font-semibold">T{num}</span>

                            {total > 0 ? (
                                <span className="text-2xl font-bold mt-1">
                                    ₹{total}
                                </span>
                            ) : (
                                <span className="text-xs font-bold mt-1">
                                    Empty
                                </span>
                            )}
                        </button>
                    );
                })}
            </div>
        </div>
    );
};

export default DesktopTableGrid;