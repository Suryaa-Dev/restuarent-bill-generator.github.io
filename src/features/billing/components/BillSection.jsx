import React, { useState } from 'react';
import { Plus, Minus, ShoppingBag, ClipboardList, QrCode, ArrowRightLeft, Info } from 'lucide-react';
import PaidIcon from './PaidIcon';
import { ts } from '../../../i18n/serveExtra';
import ServiceTimeModal from './tokens/ServiceTimeModal';
import { t, translateItemName, translatePortion } from '../../../i18n/translations';
import { ta } from '../../../i18n/adminExtra';
import { tp } from '../../../i18n/paymentExtra';
import { FULL_ACCESS } from '../utils/billingPermissions';
import { useLongPress } from '../../../shared/hooks/useLongPress';
import { mergeLines, pickPlusIndex, pickMinusIndex } from '../utils/customize';
import { computeSentQty } from '../../kitchens/utils/kitchenLogic';
import TokensPanel from './tokens/TokensPanel';
import EtaChip from './EtaChip';
import { renderBillRows, SentNotice } from './BillRows';
import PaymentPanel from './payment/PaymentPanel';
import PaidConfirm from './payment/PaidConfirm';
import { usePaidControls } from './payment/usePaidControls';

const EMPTY_SUMMARY = { lines: [], total: 0, paid: 0, remaining: 0, fullyPaid: false };

// Fixed bill panel on desktop: the same tools as the phone's cart drawer, laid out for a side panel.
//   table number · (i) service times · QR · ready-time chip
//   [Shift Table] [Parcel] [Tokens]   (no "Add more": the menu is already in the middle)
//   bill lines / token cards / payment details
//   total · paid/due · [Paid] [Clear] [Print] · [Send Token]
// `perms` hides / disables what the logged-in user may not do.
// Paid: a tap asks for confirmation; a long press opens the Payment tab (see usePaidControls).
const BillSection = ({ selectedTable, currentBill, total, onChangeQuantity, onPrintBill, onClearBill, onShowQr, onShiftTable, isParcel, onToggleParcel, kitchen, onCustomizeLine, onAddUnit, paySummary, onConfirmPaid, onAdjustPaid, perms = FULL_ACCESS, lang, branch }) => {
    const press = useLongPress();
    // iPad / tablet = touch screen (this panel only shows from tablet width up)
    const isTablet = window.matchMedia?.('(pointer: coarse)').matches;
    const summary = paySummary || EMPTY_SUMMARY;
    const rows = mergeLines(currentBill);
    const sentNow = () => computeSentQty((kitchen?.tokens || []).filter(tk => tk.status === 'active'));
    const plusRow = (row) => {
        const i = pickPlusIndex(currentBill, row);
        if (i >= 0) onChangeQuantity(i, currentBill[i].qty + 1);
        else onAddUnit?.(row.idxs[0]);
    };
    const [view, setView] = useState('bill'); // 'bill' | 'tokens' (Kitchen System mode) | 'payment'
    const [notice, setNotice] = useState(false);
    const [showTimes, setShowTimes] = useState(false); // service-time proof (Kitchen mode)
    const showTokens = !!kitchen && view === 'tokens';
    const showPayment = !!perms.paid && view === 'payment';
    const paidControls = usePaidControls({
        summary,
        onConfirm: (action) => onConfirmPaid?.(action),
        onOpenPanel: () => { setNotice(false); setView('payment'); },
    });
    const minus = async (idx, qty) => {
        const r = await onChangeQuantity(idx, qty);
        if (r === 'blocked' && kitchen) { setView('tokens'); setNotice(true); }
    };
    const canSend = !!kitchen && kitchen.unsentCount > 0 && !kitchen.sending && !!selectedTable;

    return (
        <div className="hidden md:flex w-[25%] bg-white p-4 flex-col border-l border-gray-400 bill-section-fixed">

            {/* current table info */}
            <h3 className="text-lg lg:text-xl font-bold text-gray-700 mb-3 flex items-center justify-start gap-1.5 flex-wrap">
                {selectedTable ? `${t('tableLabel', lang)} ${selectedTable}` : t('billSelectTable', lang).replace(/^[^-]*-\s*/, '')}
                {kitchen && selectedTable && (
                    <button
                        onClick={() => setShowTimes(true)}
                        aria-label={ts('serviceTimes', lang)}
                        title={ts('serviceTimes', lang)}
                        className="p-1.5 rounded-full bg-blue-50 text-blue-600 hover:bg-blue-100"
                    >
                        <Info size={17} />
                    </button>
                )}
                {/* UPI QR for the current bill amount: plain icon beside the table number */}
                {perms.qr && (
                    <button
                        onClick={onShowQr}
                        disabled={total <= 0}
                        title={ta('showQr', lang)}
                        aria-label={ta('showQr', lang)}
                        className="p-1 text-gray-800 disabled:opacity-30"
                    >
                        <QrCode size={22} />
                    </button>
                )}
                {kitchen && <EtaChip eta={kitchen.eta} lang={lang} />}
            </h3>

            {/* action row: shift table / parcel / (kitchen mode) tokens */}
            <div className="flex items-stretch gap-2 pb-3 mb-2 border-b">
                {perms.shift && onShiftTable && (
                    <button
                        onClick={onShiftTable}
                        disabled={!selectedTable || currentBill.length === 0}
                        className="flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 py-2 rounded-xl bg-blue-50 text-blue-700 hover:bg-blue-100 disabled:opacity-40"
                    >
                        <ArrowRightLeft size={18} />
                        <span className="text-[11px] font-semibold leading-tight text-center">{t('shiftTable', lang)}</span>
                    </button>
                )}

                <button
                    onClick={onToggleParcel}
                    disabled={(currentBill.length === 0 && !kitchen) || !perms.add}
                    aria-pressed={!!isParcel}
                    className={`flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 py-2 rounded-xl border transition-colors disabled:opacity-40 ${isParcel
                        ? 'bg-purple-600 text-white border-purple-600 hover:bg-purple-700'
                        : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-100'
                        }`}
                >
                    <ShoppingBag size={18} />
                    <span className="text-[11px] font-semibold leading-tight text-center">{t('parcel', lang)}</span>
                </button>

                {kitchen && (
                    <button
                        onClick={() => { setNotice(false); setView(v => (v === 'tokens' ? 'bill' : 'tokens')); }}
                        aria-pressed={showTokens}
                        className={`relative flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 py-2 rounded-xl border transition-colors ${showTokens
                            ? 'bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-700'
                            : 'bg-indigo-50 text-indigo-700 border-indigo-100 hover:bg-indigo-100'
                            }`}
                    >
                        <ClipboardList size={18} />
                        <span className="text-[11px] font-semibold leading-tight text-center">{t('tokens', lang)}</span>
                        {kitchen.pendingServe > 0 && (
                            <span className="absolute -top-1.5 -right-1.5 bg-orange-500 text-white text-[10px] font-bold min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center">
                                {kitchen.pendingServe}
                            </span>
                        )}
                    </button>
                )}
            </div>

            {/* scrollable bill items (or token cards / payment details) */}
            <div className="bill-scroll-area mb-3 overflow-y-auto">
                {showTokens && notice && <SentNotice lang={lang} />}
                {showPayment ? (
                    <PaymentPanel
                        branch={branch}
                        table={selectedTable}
                        summary={summary}
                        canEdit={perms.paid}
                        onAdjust={(key, qty) => onAdjustPaid?.(key, qty)}
                        onBack={() => setView('bill')}
                        lang={lang}
                    />
                ) : showTokens ? (
                    <TokensPanel
                        tokens={kitchen.tokens}
                        kitchens={kitchen.kitchens}
                        lang={lang}
                        onToggleServed={kitchen.onToggleServed}
                        onCancel={kitchen.onCancel}
                        onUpdate={kitchen.onUpdate}
                    />
                ) : renderBillRows(rows, kitchen, lang, (item, idx, num) => {
                    const minusButtonsAndQty = (
                        <div className="flex items-center gap-1 shrink-0">
                            <button
                                onClick={() => { const i = pickMinusIndex(currentBill, item, sentNow()); minus(i, currentBill[i].qty - 1); }}
                                disabled={!perms.reduce}
                                className="w-7 h-7 shrink-0 rounded-full bg-gray-200 flex items-center justify-center hover:bg-gray-300 disabled:opacity-30"
                            >
                                <Minus size={14} />
                            </button>

                            <span className="min-w-[1.25rem] text-center font-bold">
                                {item.qty}
                            </span>

                            <button
                                onClick={() => plusRow(item)}
                                disabled={!perms.add}
                                className="w-7 h-7 shrink-0 rounded-full bg-orange-500 text-white flex items-center justify-center hover:bg-orange-600 disabled:opacity-30"
                            >
                                <Plus size={14} />
                            </button>
                        </div>
                    );
                    const amount = (
                        <span className="min-w-[3.25rem] text-right font-bold text-gray-800">
                            ₹{item.price * item.qty}
                        </span>
                    );
                    const rate = `${item.portion ? `${translatePortion(item.portion, lang)} - ` : ''}₹${item.price}`;
                    const longPress = onCustomizeLine ? press(() => onCustomizeLine(item.idxs[0])) : {};
                    const name = (
                        <>
                            <span className="text-gray-400 mr-1">{num}.</span>
                            {translateItemName(item.name, lang)}
                        </>
                    );

                    // tablet: [Sr. name ........ - qty +] / [portion - rate ........ amount]
                    if (isTablet) return (
                        <div key={idx} className="py-2 border-b border-gray-300">
                            <div className="flex justify-between items-center gap-2">
                                <span className={`flex-1 min-w-0 break-words text-gray-800 ${onCustomizeLine ? 'select-none [-webkit-touch-callout:none]' : ''}`} {...longPress}>
                                    {name}
                                </span>
                                {minusButtonsAndQty}
                            </div>
                            <div className="flex justify-between items-center gap-2 mt-1">
                                <span className="text-xs text-orange-600 font-medium">{rate}</span>
                                {amount}
                            </div>
                        </div>
                    );

                    // desktop: unchanged
                    return (
                        <div key={idx} className="flex flex-wrap justify-between items-center gap-x-2 gap-y-1 py-2 border-b border-gray-300">
                            <span className={`flex-1 min-w-[6.5rem] text-gray-800 ${onCustomizeLine ? 'select-none' : ''}`} {...longPress}>
                                {name}
                                <span className="block text-xs text-orange-600 font-medium">{rate}</span>
                            </span>

                            <div className="flex items-center gap-1 ml-auto">
                                {minusButtonsAndQty}
                                {amount}
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* total + actions pinned at bottom */}
            <div className="bill-buttons bg-white pt-2 pb-2 shadow-[0_-2px_8px_rgba(0,0,0,0.1)] sticky bottom-0 z-10">
                {!showTokens && !showPayment && (
                    <>
                        <div className="bg-gray-800 text-white text-xl font-bold p-3 rounded-lg text-center mb-1">
                            {t('total', lang)}: ₹{total}
                        </div>
                        {summary.paid > 0 && (
                            <p className="text-sm text-center font-semibold text-emerald-700 mb-2">
                                {tp('paidDueLine', lang, { paid: `₹${summary.paid}`, due: `₹${summary.remaining}` })}
                            </p>
                        )}

                        {paidControls.confirm && (
                            <div className="mb-2">
                                <PaidConfirm
                                    action={paidControls.confirm}
                                    summary={summary}
                                    lang={lang}
                                    onCancel={paidControls.cancelConfirm}
                                    onConfirm={paidControls.confirmAction}
                                />
                            </div>
                        )}

                        <div className={`flex ${kitchen ? 'gap-2' : 'gap-4'}`}>
                            {perms.paid && onConfirmPaid && (
                            <button
                                {...paidControls.paidButtonProps}
                                disabled={total <= 0}
                                aria-pressed={summary.fullyPaid}
                                aria-label={ta('paidToggle', lang)}
                                title={ta('paidToggle', lang)}
                                className={`flex-1 basis-0 min-w-0 py-2 px-1 rounded-lg ring-2 ring-inset transition-all flex items-center justify-center select-none disabled:opacity-40 ${summary.fullyPaid
                                    ? 'bg-emerald-600 ring-emerald-600 text-white hover:bg-emerald-700'
                                    : 'bg-white ring-emerald-500 text-emerald-700 hover:bg-emerald-50'}`}
                            >
                                <PaidIcon paid={summary.fullyPaid} size={20} />
                            </button>
                            )}
                            {perms.clear && (
                            <button
                                onClick={onClearBill}
                                className={`flex-1 basis-0 min-w-0 bg-red-600 text-white py-2 px-1 rounded-lg font-semibold hover:bg-red-800 transition-all truncate ${kitchen ? 'text-sm' : ''}`}
                            >
                                {ta('clearShort', lang)}
                            </button>
                            )}
                            {perms.print && (
                            <button
                                onClick={onPrintBill}
                                className={`flex-1 basis-0 min-w-0 bg-gray-700 text-white py-2 px-1 rounded-lg font-semibold hover:bg-black transition-all truncate ${kitchen ? 'text-sm' : ''}`}
                            >
                                {ta('printShort', lang)}
                            </button>
                            )}
                        </div>

                        {/* the side panel is narrow: Send Token gets its own row under [Paid][Clear][Print] */}
                        {kitchen && perms.send && (
                                <button
                                    onClick={kitchen.onSend}
                                    disabled={!canSend}
                                    className={`relative w-full mt-2 py-2 rounded-lg font-semibold text-sm transition-all ${canSend
                                        ? 'bg-green-600 text-white hover:bg-green-700'
                                        : 'bg-gray-200 text-gray-400'
                                        }`}
                                >
                                    {t('sendToken', lang)}
                                    {canSend && (
                                        <span className="absolute -top-2 -right-2 bg-orange-500 text-white text-[11px] font-bold min-w-[20px] h-5 px-1 rounded-full flex items-center justify-center shadow">
                                            {kitchen.unsentCount}
                                        </span>
                                    )}
                                </button>
                            )}

                    </>
                )}
            </div>
            {showTimes && (
                <ServiceTimeModal
                    table={selectedTable}
                    bill={currentBill}
                    tokens={kitchen?.tokens || []}
                    lang={lang}
                    onClose={() => setShowTimes(false)}
                />
            )}
        </div>
    );
};

export default BillSection;
