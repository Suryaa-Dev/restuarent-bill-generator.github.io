import { useRef, useState } from 'react';
import { useLongPress } from '../../../../shared/hooks/useLongPress';

/* Paid button behaviour, shared by the phone cart drawer and the desktop bill panel:
     tap        -> confirmation prompt ("Mark as Paid?" or "Mark as Unpaid?"), nothing changes yet
     long press -> opens the Payment details panel instead (no prompt)
   `onConfirm('pay' | 'reverse')` runs only after the staff member taps Confirm. */
export function usePaidControls({ summary, onConfirm, onOpenPanel }) {
    const [confirm, setConfirm] = useState(null); // null | 'pay' | 'reverse'
    const press = useLongPress();
    const longPressed = useRef(false);
    const handlers = press(() => {
        longPressed.current = true;
        setConfirm(null);
        onOpenPanel();
    });

    const paidButtonProps = {
        onPointerDown: (e) => { longPressed.current = false; handlers.onPointerDown(e); },
        onPointerMove: handlers.onPointerMove,
        onPointerUp: handlers.onPointerUp,
        onPointerLeave: handlers.onPointerLeave,
        onPointerCancel: handlers.onPointerCancel,
        onContextMenu: handlers.onContextMenu,
        onClick: () => {
            // the click that follows a long press must not also open the prompt
            if (longPressed.current) { longPressed.current = false; return; }
            if (summary.total > 0) setConfirm(summary.fullyPaid ? 'reverse' : 'pay');
        },
    };

    return {
        confirm,
        cancelConfirm: () => setConfirm(null),
        confirmAction: () => {
            const action = confirm;
            setConfirm(null);
            if (action) onConfirm(action);
        },
        paidButtonProps,
    };
}
