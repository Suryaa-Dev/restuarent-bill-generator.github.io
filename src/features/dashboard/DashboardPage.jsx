import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, RefreshCw, MapPin, CalendarDays, Languages } from 'lucide-react';
import { BRANCH_OPTIONS, getSavedBranch, getSavedLanguage, saveLanguage } from '../../shared/utils/devicePrefs';
import { DashLangContext, dt, useDt } from '../../i18n/dashExtra';
import { useAuth } from '../auth/AuthProvider';
import { fetchCompletedBills } from '../../services/reportsService';
import { fetchMenuItems } from '../../services/menuService';
import { buildCategoryLookup } from '../menu/utils/menuUtils';
import { resolveRange, previousRange, formatISTTime, formatDateKey } from '../../shared/utils/time';
import { enrichBills, inr, num } from './utils/analytics';

import OverviewTab from './components/OverviewTab';
import TimeAnalyticsTab from './components/TimeAnalyticsTab';
import MenuIntelligenceTab from './components/MenuIntelligenceTab';
import CustomerInsightsTab from './components/CustomerInsightsTab';
import ParcelTab from './components/ParcelTab';
import ReportsTab from './components/ReportsTab';
import ServiceTimingTab from './components/ServiceTimingTab';
import ActiveDaysStrip from './components/ActiveDaysStrip';

const TABS = [
  { id: 'overview', label: 'Overview', icon: '📊' },
  { id: 'time', label: 'Time Analytics', icon: '⏰' },
  { id: 'menu', label: 'Menu Intelligence', icon: '🍽️' },
  { id: 'service', label: 'Service Speed', icon: '⏱️' },
  { id: 'parcel', label: 'Parcel Analysis', icon: '📦' },
  { id: 'customers', label: 'Customer Insights', icon: '👥' },
  { id: 'reports', label: 'Reports', icon: '📄' },
];

const RANGES = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'last7days', label: 'Last 7 Days' },
  { id: 'last30days', label: 'Last 30 Days' },
  { id: 'custom', label: 'Custom Range' },
];

const COLUMNS = 'id, branch, table_number, total, items, completed_at, is_parcel';

// Quick side-by-side branch comparison, shown only when "All Branches" is selected.
function BranchComparisonBar({ bills }) {
  const L = useDt();
  const byBranch = {};
  bills.forEach(bill => {
    const key = bill.branch || 'unknown';
    if (!byBranch[key]) byBranch[key] = { revenue: 0, orders: 0 };
    byBranch[key].revenue += parseFloat(bill.total) || 0;
    byBranch[key].orders += 1;
  });

  const rows = BRANCH_OPTIONS
    .map(b => ({ id: b.id, label: b.label.en, ...(byBranch[b.id] || { revenue: 0, orders: 0 }) }))
    .concat(
      Object.keys(byBranch)
        .filter(key => !BRANCH_OPTIONS.some(b => b.id === key))
        .map(key => ({ id: key, label: key, ...byBranch[key] }))
    );

  return (
    <div className="bg-white rounded-xl shadow-sm p-4">
      <h3 className="text-sm font-semibold text-gray-500 mb-3">{L('Branch Comparison')}</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {rows.map(row => (
          <div key={row.id} className="border border-gray-200 rounded-lg p-4 flex items-center justify-between">
            <div>
              <p className="font-bold text-gray-800">{row.label}</p>
              <p className="text-xs text-gray-500">{L('{n} orders', { n: num(row.orders) })}</p>
            </div>
            <p className="text-xl font-bold text-orange-600">{inr(row.revenue)}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const { branches, allBranches } = useAuth(); // branches this account may see
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('overview');
  // dashboard language: the same English / Marathi choice as the rest of the app
  const [lang, setLang] = useState(getSavedLanguage() === 'mr' ? 'mr' : 'en');
  const changeLang = (l) => { setLang(l); saveLanguage(l); };
  const L = (text, vars) => dt(text, lang, vars);
  const [dateRange, setDateRange] = useState('today');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [rawBills, setRawBills] = useState([]);
  const [rawPrevBills, setRawPrevBills] = useState([]);
  const [menuItems, setMenuItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastRefresh, setLastRefresh] = useState(new Date());
  // Default to this device's branch (set in the main app); 'all' combines both branches.
  const [selectedBranch, setSelectedBranch] = useState(getSavedBranch() || BRANCH_OPTIONS[0]?.id || 'all');

  const range = useMemo(
    () => resolveRange(dateRange, customStartDate, customEndDate),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dateRange, customStartDate, customEndDate, lastRefresh]
  );
  const prevRange = useMemo(() => previousRange(range), [range]);
  const customIncomplete = dateRange === 'custom' && !range;

  const requestId = useRef(0);

  // Pulls EVERY bill in [start, endExclusive) — paginated, so 1k / 5k / 20k bills all load.
  const fetchBillsBetween = useCallback(
    (r) => fetchCompletedBills({ range: r, branch: selectedBranch, columns: COLUMNS }),
    [selectedBranch]
  );

  const fetchData = useCallback(async ({ silent = false } = {}) => {
    const r = resolveRange(dateRange, customStartDate, customEndDate);
    if (!r) {
      setRawBills([]);
      setRawPrevBills([]);
      setLoading(false);
      return;
    }
    const id = ++requestId.current;
    try {
      if (!silent) setLoading(true);
      setError('');
      const [current, previous] = await Promise.all([
        fetchBillsBetween(r),
        fetchBillsBetween(previousRange(r)),
      ]);
      if (id !== requestId.current) return; // a newer request superseded this one
      setRawBills(current);
      setRawPrevBills(previous);
      setLastRefresh(new Date());
    } catch (err) {
      console.error('Error fetching data:', err);
      if (id === requestId.current) setError('load-failed');
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [dateRange, customStartDate, customEndDate, fetchBillsBetween]);

  useEffect(() => {
    fetchData();
    const interval = setInterval(() => fetchData({ silent: true }), 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [fetchData]);

  useEffect(() => {
    fetchMenuItems().then(({ items }) => setMenuItems(items));
  }, []);

  const categoryLookup = useMemo(() => buildCategoryLookup(menuItems), [menuItems]);
  const bills = useMemo(() => enrichBills(rawBills, categoryLookup), [rawBills, categoryLookup]);
  const prevBills = useMemo(() => enrichBills(rawPrevBills, categoryLookup), [rawPrevBills, categoryLookup]);

  const renderTabContent = () => {
    const props = { bills, prevBills, range, prevRange, dateRange, loading, menuItems, branch: selectedBranch, lang };
    switch (activeTab) {
      case 'time': return <TimeAnalyticsTab {...props} />;
      case 'menu': return <MenuIntelligenceTab {...props} />;
      case 'service': return <ServiceTimingTab {...props} />;
      case 'parcel': return <ParcelTab {...props} />;
      case 'customers': return <CustomerInsightsTab {...props} />;
      case 'reports': return <ReportsTab {...props} />;
      default: return <OverviewTab {...props} />;
    }
  };

  const showEmpty = !loading && !error && !customIncomplete && bills.length === 0;

  const pill = (active) => `shrink-0 px-3 py-1.5 rounded-full text-sm font-semibold transition-colors ${active
    ? 'bg-orange-500 text-white shadow-sm' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`;

  return (
    <DashLangContext.Provider value={lang}>
    <div className="min-h-screen bg-gray-50 pb-8">
      {/* Header: title + language + refresh / branch + period / tabs */}
      <header className="bg-white shadow-sm sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-3 sm:px-4 pt-3">
          {/* row 1 */}
          <div className="flex items-center gap-2 sm:gap-3">
            <button onClick={() => navigate('/')} aria-label={L('Back')} className="p-2 -ml-1 rounded-full hover:bg-gray-100 shrink-0">
              <ArrowLeft size={22} />
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="text-lg sm:text-2xl font-bold text-gray-900 leading-tight truncate">{L('Sales Dashboard')}</h1>
              <p className="text-xs sm:text-sm text-gray-500 truncate">
                {range && <>{formatDateKey(range.startKey)}{range.days > 1 && <> – {formatDateKey(range.endKey)}</>} · {L('{n} bills', { n: num(bills.length) })} · </>}
                {L('Updated {t}', { t: formatISTTime(lastRefresh) })}
              </p>
            </div>
            <div className="flex items-center rounded-full bg-gray-100 p-0.5 shrink-0" role="radiogroup" aria-label="Language / भाषा">
              <Languages size={15} className="mx-1.5 text-gray-400 hidden sm:block" />
              {[['en', 'EN'], ['mr', 'मराठी']].map(([id, label]) => (
                <button
                  key={id}
                  role="radio"
                  aria-checked={lang === id}
                  onClick={() => changeLang(id)}
                  className={`px-2.5 py-1 rounded-full text-xs sm:text-sm font-bold transition-colors ${lang === id ? 'bg-white text-orange-600 shadow-sm' : 'text-gray-500'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              onClick={() => fetchData()}
              disabled={loading}
              className="p-2 rounded-full hover:bg-gray-100 transition-colors disabled:opacity-50 shrink-0"
              title={L('Refresh data')}
              aria-label={L('Refresh data')}
            >
              <RefreshCw size={20} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>

          {/* row 2: branch + period */}
          <div className="flex items-center gap-2 mt-3 overflow-x-auto scrollbar-hide pb-1">
            <label className="shrink-0 flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-full border border-gray-300 bg-white focus-within:ring-2 focus-within:ring-orange-400">
              <MapPin size={15} className="text-orange-500" />
              <select
                value={selectedBranch}
                onChange={(e) => setSelectedBranch(e.target.value)}
                className="bg-transparent text-sm font-semibold text-gray-800 focus:outline-none pr-1 max-w-[9.5rem] sm:max-w-none truncate"
                aria-label={L('Branch')}
              >
                {BRANCH_OPTIONS.filter(b => branches.includes(b.id)).map(b => (
                  <option key={b.id} value={b.id}>{b.label[lang] || b.label.en}</option>
                ))}
                {allBranches && <option value="all">{L('All Branches (Combined)')}</option>}
              </select>
            </label>
            <span className="shrink-0 w-px h-6 bg-gray-200" aria-hidden="true" />
            <CalendarDays size={16} className="shrink-0 text-gray-400" />
            {RANGES.map(r => (
              <button key={r.id} onClick={() => setDateRange(r.id)} className={pill(dateRange === r.id)}>{L(r.label)}</button>
            ))}
          </div>
          {dateRange === 'custom' && (
            <div className="flex items-center gap-2 mt-2">
              <input
                type="date"
                value={customStartDate}
                max={customEndDate || undefined}
                onChange={(e) => setCustomStartDate(e.target.value)}
                className="flex-1 sm:flex-none px-3 py-1.5 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
              <span className="text-gray-400 text-sm">{L('to')}</span>
              <input
                type="date"
                value={customEndDate}
                min={customStartDate || undefined}
                onChange={(e) => setCustomEndDate(e.target.value)}
                className="flex-1 sm:flex-none px-3 py-1.5 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>
          )}

          {/* row 3: tabs */}
          <nav className="flex gap-1 mt-2 overflow-x-auto scrollbar-hide -mx-3 sm:-mx-4 px-3 sm:px-4 border-t border-gray-100">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                aria-current={activeTab === tab.id ? 'page' : undefined}
                className={`flex items-center gap-1.5 px-3 py-2.5 whitespace-nowrap text-sm font-semibold border-b-2 transition-colors ${
                  activeTab === tab.id ? 'border-orange-500 text-orange-600' : 'border-transparent text-gray-500 hover:text-gray-800'
                }`}
              >
                <span aria-hidden="true">{tab.icon}</span>
                <span>{L(tab.label)}</span>
              </button>
            ))}
          </nav>
        </div>
      </header>

      {/* active days (10+ bills), below the tabs; uses the dashboard's date filter for the custom count */}
      <ActiveDaysStrip
        branch={selectedBranch}
        refreshKey={lastRefresh}
        dateRange={dateRange}
        range={range}
        bills={bills}
        loading={loading}
      />

      {selectedBranch === 'all' && !loading && bills.length > 0 && (
        <div className="max-w-7xl mx-auto px-4 mt-6">
          <BranchComparisonBar bills={bills} />
        </div>
      )}

      <div className="max-w-7xl mx-auto px-4 mt-6">
        {error && (
          <div className="mb-4 p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">{L('Could not load data. Check your connection and try Refresh.')}</div>
        )}

        {customIncomplete ? (
          <div className="text-center py-16 text-gray-500 bg-white rounded-xl border border-gray-200">
            {L('Pick a start and an end date to see that period.')}
          </div>
        ) : showEmpty && activeTab !== 'reports' ? (
          <div className="text-center py-16 bg-white rounded-xl border border-gray-200">
            <p className="text-lg font-semibold text-gray-700">{L('No completed bills in this period')}</p>
            <p className="text-sm text-gray-500 mt-1">{L('Try a different date range or branch.')}</p>
          </div>
        ) : (
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              transition={{ duration: 0.3 }}
            >
              {renderTabContent()}
            </motion.div>
          </AnimatePresence>
        )}
      </div>
    </div>
    </DashLangContext.Provider>
  );
}