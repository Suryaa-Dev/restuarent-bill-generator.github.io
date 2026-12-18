import { useEffect, useRef, useState } from 'react';
import {
    fetchActiveBills,
    findActiveBillId,
    insertActiveBill,
    insertPaymentLog,
    updateActiveBillById,
    updateBillById,
} from '../../../services/billsService';
import { subscribeToChanges } from '../../../services/realtime';
import { createEchoFilter, createKeyedQueue, nextStamp } from '../../../shared/utils/syncQueue';
import { lineKey } from '../../kitchens/utils/kitchenLogic';
import { billTotal } from '../utils/billMath';
import { allocatePaid, fullPaidMap, normalizePaid, paySummary } from '../utils/payment';

/* The open bill of every table of a branch, kept in sync with the database and every other device.

   Rush-hour safe saving (see shared/utils/syncQueue.js for the full story):
   1. saves for one table run one at a time AND coalesce: 6 quick taps = 2 writes, not 6
   2. each save is stamped (`version`); when that stamp comes back through realtime it is
      our own echo and is ignored, so old snapshots can never overwrite newer taps

   `billsRef` is an always-fresh mirror of `bills`. React state updates from rapid, back-to-back
   taps can still be "in flight" when the next tap fires, so every change goes through
   commitBills() / setBillsNow(): they update the ref SYNCHRONOUSLY and then the screen.

   Payment: `paid` holds, per table, how many of each dish are paid: { tableNo: { dishKey: qty } }.
   It is saved with the bill (bills.paid_items; bills.paid_amount = the amount paid so far). */
export function useBills({ branch, tables }) {
    const [bills, setBills] = useState({});
    const billsRef = useRef({});
    const commitBills = (next) => {
        const value = typeof next === 'function' ? next(billsRef.current) : next;
        billsRef.current = value;
        setBills(value);
    };

    // which tables are marked "Parcel" ({ tableNo: true }), mirrored in a ref for the same reason
    const [parcels, setParcels] = useState({});
    const parcelsRef = useRef({});
    const setParcelsBoth = (next) => { parcelsRef.current = next; setParcels(next); };

    // Paid quantities per table: { tableNo: { dishKey: paid qty } }
    const [paid, setPaid] = useState({});
    const paidRef = useRef({});
    const setPaidBoth = (next) => { paidRef.current = next; setPaid(next); };
    const paidColumnRef = useRef(true); // false when the database has no paid columns yet

    const [loading, setLoading] = useState(true);
    const [pendingSaves, setPendingSaves] = useState([]);   // saves that failed while offline
    const pendingSavesRef = useRef([]);
    pendingSavesRef.current = pendingSaves;
    const [isOnline, setIsOnline] = useState(navigator.onLine);

    const billEchoRef = useRef(createEchoFilter());
    const billRowIdRef = useRef({});        // table -> id of its active bill row (skips a lookup per save)
    const saveBillRef = useRef(null);       // always the latest saveBill (branch etc. never stale)
    const refreshBillsRef = useRef(null);   // re-reads all bills from the server without a spinner
    const saveQueueRef = useRef(null);
    if (!saveQueueRef.current) {
        saveQueueRef.current = createKeyedQueue((table, p) => saveBillRef.current(Number(table), p.items, p.addToQueue));
    }
    const enqueueSave = (tableNumber, items, addToQueue = true) =>
        saveQueueRef.current.enqueue(String(tableNumber), { items, addToQueue });

    /* ---------- payment helpers ---------- */

    // the paid map of a bill row: item-wise when saved that way, else from the older single amount
    const paidFromRow = (row) => {
        if (!row) return {};
        if (row.paid_items && typeof row.paid_items === 'object') return row.paid_items;
        if (row.paid_amount != null) return allocatePaid(row.items, row.paid_amount);
        return {};
    };

    /* ---------- loading ---------- */

    const loadBills = async () => {
        try {
            setLoading(true);
            const data = await fetchActiveBills(branch);
            const loadedBills = {};
            const loadedParcels = {};
            const loadedPaid = {};
            tables.forEach(num => {
                const tableBill = data.find(b => b.table_number === num);
                loadedBills[num] = tableBill ? tableBill.items : [];
                loadedParcels[num] = !!(tableBill && tableBill.is_parcel);
                loadedPaid[num] = paidFromRow(tableBill);
            });
            commitBills(loadedBills);
            setParcelsBoth(loadedParcels);
            setPaidBoth(loadedPaid);
        } catch (error) {
            console.error('Error loading bills:', error);
            const initialBills = {};
            tables.forEach(num => { initialBills[num] = []; });
            commitBills(initialBills);
        } finally {
            setLoading(false);
        }
    };

    // Same as loadBills but silent, and it never overwrites a table this device is still
    // saving, or anything while offline edits are waiting to be sent.
    refreshBillsRef.current = async () => {
        if (!branch || !navigator.onLine || pendingSavesRef.current.length > 0) return;
        try {
            const data = await fetchActiveBills(branch);
            const nextParcels = { ...parcelsRef.current };
            let parcelsChanged = false;
            const nextPaid = { ...paidRef.current };
            let paidChanged = false;
            commitBills(prev => {
                const next = { ...prev };
                let changed = false;
                tables.forEach(num => {
                    if (saveQueueRef.current.busy(String(num))) return; // our newer edit is on its way
                    const row = data.find(b => b.table_number === num);
                    const items = row ? row.items : [];
                    if (JSON.stringify(prev[num] || []) !== JSON.stringify(items)) { next[num] = items; changed = true; }
                    const isParcel = !!(row && row.is_parcel);
                    if (!!nextParcels[num] !== isParcel) { nextParcels[num] = isParcel; parcelsChanged = true; }
                    const rowPaid = paidFromRow(row);
                    if (JSON.stringify(nextPaid[num] || {}) !== JSON.stringify(rowPaid)) {
                        nextPaid[num] = rowPaid;
                        paidChanged = true;
                    }
                });
                return changed ? next : prev; // nothing new: no re-render
            });
            if (parcelsChanged) setParcelsBoth(nextParcels);
            if (paidChanged) setPaidBoth(nextPaid);
        } catch (err) {
            console.error('Quiet bill refresh failed:', err);
        }
    };

    /* ---------- saving ---------- */

    const isMissingPaidColumn = (e) => /paid_(items|amount)/.test(e?.message || '') && (e?.code === '42703' || e?.code === 'PGRST204' || /column|schema cache/i.test(e?.message || ''));

    saveBillRef.current = async (tableNumber, items) => {
        try {
            // Stamp this write BEFORE sending it; when the stamp shows up again through realtime
            // we know it is our own echo.
            const version = nextStamp();
            billEchoRef.current.remember(String(tableNumber), version);

            const payload = {
                items,
                total: billTotal(items),
                is_parcel: !!parcelsRef.current[tableNumber],
                updated_at: new Date().toISOString(),
                version,
            };
            if (paidColumnRef.current) {
                // paid quantities never exceed what is on the bill now (a removed dish is unpaid)
                const paidMap = normalizePaid(items, paidRef.current[tableNumber]);
                payload.paid_items = paidMap;
                payload.paid_amount = paySummary(items, paidMap).paid;
            }

            await writeBill(tableNumber, payload);
        } catch (error) {
            // database without the paid columns yet (run supabase/08 and 10): save without them
            if (paidColumnRef.current && isMissingPaidColumn(error)) {
                paidColumnRef.current = false;
                return saveBillRef.current(tableNumber, items);
            }
            console.error('❌ Save failed:', error);

            // Likely a service-worker update / temporary offline: keep it and send it later
            if (!navigator.onLine || (error.message || '').includes('Failed to fetch')) {
                setPendingSaves(prev => [...prev, { tableNumber, items }]);
                return;
            }

            alert('Failed to save bill. Please try again.');
        }
    };

    const writeBill = async (tableNumber, payload) => {
        // Fast path: we already know this table's active bill row — one request, no lookup.
        let saved = false;
        const knownId = billRowIdRef.current[tableNumber];
        if (knownId) {
            saved = await updateActiveBillById(knownId, payload);
            if (!saved) delete billRowIdRef.current[tableNumber]; // it was cleared meanwhile: look again
        }

        if (!saved) {
            const existingId = await findActiveBillId(branch, tableNumber);
            if (existingId) {
                await updateBillById(existingId, payload);
                billRowIdRef.current[tableNumber] = existingId;
            } else {
                const id = await insertActiveBill(branch, tableNumber, payload);
                if (id) billRowIdRef.current[tableNumber] = id;
            }
        }
    };

    // Retry failed saves when back online
    const retryPendingSaves = async () => {
        const list = pendingSavesRef.current;
        if (list.length === 0) return;
        for (const save of list) {
            await enqueueSave(save.tableNumber, save.items, false);
        }
        setPendingSaves([]);
        alert('✅ Synced offline changes!');
    };
    const retryRef = useRef(retryPendingSaves);
    retryRef.current = retryPendingSaves;

    /* ---------- effects ---------- */

    useEffect(() => {
        if (!branch) return;
        loadBills();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [branch]);

    useEffect(() => {
        const handleOnline = () => { setIsOnline(true); retryRef.current(); };
        const handleOffline = () => setIsOnline(false);
        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);
        return () => {
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline', handleOffline);
        };
    }, []);

    // live bill changes from every device of this branch
    useEffect(() => {
        if (!branch) return undefined;
        let billsSubscribedOnce = false;

        const stop = subscribeToChanges(`bills-realtime-${branch}`, [{
            table: 'bills',
            filter: `branch=eq.${branch}`,
            onChange: (payload) => {
                const row = payload.new || payload.old;
                if (!row || !row.table_number) return;
                const table = row.table_number;

                // A bill going to any non-active status (cleared, etc.) means the table is
                // now empty — reflect that on every device. Our own Clear Bill coming back
                // is ignored (the screen is already empty, and a late echo must not wipe a
                // brand-new order started on that table straight afterwards).
                if (row.status && row.status !== 'active') {
                    if (billEchoRef.current.consumeClear(String(table))) return;
                    commitBills(prev => ({ ...prev, [table]: [] }));
                    setParcelsBoth({ ...parcelsRef.current, [table]: false });
                    clearPaid(table);
                    return;
                }

                // our own save echoing back (older than what is on screen): ignore it
                if (billEchoRef.current.isOwn(String(table), Number(row.version))) return;
                // another device changed this table while we still have saves in flight:
                // our newer edits win; they are written right after, so nothing is lost
                if (saveQueueRef.current.busy(String(table))) return;

                commitBills(prev => ({ ...prev, [table]: row.items || [] }));
                setParcelsBoth({ ...parcelsRef.current, [table]: !!row.is_parcel });
                if ('paid_items' in row || 'paid_amount' in row) {
                    const nextMap = paidFromRow(row);
                    if (JSON.stringify(paidRef.current[table] || {}) !== JSON.stringify(nextMap)) {
                        setPaidBoth({ ...paidRef.current, [table]: nextMap });
                    }
                }
            },
        }], (status) => {
            // the live connection drops while the app sleeps in the background and anything
            // that happened meanwhile is never replayed: read the bills again on reconnect
            if (status === 'SUBSCRIBED') {
                if (billsSubscribedOnce) refreshBillsRef.current?.();
                billsSubscribedOnce = true;
            }
        });

        // coming back to the app / the network returning / a slow safety net: re-sync quietly
        const resync = () => { if (document.visibilityState === 'visible') refreshBillsRef.current?.(); };
        document.addEventListener('visibilitychange', resync);
        window.addEventListener('focus', resync);
        window.addEventListener('online', resync);
        const safety = setInterval(resync, 30000);

        return () => {
            document.removeEventListener('visibilitychange', resync);
            window.removeEventListener('focus', resync);
            window.removeEventListener('online', resync);
            clearInterval(safety);
            stop();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [branch]);

    /* ---------- helpers for the bill actions ---------- */

    // replaces one table's bill on screen right away (ref first, then state)
    const setTableBill = (table, items) => {
        const next = { ...billsRef.current, [table]: items };
        billsRef.current = next;
        setBills(next);
    };

    // Adjusts the bill by +/- quantities (used when a token is edited or cancelled so the
    // bill and the tokens never disagree). Lines that reach 0 disappear from the bill.
    const applyBillDelta = async (table, deltas) => {
        const bill = [...(billsRef.current[table] || [])];
        deltas.forEach(d => {
            const idx = bill.findIndex(b => lineKey(b) === lineKey(d));
            if (idx >= 0) {
                const q = bill[idx].qty + d.delta;
                if (q <= 0) bill.splice(idx, 1);
                else bill[idx] = { ...bill[idx], qty: q };
            } else if (d.delta > 0) {
                bill.push({ name: d.name, portion: d.portion, price: d.price, qty: d.delta, category: d.category, addedAt: new Date().toISOString(), ...(d.mods && d.mods.length ? { mods: d.mods } : {}), ...(d.isParcel ? { isParcel: true } : {}) });
            }
        });

        setTableBill(table, bill);
        if (bill.length === 0 && parcelsRef.current[table]) {
            setParcelsBoth({ ...parcelsRef.current, [table]: false });
        }
        if (bill.length === 0) clearPaid(table);
        await enqueueSave(table, bill);
    };

    // the table's bill is closed / emptied: nothing is paid any more
    const clearPaid = (table) => {
        if (paidRef.current[table] === undefined) return;
        const next = { ...paidRef.current };
        delete next[table];
        setPaidBoth(next);
    };

    /* ---------- payment ---------- */

    const setPaidFor = (table, map) => setPaidBoth({ ...paidRef.current, [table]: map });

    // Summary of a table's bill: total, paid, remaining, lines (ordered / paid / remaining per dish)
    const paySummaryOf = (table, bill) => paySummary(bill || billsRef.current[table] || [], paidRef.current[table] || {});

    // the bill is paid in full right now (derived from the lines, so new dishes make it unpaid again)
    const isTableFullyPaid = (table) => paySummaryOf(table).fullyPaid;

    // Writes payment entries to the log. Never blocks or undoes the payment itself.
    const recordPayment = async (table, entries) => {
        if (entries.length === 0) return;
        try {
            const billId = billRowIdRef.current[table] || (await findActiveBillId(branch, table));
            await insertPaymentLog(entries.map(e => ({ ...e, branch, table_number: table, bill_id: billId })));
        } catch (err) {
            console.error('Payment history not saved:', err);
        }
    };

    // Paid (confirmed): the whole outstanding amount counts as paid
    const payAll = async (table) => {
        const items = billsRef.current[table] || [];
        const before = paySummary(items, paidRef.current[table] || {});
        if (before.remaining <= 0) return;
        setPaidFor(table, fullPaidMap(items));
        await enqueueSave(table, items);
        await recordPayment(table, [{
            kind: 'paid',
            amount: before.remaining,
            detail: { lines: before.lines.filter(l => l.remaining > 0).map(l => ({ name: l.name, portion: l.portion, qty: l.remaining })) },
        }]);
    };

    // Unpaid (confirmed): everything paid so far is reversed; the history stays
    const reverseAll = async (table) => {
        const items = billsRef.current[table] || [];
        const before = paySummary(items, paidRef.current[table] || {});
        if (before.paid <= 0) return;
        setPaidFor(table, {});
        await enqueueSave(table, items);
        await recordPayment(table, [{
            kind: 'reversed',
            amount: -before.paid,
            detail: { lines: before.lines.filter(l => l.paid > 0).map(l => ({ name: l.name, portion: l.portion, qty: l.paid })) },
        }]);
    };

    // Manual correction of one dish's paid quantity (partial payments, wrong marking)
    const setPaidQty = async (table, key, qty) => {
        const items = billsRef.current[table] || [];
        const summary = paySummary(items, paidRef.current[table] || {});
        const line = summary.lines.find(l => l.key === key);
        if (!line) return;
        const to = Math.min(Math.max(0, Math.round(Number(qty) || 0)), line.ordered);
        if (to === line.paid) return;
        setPaidFor(table, normalizePaid(items, { ...(paidRef.current[table] || {}), [key]: to }));
        await enqueueSave(table, items);
        await recordPayment(table, [{
            kind: 'adjusted',
            amount: (to - line.paid) * line.price,
            detail: { name: line.name, portion: line.portion, from: line.paid, to, ordered: line.ordered },
        }]);
    };

    // switching branch: forget everything that belongs to the old one
    const resetForBranch = () => {
        commitBills({});
        billRowIdRef.current = {};
        billEchoRef.current.reset();
        setParcelsBoth({});
        setPaidBoth({});
    };

    return {
        bills,
        billsRef,
        commitBills,
        setTableBill,
        parcels,
        parcelsRef,
        setParcelsBoth,
        paid,
        paidRef,
        setPaidMap: setPaidBoth,
        clearPaid,
        paySummaryOf,
        isTableFullyPaid,
        payAll,
        reverseAll,
        setPaidQty,
        loading,
        isOnline,
        enqueueSave,
        saveQueueRef,
        billEchoRef,
        billRowIdRef,
        applyBillDelta,
        resetForBranch,
    };
}