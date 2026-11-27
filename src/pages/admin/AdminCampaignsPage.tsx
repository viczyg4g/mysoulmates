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
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-raised rounded-lg p-6 sm:p-7 border border-hairline shadow-raise">
        <div className="space-y-1">
          <span className="text-xs font-semibold text-brand uppercase tracking-widest font-mono">
            Traffic & Conversion
          </span>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-ink">
            Campaign Performance
          </h1>
          <p className="text-xs sm:text-sm text-sunken0">
            UTM source and campaign attribution for quiz starts, leads, and paying members.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {/* Period Toggle */}
          <div className="flex items-center p-1 bg-sunken rounded-md border border-hairline text-xs font-semibold">
            <button
              type="button"
              onClick={() => setPeriod('7d')}
              className={`px-3 py-1.5 rounded-md transition-all cursor-pointer ${
                period === '7d'
                  ? 'bg-brand text-white shadow-raise'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              Last 7 Days
            </button>
            <button
              type="button"
              onClick={() => setPeriod('30d')}
              className={`px-3 py-1.5 rounded-md transition-all cursor-pointer ${
                period === '30d'
                  ? 'bg-brand text-white shadow-raise'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              Last 30 Days
            </button>
          </div>

          <button
            type="button"
            onClick={fetchStats}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-hairline text-ink-soft hover:bg-sunken text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
            title="Refresh statistics"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* TRUNCATED NOTICE */}
      {stats?.truncated && (
        <div className="p-4 rounded-lg bg-gold-soft border border-gold-line text-gold text-xs flex items-center gap-3">
          <Info className="w-5 h-5 text-gold shrink-0" />
          <div>
            <p className="font-bold">Sample Limit Reached (5,000 leads)</p>
            <p className="text-[11px] text-gold mt-0.5">
              Only the 5,000 most recent leads in this {period === '7d' ? '7-day' : '30-day'} window were analyzed to ensure quick server performance.
            </p>
          </div>
        </div>
      )}

      {/* SUMMARY KPI CARDS */}
      {!isLoading && stats && stats.rows.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-raised rounded-lg p-5 border border-hairline shadow-raise flex items-center justify-between">
            <div>
              <span className="text-[11px] font-semibold text-sunken0 uppercase tracking-wider block">
                Tracked Leads ({period})
              </span>
              <p className="font-serif text-2xl font-bold text-ink mt-1">
                {totalLeads.toLocaleString()}
              </p>
            </div>
            <div className="w-10 h-10 rounded-md bg-sunken text-ink-soft flex items-center justify-center">
              <Users className="w-5 h-5" />
            </div>
          </div>

          <div className="bg-raised rounded-lg p-5 border border-hairline shadow-raise flex items-center justify-between">
            <div>
              <span className="text-[11px] font-semibold text-trust uppercase tracking-wider block">
                Paid Members ({period})
              </span>
              <p className="font-serif text-2xl font-bold text-emerald-950 mt-1">
                {totalPaid.toLocaleString()}
              </p>
            </div>
            <div className="w-10 h-10 rounded-md bg-trust-soft text-trust flex items-center justify-center">
              <CheckCircle2 className="w-5 h-5" />
            </div>
          </div>

          <div className="bg-raised rounded-lg p-5 border border-hairline shadow-raise flex items-center justify-between">
            <div>
              <span className="text-[11px] font-semibold text-brand uppercase tracking-wider block">
                Aggregate Conversion
              </span>
              <p className="font-serif text-2xl font-bold text-brand-deep mt-1">
                {overallConversion}%
              </p>
            </div>
            <div className="w-10 h-10 rounded-md bg-brand-soft text-brand flex items-center justify-center">
              <Percent className="w-5 h-5" />
            </div>
          </div>
        </div>
      )}

      {/* ERROR STATE */}
      {error && !isLoading && (
        <div className="bg-raised rounded-lg p-8 border border-brand-line shadow-raise text-center space-y-3">
          <div className="w-10 h-10 rounded-full bg-brand-soft text-brand mx-auto flex items-center justify-center">
            <AlertCircle className="w-5 h-5" />
          </div>
          <h3 className="font-serif text-lg font-bold text-ink">
            Failed to Load Campaign Analytics
          </h3>
          <p className="text-xs sm:text-sm text-ink-muted max-w-md mx-auto">{error}</p>
          <button
            type="button"
            onClick={fetchStats}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-ink text-white font-semibold text-xs cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* LOADING STATE */}
      {isLoading && (
        <div className="bg-raised rounded-lg p-12 border border-hairline shadow-raise text-center space-y-4">
          <div className="w-8 h-8 border-3 border-brand border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs text-sunken0 font-medium">
            Aggregating UTM attribution and conversion metrics…
          </p>
        </div>
      )}

      {/* EMPTY STATE */}
      {!isLoading && !error && stats?.rows.length === 0 && (
        <div className="bg-raised rounded-lg p-12 border border-hairline shadow-raise text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-sunken text-ink-faint mx-auto flex items-center justify-center">
            <BarChart3 className="w-6 h-6" />
          </div>
          <h3 className="font-serif text-lg font-bold text-ink">
            No Campaign Data Recorded
          </h3>
          <p className="text-xs sm:text-sm text-sunken0 max-w-sm mx-auto">
            No leads were captured within the last {period === '7d' ? '7' : '30'} days. Traffic attribution will appear here once visitors register through UTM links or direct visits.
          </p>
        </div>
      )}

      {/* PERFORMANCE TABLE */}
      {!isLoading && !error && stats && stats.rows.length > 0 && (
        <div className="bg-raised rounded-lg border border-hairline shadow-raise overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-sunken flex items-center justify-between">
            <div>
              <h2 className="font-serif text-lg font-bold text-ink">
                Top Acquisition Channels
              </h2>
              <p className="text-xs text-sunken0">
                Sorted by lead volume (Top 30 combinations).
              </p>
            </div>
            <span className="text-xs text-ink-faint font-mono">
              {stats.rows.length} active channels
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-sunken/75 border-b border-hairline text-ink-muted font-semibold uppercase tracking-wider">
                  <th className="py-3.5 px-4">Source</th>
                  <th className="py-3.5 px-4">Campaign</th>
                  <th className="py-3.5 px-4 text-center">Leads</th>
                  <th className="py-3.5 px-4 text-center">Paid Members</th>
                  <th className="py-3.5 px-4 text-right">Conversion Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sunken text-ink-soft">
                {stats.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-sunken/60 transition-colors">
                    {/* Source */}
                    <td className="py-3.5 px-4">
                      <span className="font-mono font-bold text-ink bg-sunken px-2 py-0.5 rounded border border-hairline">
                        {row.source}
                      </span>
                    </td>

                    {/* Campaign */}
                    <td className="py-3.5 px-4 font-mono text-ink-soft">
                      {row.campaign}
                    </td>

                    {/* Leads */}
                    <td className="py-3.5 px-4 text-center font-mono font-semibold text-ink">
                      {row.leads.toLocaleString()}
                    </td>

                    {/* Paid */}
                    <td className="py-3.5 px-4 text-center font-mono font-semibold text-trust">
                      {row.paid.toLocaleString()}
                    </td>

                    {/* Conversion */}
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5 font-mono font-bold text-sm">
                        <span
                          className={`${
                            row.conversion_pct >= 10
                              ? 'text-trust'
                              : row.conversion_pct > 0
                              ? 'text-ink'
                              : 'text-ink-faint'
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
