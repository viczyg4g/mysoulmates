import React, { useState, useEffect } from 'react';
import {
  BarChart3,
  Calendar,
  RefreshCw,
  AlertCircle,
  TrendingUp,
  Info,
  Users,
  CheckCircle2,
  Percent
} from 'lucide-react';
import { getAdminCampaignStats } from '../../services/adminService';
import { CampaignStatsResult, CampaignStatItem } from '../../types/admin';

export const AdminCampaignsPage: React.FC = () => {
  const [period, setPeriod] = useState<'7d' | '30d'>('30d');
  const [stats, setStats] = useState<CampaignStatsResult | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchStats = async () => {
    setIsLoading(true);
    setError(null);
    const res = await getAdminCampaignStats(period);
    if (res.error) {
      setError(res.error);
    } else {
      setStats(res.data);
    }
    setIsLoading(false);
  };

  useEffect(() => {
    fetchStats();
  }, [period]);

  const totalLeads = stats?.rows.reduce((acc, r) => acc + r.leads, 0) ?? 0;
  const totalPaid = stats?.rows.reduce((acc, r) => acc + r.paid, 0) ?? 0;
  const overallConversion = totalLeads > 0 ? Number(((totalPaid / totalLeads) * 100).toFixed(1)) : 0;

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white rounded-2xl p-6 sm:p-7 border border-stone-200 shadow-sm">
        <div className="space-y-1">
          <span className="text-xs font-semibold text-rose-900 uppercase tracking-widest font-mono">
            Traffic & Conversion
          </span>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-stone-950">
            Campaign Performance
          </h1>
          <p className="text-xs sm:text-sm text-stone-500">
            UTM source and campaign attribution for quiz starts, leads, and paying members.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {/* Period Toggle */}
          <div className="flex items-center p-1 bg-stone-100 rounded-xl border border-stone-200 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setPeriod('7d')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                period === '7d'
                  ? 'bg-rose-900 text-white shadow-sm'
                  : 'text-stone-600 hover:text-stone-950'
              }`}
            >
              Last 7 Days
            </button>
            <button
              type="button"
              onClick={() => setPeriod('30d')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                period === '30d'
                  ? 'bg-rose-900 text-white shadow-sm'
                  : 'text-stone-600 hover:text-stone-950'
              }`}
            >
              Last 30 Days
            </button>
          </div>

          <button
            type="button"
            onClick={fetchStats}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-200 text-stone-700 hover:bg-stone-50 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
            title="Refresh statistics"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* TRUNCATED NOTICE */}
      {stats?.truncated && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-3">
          <Info className="w-5 h-5 text-amber-700 shrink-0" />
          <div>
            <p className="font-bold">Sample Limit Reached (5,000 leads)</p>
            <p className="text-[11px] text-amber-800 mt-0.5">
              Only the 5,000 most recent leads in this {period === '7d' ? '7-day' : '30-day'} window were analyzed to ensure quick server performance.
            </p>
          </div>
        </div>
      )}

      {/* SUMMARY KPI CARDS */}
      {!isLoading && stats && stats.rows.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white rounded-2xl p-5 border border-stone-200 shadow-sm flex items-center justify-between">
            <div>
              <span className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider block">
                Tracked Leads ({period})
              </span>
              <p className="font-serif text-2xl font-bold text-stone-950 mt-1">
                {totalLeads.toLocaleString()}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-stone-100 text-stone-700 flex items-center justify-center">
              <Users className="w-5 h-5" />
            </div>
          </div>

          <div className="bg-white rounded-2xl p-5 border border-stone-200 shadow-sm flex items-center justify-between">
            <div>
              <span className="text-[11px] font-semibold text-emerald-800 uppercase tracking-wider block">
                Paid Members ({period})
              </span>
              <p className="font-serif text-2xl font-bold text-emerald-950 mt-1">
                {totalPaid.toLocaleString()}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-800 flex items-center justify-center">
              <CheckCircle2 className="w-5 h-5" />
            </div>
          </div>

          <div className="bg-white rounded-2xl p-5 border border-stone-200 shadow-sm flex items-center justify-between">
            <div>
              <span className="text-[11px] font-semibold text-rose-900 uppercase tracking-wider block">
                Aggregate Conversion
              </span>
              <p className="font-serif text-2xl font-bold text-rose-950 mt-1">
                {overallConversion}%
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-900 flex items-center justify-center">
              <Percent className="w-5 h-5" />
            </div>
          </div>
        </div>
      )}

      {/* ERROR STATE */}
      {error && !isLoading && (
        <div className="bg-white rounded-2xl p-8 border border-rose-200 shadow-sm text-center space-y-3">
          <div className="w-10 h-10 rounded-full bg-rose-50 text-rose-800 mx-auto flex items-center justify-center">
            <AlertCircle className="w-5 h-5" />
          </div>
          <h3 className="font-serif text-lg font-bold text-stone-900">
            Failed to Load Campaign Analytics
          </h3>
          <p className="text-xs sm:text-sm text-stone-600 max-w-md mx-auto">{error}</p>
          <button
            type="button"
            onClick={fetchStats}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-900 text-white font-semibold text-xs cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* LOADING STATE */}
      {isLoading && (
        <div className="bg-white rounded-2xl p-12 border border-stone-200 shadow-sm text-center space-y-4">
          <div className="w-8 h-8 border-3 border-rose-900 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs text-stone-500 font-medium">
            Aggregating UTM attribution and conversion metrics…
          </p>
        </div>
      )}

      {/* EMPTY STATE */}
      {!isLoading && !error && stats?.rows.length === 0 && (
        <div className="bg-white rounded-2xl p-12 border border-stone-200 shadow-sm text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-stone-100 text-stone-400 mx-auto flex items-center justify-center">
            <BarChart3 className="w-6 h-6" />
          </div>
          <h3 className="font-serif text-lg font-bold text-stone-900">
            No Campaign Data Recorded
          </h3>
          <p className="text-xs sm:text-sm text-stone-500 max-w-sm mx-auto">
            No leads were captured within the last {period === '7d' ? '7' : '30'} days. Traffic attribution will appear here once visitors register through UTM links or direct visits.
          </p>
        </div>
      )}

      {/* PERFORMANCE TABLE */}
      {!isLoading && !error && stats && stats.rows.length > 0 && (
        <div className="bg-white rounded-2xl border border-stone-200 shadow-sm overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-stone-100 flex items-center justify-between">
            <div>
              <h2 className="font-serif text-lg font-bold text-stone-900">
                Top Acquisition Channels
              </h2>
              <p className="text-xs text-stone-500">
                Sorted by lead volume (Top 30 combinations).
              </p>
            </div>
            <span className="text-xs text-stone-400 font-mono">
              {stats.rows.length} active channels
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-stone-50/75 border-b border-stone-200 text-stone-600 font-semibold uppercase tracking-wider">
                  <th className="py-3.5 px-4">Source</th>
                  <th className="py-3.5 px-4">Campaign</th>
                  <th className="py-3.5 px-4 text-center">Leads</th>
                  <th className="py-3.5 px-4 text-center">Paid Members</th>
                  <th className="py-3.5 px-4 text-right">Conversion Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-stone-800">
                {stats.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-stone-50/60 transition-colors">
                    {/* Source */}
                    <td className="py-3.5 px-4">
                      <span className="font-mono font-bold text-stone-900 bg-stone-100 px-2 py-0.5 rounded border border-stone-200">
                        {row.source}
                      </span>
                    </td>

                    {/* Campaign */}
                    <td className="py-3.5 px-4 font-mono text-stone-700">
                      {row.campaign}
                    </td>

                    {/* Leads */}
                    <td className="py-3.5 px-4 text-center font-mono font-semibold text-stone-900">
                      {row.leads.toLocaleString()}
                    </td>

                    {/* Paid */}
                    <td className="py-3.5 px-4 text-center font-mono font-semibold text-emerald-800">
                      {row.paid.toLocaleString()}
                    </td>

                    {/* Conversion */}
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5 font-mono font-bold text-sm">
                        <span
                          className={`${
                            row.conversion_pct >= 10
                              ? 'text-emerald-700'
                              : row.conversion_pct > 0
                              ? 'text-stone-900'
                              : 'text-stone-400'
                          }`}
                        >
                          {row.conversion_pct}%
                        </span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminCampaignsPage;
