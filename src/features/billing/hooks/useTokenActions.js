import { useRef, useState } from 'react';
import { createToken } from '../../../services/tokensService';
import { tokenEcho } from '../../../shared/utils/syncQueue';
import { t } from '../../../i18n/translations';
import { PERMISSIONS as P } from '../../auth/permissions';
import { analyzeBill } from '../../kitchens/utils/kitchenLogic';

/* Kitchen order tokens from the billing screen: send, serve, cancel, update (incl. served dishes sent back).
   Every action checks its permission first (`allow`). */
export function useTokenActions(ctx) {
    const {
        branch, lang, kitchenLookup,
        bills: { billsRef, parcelsRef, setParcelsBoth, enqueueSave, applyBillDelta },
        kitchen: { tokensRef, tokensOfTable, upsertToken, tokenQueueRef, archiveChainRef },
        allow, estimateParcel, reEstimateParcel,
    } = ctx;

    const [sendingToken, setSendingToken] = useState(false);
    const sendingTokenRef = useRef(false);

    // Fires a token with ONLY the quantities the kitchen doesn't have yet
    const sendToken = async (table) => {
        if (!table || sendingTokenRef.current || !allow(P.TOKENS_SEND)) return;

        const bill = billsRef.current[table] || [];
        const tableTokens = tokensOfTable(table);
        const { items } = analyzeBill(bill, tableTokens, kitchenLookup);
        if (items.length === 0) return;

        sendingTokenRef.current = true;
        setSendingToken(true);
        try {
            await archiveChainRef.current;

            // new dine-in items and new parcel items are fired as SEPARATE tokens
            let existing = tableTokens;
            for (const parcelGroup of [false, true]) {
                const group = items
                    .filter(i => !!i.isParcel === parcelGroup)
                    .map(({ isParcel, ...rest }) => rest); // eslint-disable-line no-unused-vars
                if (group.length === 0) continue;
                // parcel: estimate the ready time now (from the kitchen queue as it is) and keep it on the token
                const eta = parcelGroup && estimateParcel ? estimateParcel(group, tokensRef.current) : null;
                const created = await createToken({ branch, table, items: group, isParcel: parcelGroup, existing, eta });
                tokenEcho.remember(created.id, Date.parse(created.updatedAt)); // ignore its own INSERT echo
                upsertToken(created);
                existing = [...existing, created];
            }

            // Table + parcel mix: the Parcel button was only for this batch, so switch it off.
            // A fully-parcel order (no dine-in lines) keeps it on for the next items.
            const billNow = billsRef.current[table] || [];
            if (parcelsRef.current[table] && billNow.some(l => !l.isParcel)) {
                setParcelsBoth({ ...parcelsRef.current, [table]: false });
                await enqueueSave(table, billNow);
            }
        } catch (err) {
            console.error('Send token failed:', err);
            alert(t('tokenSendFailed', lang));
        } finally {
            sendingTokenRef.current = false;
            setSendingToken(false);
        }
    };

    // Serve / Served toggle on a single item of a token. -> true when saved
    const toggleServed = async (tokenId, idx) => {
        if (!allow(P.TOKENS_SERVE)) return false;
        const tk = tokensRef.current.find(x => x.id === tokenId);
        if (!tk || tk.status !== 'active') return undefined;

        const prevItems = tk.items;
        const nextItems = prevItems.map((it, i) => {
            if (i !== idx) return it;
            return it.served
                ? { ...it, served: false, servedAt: null }
                : { ...it, served: true, servedAt: new Date().toISOString() };
        });
        upsertToken({ ...tk, items: nextItems }); // optimistic
        try {
            await tokenQueueRef.current.enqueue(tokenId, { items: nextItems });
            return true;
        } catch (err) {
            console.error('Serve toggle failed:', err);
            upsertToken({ ...tk, items: prevItems }); // roll back
            alert(t('tokenSaveFailed', lang));
            return false;
        }
    };

    // removeFromBill: also take the unserved quantities off the bill
    const cancelToken = async (tk, removeFromBill) => {
        if (!tk || !allow(P.TOKENS_CANCEL)) return false;
        try {
            const saved = await tokenQueueRef.current.enqueue(tk.id, { status: 'cancelled' });
            upsertToken(saved);
            if (removeFromBill) {
                // served items were eaten — they stay on the bill; everything else goes
                const deltas = tk.items
                    .filter(i => !i.removed && !i.served)
                    .map(i => ({ name: i.name, portion: i.portion, category: i.category, price: i.price, isParcel: !!tk.isParcel, mods: i.mods, delta: -i.qty }));
                if (deltas.length) await applyBillDelta(tk.tableNumber, deltas);
            }
            return true;
        } catch (err) {
            console.error('Cancel token failed:', err);
            alert(t('tokenSaveFailed', lang));
            return false;
        }
    };

    // Update Token. Also handles served dishes the customer sent back (their quantity goes down).
    //   opts.servedOnly  only served plates were reduced -> the kitchen is not told (no new revision)
    //   opts.endToken    every plate was sent back -> the token ends
    // A parcel token whose dishes changed gets its ready time checked again: the new estimate
    // replaces the old one only when it really moved (so the promised time doesn't wobble).
    const saveTokenUpdate = async (tk, newItems, deltas, makeParcel, opts = {}) => {
        if (!tk || !allow(P.TOKENS_EDIT)) return false;
        const patch = { items: newItems };
        if (!opts.servedOnly) patch.revision = (tk.revision || 0) + 1;
        if (opts.endToken) patch.status = 'cancelled';
        // the waiter flipped Parcel on / off for this token (the bill deltas already move the quantities)
        if (makeParcel !== undefined && !!makeParcel !== !!tk.isParcel) patch.is_parcel = !!makeParcel;

        const willBeParcel = makeParcel !== undefined ? !!makeParcel : !!tk.isParcel;
        if (!opts.servedOnly && !opts.endToken && willBeParcel && reEstimateParcel) {
            const eta = reEstimateParcel({ ...tk, isParcel: true, items: newItems }, tokensRef.current);
            if (eta) {
                patch.eta_minutes = eta.minutes;
                patch.eta_at = new Date(eta.readyAt).toISOString();
                patch.eta_base_minutes = eta.base;
            }
        } else if (!willBeParcel && tk.isParcel && tk.etaMinutes != null) {
            patch.eta_minutes = null; // no longer a parcel: no ready time
            patch.eta_at = null;
            patch.eta_base_minutes = null;
        }

        // a database that does not have the newest ETA columns yet: save the order change anyway
        const tries = [
            patch,
            (({ eta_base_minutes, ...rest }) => rest)(patch), // eslint-disable-line no-unused-vars
            (({ eta_base_minutes, eta_minutes, eta_at, ...rest }) => rest)(patch), // eslint-disable-line no-unused-vars
        ];
        let saved;
        for (let i = 0; i < tries.length; i++) {
            try {
                saved = await tokenQueueRef.current.enqueue(tk.id, tries[i]);
                break;
            } catch (err) {
                const etaColumnMissing = /eta_/.test(err?.message || '') && Object.keys(tries[i]).some(k => k.startsWith('eta_'));
                if (!etaColumnMissing || i === tries.length - 1) throw err;
            }
        }
        upsertToken(saved);
        if (deltas.length) await applyBillDelta(tk.tableNumber, deltas);
        return true;
    };

    return { sendingToken, sendToken, toggleServed, cancelToken, saveTokenUpdate };
}