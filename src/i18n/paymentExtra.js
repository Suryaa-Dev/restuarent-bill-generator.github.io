// Strings for the Paid confirmation and the Payment details panel. Usage: tp('key', lang, { vars })
// Falls back to English for any missing key.
const STR = {
    en: {
        paymentDetails: 'Payment details',
        backToBill: 'Back to bill',
        confirmPayTitle: 'Mark this bill as Paid?',
        confirmPayBody: 'The remaining {amount} will be recorded as paid.',
        confirmReverseTitle: 'Mark this bill as Unpaid?',
        confirmReverseBody: 'The {amount} recorded as paid will be reversed. The payment history is kept.',
        confirm: 'Confirm',
        cancel: 'Cancel',
        totalBill: 'Total',
        paidSoFar: 'Paid',
        remainingAmount: 'Remaining',
        paidDueLine: 'Paid {paid} · Due {due}',
        items: 'Items',
        ordered: 'Ordered',
        paidQty: 'Paid',
        leftQty: 'Left',
        paymentHistory: 'Payment history',
        noHistory: 'No payments recorded yet.',
        kindPaid: 'Paid',
        kindReversed: 'Unpaid',
        kindAdjusted: 'Corrected',
        correctionLine: '{name}: {from} → {to} of {ordered}',
        tapToEdit: 'Use + and − to correct the paid quantity of an item.',
    },
    mr: {
        paymentDetails: 'पेमेंट तपशील',
        backToBill: 'बिलाकडे परत',
        confirmPayTitle: 'हे बिल पेड म्हणून नोंदवायचे?',
        confirmPayBody: 'उर्वरित {amount} पेड म्हणून नोंदवले जातील.',
        confirmReverseTitle: 'हे बिल अनपेड करायचे?',
        confirmReverseBody: 'पेड नोंदवलेले {amount} रद्द होतील. पेमेंट इतिहास जतन राहील.',
        confirm: 'होय, नोंदवा',
        cancel: 'रद्द करा',
        totalBill: 'एकूण',
        paidSoFar: 'पेड',
        remainingAmount: 'बाकी',
        paidDueLine: 'पेड {paid} · बाकी {due}',
        items: 'पदार्थ',
        ordered: 'मागवलेले',
        paidQty: 'पेड',
        leftQty: 'बाकी',
        paymentHistory: 'पेमेंट इतिहास',
        noHistory: 'अजून कोणताही पेमेंट नोंदलेला नाही.',
        kindPaid: 'पेड',
        kindReversed: 'अनपेड',
        kindAdjusted: 'दुरुस्ती',
        correctionLine: '{name}: {from} → {to} (एकूण {ordered})',
        tapToEdit: 'पेड संख्या दुरुस्त करण्यासाठी + आणि − वापरा.',
    },
};

export function tp(key, lang, vars = {}) {
    const text = (STR[lang] || STR.en)[key] ?? STR.en[key] ?? key;
    return text.replace(/\{(\w+)\}/g, (_, name) => (vars[name] !== undefined ? vars[name] : `{${name}}`));
}