import { createContext, createElement, useCallback, useContext } from 'react';
import { DASH_MR } from './dashMr';

/* Sales dashboard text in English / Marathi.
   The English sentence itself is the key: dt('Kitchen time', 'mr') -> 'किचनचा वेळ'.
   Anything not translated yet simply stays in English. {name} parts are filled from `vars`. */
export const DashLangContext = createContext('en');

export function dt(text, lang, vars) {
    let out = (lang === 'mr' && DASH_MR[text]) || text;
    if (vars) Object.entries(vars).forEach(([k, v]) => { out = out.split(`{${k}}`).join(v); });
    return out;
}

// inside the dashboard: const L = useDt();  L('Kitchen time'), L('{n} dishes', { n: 4 })
export function useDt() {
    const lang = useContext(DashLangContext);
    return useCallback((text, vars) => dt(text, lang, vars), [lang]);
}
export const useDashLang = () => useContext(DashLangContext);

// "Food took **12 min**" -> ['Food took ', <b>12 min</b>]  (bold parts inside a translated sentence)
export function rich(text) {
    return String(text).split('**').map((part, i) => (i % 2 ? createElement('b', { key: i }, part) : part));
}
