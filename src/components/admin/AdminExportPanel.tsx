import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Download,
  FileSpreadsheet,
  Loader2,
  Mail,
  RefreshCw,
} from 'lucide-react';
import { RESIDENCE_OPTIONS } from '../../constants/profileOptions';
import {
  EXPORT_FIELDS,
  buildExportMatrix,
  buildXlsxBlob,
  downloadBlob,
  emailQuality,
  fetchExportMembers,
  toCsv,
  type ExportField,
  type ExportMemberRow,
} from '../../services/adminExport';

type DateMode = 'all' | 'between' | 'before' | 'after';
type PlanFilter = 'all' | 'paid' | 'unpaid';
type ActivityFilter = 'all' | 'active' | 'inactive';
type QualityFilter = 'all' | 'good' | 'bad';
type LimitMode = 'all' | 'first' | 'recent';
type ExportFormat = 'csv' | 'xlsx';

const ACTIVE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

const SELECT_CLASS =
  'rounded-sm border border-hairline bg-raised px-2.5 py-2 text-[0.75rem] text-ink outline-none';
const DATE_CLASS =
  'rounded-sm border border-hairline bg-raised px-2.5 py-1.5 text-[0.75rem] text-ink outline-none';

export const AdminExportPanel: React.FC = () => {
  const [members, setMembers] = useState<ExportMemberRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  // Fields
  const [selectedFields, setSelectedFields] = useState<ExportField[]>(['email', 'name']);

  // Who
  const [dateMode, setDateMode] = useState<DateMode>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [dateBefore, setDateBefore] = useState('');
  const [dateAfter, setDateAfter] = useState('');
  const [plan, setPlan] = useState<PlanFilter>('all');
  const [activity, setActivity] = useState<ActivityFilter>('all');
  const [stateFilter, setStateFilter] = useState('all');
  const [quality, setQuality] = useState<QualityFilter>('all');
  const [limitMode, setLimitMode] = useState<LimitMode>('all');
  const [limitN, setLimitN] = useState('50');

  // Dedupe + format
  const [dedupe, setDedupe] = useState(true);
  const [format, setFormat] = useState<ExportFormat>('csv');

  const load = async () => {
    setLoading(true);
    setError(null);
    const res = await fetchExportMembers();
    setMembers(res.rows);
    setError(res.error);
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, []);

  const { rows, duplicatesRemoved } = useMemo(() => {
    const now = Date.now();

    let list = members.filter((member) => {
      const joinedDate = member.joined_at ? member.joined_at.slice(0, 10) : '';

      if (dateMode === 'between') {
        if (dateFrom && (!joinedDate || joinedDate < dateFrom)) return false;
        if (dateTo && (!joinedDate || joinedDate > dateTo)) return false;
      } else if (dateMode === 'before') {
        if (dateBefore && (!joinedDate || joinedDate >= dateBefore)) return false;
      } else if (dateMode === 'after') {
        if (dateAfter && (!joinedDate || joinedDate <= dateAfter)) return false;
      }

      const paid = member.account_status === 'active';
      if (plan === 'paid' && !paid) return false;
      if (plan === 'unpaid' && paid) return false;

      const lastActive = member.last_active_at
        ? new Date(member.last_active_at).getTime()
        : null;
      const isActive =
        lastActive !== null && !Number.isNaN(lastActive) && now - lastActive <= ACTIVE_WINDOW_MS;
      if (activity === 'active' && !isActive) return false;
      if (activity === 'inactive' && isActive) return false;

      if (
        stateFilter !== 'all' &&
        member.state.trim().toLowerCase() !== stateFilter.trim().toLowerCase()
      ) {
        return false;
      }

      if (quality !== 'all') {
        const q = emailQuality(member.email);
        if (quality === 'good' && q !== 'good') return false;
        if (quality === 'bad' && q !== 'bad') return false;
      }

      return true;
    });

    // Dedupe by email (case-insensitive). Rows without an email stay.
    let removed = 0;
    if (dedupe) {
      const seen = new Set<string>();
      const unique: ExportMemberRow[] = [];
      for (const member of list) {
        const email = member.email.trim().toLowerCase();
        if (email) {
          if (seen.has(email)) {
            removed += 1;
            continue;
          }
          seen.add(email);
        }
        unique.push(member);
      }
      list = unique;
    }

    const byNewest = (a: ExportMemberRow, b: ExportMemberRow) => {
      const at = a.joined_at ? new Date(a.joined_at).getTime() : 0;
      const bt = b.joined_at ? new Date(b.joined_at).getTime() : 0;
      return bt - at;
    };
    const byOldest = (a: ExportMemberRow, b: ExportMemberRow) => -byNewest(a, b);

    const n = parseInt(limitN, 10);
    if (limitMode === 'recent' && Number.isFinite(n) && n > 0) {
      list = [...list].sort(byNewest).slice(0, n);
    } else if (limitMode === 'first' && Number.isFinite(n) && n > 0) {
      list = [...list].sort(byOldest).slice(0, n);
    } else {
      list = [...list].sort(byNewest);
    }

    return { rows: list, duplicatesRemoved: removed };
  }, [
    members,
    dateMode,
    dateFrom,
    dateTo,
    dateBefore,
    dateAfter,
    plan,
    activity,
    stateFilter,
    quality,
    dedupe,
    limitMode,
    limitN,
  ]);

  const orderedFields = useMemo(
    () => EXPORT_FIELDS.map((field) => field.key).filter((key) => selectedFields.includes(key)),
    [selectedFields]
  );

  const uniqueEmails = useMemo(() => {
    const seen = new Set<string>();
    const emails: string[] = [];
    for (const member of members) {
      const email = member.email.trim();
      if (!email) continue;
      const key = email.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      emails.push(email);
    }
    return emails;
  }, [members]);

  const toggleField = (key: ExportField) => {
    setSelectedFields((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  };

  const stamp = () => new Date().toISOString().slice(0, 10);

  const runExport = async () => {
    if (exporting || orderedFields.length === 0 || rows.length === 0) return;
    setExporting(true);
    try {
      const matrix = buildExportMatrix(rows, orderedFields);
      if (format === 'xlsx') {
        downloadBlob(buildXlsxBlob(matrix), `mysoulmates-members-${stamp()}.xlsx`);
      } else {
        const csv = `\uFEFF${toCsv(matrix)}`;
        downloadBlob(
          new Blob([csv], { type: 'text/csv;charset=utf-8' }),
          `mysoulmates-members-${stamp()}.csv`
        );
      }
    } finally {
      setExporting(false);
    }
  };

  const exportAllEmails = () => {
    const csv = `\uFEFF${toCsv([['email'], ...uniqueEmails.map((email) => [email])])}`;
    downloadBlob(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      `mysoulmates-emails-${stamp()}.csv`
    );
  };

  const canExport = orderedFields.length > 0 && rows.length > 0 && !exporting;

  return (
    <section className="rounded-lg border border-hairline bg-raised p-5 shadow-raise sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[0.75rem] font-semibold uppercase tracking-wider text-ink-faint font-mono">
            Export
          </p>
          <h2 className="mt-1 flex items-center gap-2 font-display text-xl font-bold text-ink">
            <FileSpreadsheet className="h-4 w-4 text-brand" /> Export Members
          </h2>
          <p className="mt-1 max-w-2xl text-[0.75rem] text-ink-muted">
            Pick fields and filters, then download a CSV or Excel file. Admin only.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-md border border-hairline px-3 py-2 text-[0.75rem] font-semibold text-ink-soft hover:bg-sunken disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={exportAllEmails}
            disabled={loading || uniqueEmails.length === 0}
            className="inline-flex items-center gap-2 rounded-md bg-brand px-3 py-2 text-[0.75rem] font-semibold text-white hover:bg-brand-deep disabled:opacity-50"
            title="One-click download of every unique email address as CSV"
          >
            <Mail className="h-3.5 w-3.5 text-gold-soft" />
            Export all emails (CSV)
          </button>
        </div>
      </div>

      {error && (
        <div className="mt-4 flex items-start gap-2 rounded-md border border-brand-line bg-brand-soft px-4 py-3 text-[0.75rem] text-brand">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && members.length === 0 ? (
        <div className="flex items-center justify-center py-10">
          <Loader2 className="h-5 w-5 animate-spin text-brand" />
        </div>
      ) : (
        <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* CHOOSE FIELDS */}
          <div className="rounded-lg border border-hairline bg-ivory/50 p-4">
            <h3 className="text-[0.75rem] font-semibold uppercase tracking-wider text-ink-faint">
              1. Choose fields
            </h3>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {EXPORT_FIELDS.map((field) => (
                <label
                  key={field.key}
                  className="flex min-h-[32px] cursor-pointer items-center gap-2 text-[0.75rem] font-medium text-ink"
                >
                  <input
                    type="checkbox"
                    checked={selectedFields.includes(field.key)}
                    onChange={() => toggleField(field.key)}
                    className="h-4 w-4"
                  />
                  {field.label}
                </label>
              ))}
            </div>
            <p className="mt-3 text-[0.75rem] text-ink-faint">
              The file contains only the fields you tick.
            </p>
          </div>

          {/* WHO TO EXPORT */}
          <div className="rounded-lg border border-hairline bg-ivory/50 p-4 lg:col-span-2">
            <h3 className="text-[0.75rem] font-semibold uppercase tracking-wider text-ink-faint">
              2. Who to export
            </h3>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <label className="block text-[0.75rem] font-semibold text-ink-soft">
                  Date range
                  <select
                    value={dateMode}
                    onChange={(event) => setDateMode(event.target.value as DateMode)}
                    className={`mt-1 block w-full ${SELECT_CLASS}`}
                  >
                    <option value="all">All time</option>
                    <option value="between">Joined between</option>
                    <option value="before">Joined before</option>
                    <option value="after">Joined after</option>
                  </select>
                </label>
                {dateMode === 'between' && (
                  <div className="flex items-center gap-2">
                    <input
                      type="date"
                      value={dateFrom}
                      onChange={(event) => setDateFrom(event.target.value)}
                      aria-label="From date"
                      className={DATE_CLASS}
                    />
                    <span className="text-[0.75rem] text-ink-faint">to</span>
                    <input
                      type="date"
                      value={dateTo}
                      onChange={(event) => setDateTo(event.target.value)}
                      aria-label="To date"
                      className={DATE_CLASS}
                    />
                  </div>
                )}
                {dateMode === 'before' && (
                  <input
                    type="date"
                    value={dateBefore}
                    onChange={(event) => setDateBefore(event.target.value)}
                    aria-label="Joined before date"
                    className={DATE_CLASS}
                  />
                )}
                {dateMode === 'after' && (
                  <input
                    type="date"
                    value={dateAfter}
                    onChange={(event) => setDateAfter(event.target.value)}
                    aria-label="Joined after date"
                    className={DATE_CLASS}
                  />
                )}
              </div>

              <label className="block text-[0.75rem] font-semibold text-ink-soft">
                Plan
                <select
                  value={plan}
                  onChange={(event) => setPlan(event.target.value as PlanFilter)}
                  className={`mt-1 block w-full ${SELECT_CLASS}`}
                >
                  <option value="all">All</option>
                  <option value="paid">Paid only</option>
                  <option value="unpaid">Unpaid only</option>
                </select>
              </label>

              <label className="block text-[0.75rem] font-semibold text-ink-soft">
                Activity
                <select
                  value={activity}
                  onChange={(event) => setActivity(event.target.value as ActivityFilter)}
                  className={`mt-1 block w-full ${SELECT_CLASS}`}
                >
                  <option value="all">All</option>
                  <option value="active">Active (last 30 days)</option>
                  <option value="inactive">Inactive</option>
                </select>
              </label>

              <label className="block text-[0.75rem] font-semibold text-ink-soft">
                State/location
                <select
                  value={stateFilter}
                  onChange={(event) => setStateFilter(event.target.value)}
                  className={`mt-1 block w-full ${SELECT_CLASS}`}
                >
                  <option value="all">All</option>
                  {RESIDENCE_OPTIONS.map((state) => (
                    <option key={state} value={state}>
                      {state}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-[0.75rem] font-semibold text-ink-soft">
                Email quality
                <select
                  value={quality}
                  onChange={(event) => setQuality(event.target.value as QualityFilter)}
                  className={`mt-1 block w-full ${SELECT_CLASS}`}
                >
                  <option value="all">All</option>
                  <option value="good">Good emails only</option>
                  <option value="bad">Bad emails only</option>
                </select>
                <span className="mt-1 block text-[0.75rem] font-normal text-ink-faint">
                  Bounce data is not tracked yet. Good/bad is judged by email format only;
                  empty addresses are labeled unverified.
                </span>
              </label>

              <div className="space-y-2">
                <label className="block text-[0.75rem] font-semibold text-ink-soft">
                  Limit
                  <select
                    value={limitMode}
                    onChange={(event) => setLimitMode(event.target.value as LimitMode)}
                    className={`mt-1 block w-full ${SELECT_CLASS}`}
                  >
                    <option value="all">All</option>
                    <option value="first">First N (oldest)</option>
                    <option value="recent">Most recent N (newest)</option>
                  </select>
                </label>
                {limitMode !== 'all' && (
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={limitN}
                    onChange={(event) => setLimitN(event.target.value)}
                    aria-label="Number of members"
                    placeholder="N"
                    className={`w-full ${DATE_CLASS}`}
                  />
                )}
              </div>
            </div>
          </div>

          {/* DEDUPE + FORMAT */}
          <div className="rounded-lg border border-hairline bg-ivory/50 p-4 lg:col-span-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex cursor-pointer items-center gap-2 text-[0.75rem] font-semibold text-ink">
                <input
                  type="checkbox"
                  checked={dedupe}
                  onChange={(event) => setDedupe(event.target.checked)}
                  className="h-4 w-4"
                />
                Remove duplicate emails automatically
              </label>
              <div className="flex items-center gap-3">
                <span className="text-[0.75rem] font-semibold text-ink-soft">Format</span>
                {(['csv', 'xlsx'] as ExportFormat[]).map((option) => (
                  <label
                    key={option}
                    className="flex cursor-pointer items-center gap-1.5 text-[0.75rem] font-medium text-ink"
                  >
                    <input
                      type="radio"
                      name="export-format"
                      checked={format === option}
                      onChange={() => setFormat(option)}
                      className="h-4 w-4"
                    />
                    {option === 'csv' ? 'CSV' : 'Excel (.xlsx)'}
                  </label>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* COUNT + EXPORT */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-4">
        <div>
          <p className="text-[0.875rem] font-semibold text-ink">
            {loading && members.length === 0
              ? 'Counting members…'
              : `This will export ${rows.length.toLocaleString()} member${rows.length === 1 ? '' : 's'}`}
          </p>
          <p className="mt-0.5 text-[0.75rem] text-ink-faint">
            {members.length.toLocaleString()} registered account{members.length === 1 ? '' : 's'} loaded
            {dedupe && duplicatesRemoved > 0
              ? ` · ${duplicatesRemoved.toLocaleString()} duplicate email${duplicatesRemoved === 1 ? '' : 's'} removed`
              : ''}
            {orderedFields.length === 0 ? ' · tick at least one field' : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void runExport()}
          disabled={!canExport}
          className="inline-flex items-center gap-2 rounded-md bg-brand px-4 py-3 text-[0.75rem] font-semibold text-white shadow-raise transition-colors hover:bg-brand-deep disabled:opacity-50"
        >
          {exporting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Download className="h-4 w-4 text-gold-soft" />
          )}
          Export {format === 'xlsx' ? 'Excel (.xlsx)' : 'CSV'}
        </button>
      </div>
    </section>
  );
};

export default AdminExportPanel;
