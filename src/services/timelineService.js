import { supabase } from '../lib/supabaseClient';

// Service-time log (item_timeline): one row per dish when a bill is cleared.

const isMissingColumn = (error) => error && (error.code === '42703' || error.code === 'PGRST204' || /column .* does not exist|schema cache/i.test(error.message || ''));

// Never blocks clearing a bill: a logging problem is only reported in the console.
// A database without the newest parcel-estimate columns still gets the rest of each row.
const withoutBase = (r) => { const { eta_base_minutes, ...rest } = r; return rest; }; // eslint-disable-line no-unused-vars
const withoutEta = (r) => { const { eta_base_minutes, eta_minutes, ...rest } = r; return rest; }; // eslint-disable-line no-unused-vars

export async function saveTimelineRows(rows) {
    if (!rows.length) return;
    try {
        for (let i = 0; i < rows.length; i += 200) {
            const chunk = rows.slice(i, i + 200);
            let { error } = await supabase.from('item_timeline').insert(chunk);
            if (error && isMissingColumn(error)) ({ error } = await supabase.from('item_timeline').insert(chunk.map(withoutBase)));
            if (error && isMissingColumn(error)) ({ error } = await supabase.from('item_timeline').insert(chunk.map(withoutEta)));
            if (error) throw error;
        }
    } catch (err) {
        console.error('Could not save item timeline:', err);
    }
}

const ETA_COLUMNS = 'item_name, portion, category, kitchen_id, is_parcel, qty, sent_at, served_at, token_no, bill_id, table_number, cleared_at';

// recent dish timings of a branch: cooking times per dish / kitchen + how good parcel estimates were
export async function fetchRecentTimings(branch, days = 28) {
    const since = new Date(Date.now() - days * 86400000).toISOString();
    const query = (cols) => supabase.from('item_timeline').select(cols)
        .eq('branch', branch).gte('cleared_at', since).not('sent_at', 'is', null)
        .order('cleared_at', { ascending: false }).limit(1000); // newest 1000 dishes (the server's row cap) are plenty
    let { data, error } = await query(`${ETA_COLUMNS}, eta_minutes, eta_base_minutes`);
    if (error && isMissingColumn(error)) ({ data, error } = await query(`${ETA_COLUMNS}, eta_minutes`));
    if (error && isMissingColumn(error)) ({ data, error } = await query(ETA_COLUMNS));
    if (error) throw error;
    return data || [];
}