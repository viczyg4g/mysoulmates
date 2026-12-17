import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import {
  adminFetchIntentions,
  adminReorderIntentions,
  adminSaveIntention,
  adminSetIntentionActive,
  adminSetIntentionFeature,
  type AdminIntentionRow,
} from '../../services/intentions';

/**
 * Admin control for the Intention list.
 *
 * Nothing here deletes a row: "Remove" hides a choice, and "Put back" returns
 * it. Members who chose a hidden one keep it until they change it. Every change
 * is read live by the member app through the same functions.
 */
export const AdminIntentionsPage: React.FC = () => {
  const [rows, setRows] = useState<AdminIntentionRow[]>([]);
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editEmoji, setEditEmoji] = useState('');

  const [newLabel, setNewLabel] = useState('');
  const [newEmoji, setNewEmoji] = useState('💍');

  const load = useCallback(async () => {
    setError(null);
    const result = await adminFetchIntentions();
    if (result.error || !result.data) {
      setError(result.error || 'The intentions did not load.');
      setLoading(false);
      return;
    }
    setRows(result.data.rows);
    setEnabled(result.data.enabled);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const timer = window.setInterval(() => void load(), 30_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const flash = (message: string) => {
    setNotice(message);
    setError(null);
    window.setTimeout(() => setNotice(null), 4000);
  };

  const toggleFeature = async (next: boolean) => {
    if (busy || next === enabled) return;
    setBusy('feature');
    const result = await adminSetIntentionFeature(next);
    setBusy(null);
    if (!result.ok) {
      setError(result.error || 'Could not save the setting.');
      return;
    }
    setEnabled(next);
    flash(
      next
        ? 'Intentions are ON. The signup step, profile card, tags and Discover filter are back.'
        : 'Intentions are OFF. The signup step, profile card, tags and Discover filter are hidden.'
    );
  };

  const startEdit = (row: AdminIntentionRow) => {
    setEditingId(row.id);
    setEditLabel(row.label);
    setEditEmoji(row.emoji);
    setError(null);
  };

  const saveEdit = async (row: AdminIntentionRow) => {
    if (busy) return;
    setBusy(row.id);
    const result = await adminSaveIntention({
      id: row.id,
      label: editLabel,
      emoji: editEmoji,
      sortOrder: row.sort_order,
    });
    setBusy(null);
    if (!result.ok) {
      setError(result.error || 'Could not save this intention.');
      return;
    }
    setEditingId(null);
    await load();
    flash('Saved. Members see the new label and emoji right away.');
  };

  const toggleActive = async (row: AdminIntentionRow) => {
    if (busy) return;
    setBusy(row.id);
    const result = await adminSetIntentionActive(row.id, !row.active);
    setBusy(null);
    if (!result.ok) {
      setError(result.error || 'Could not change this intention.');
      return;
    }
    await load();
    flash(
      row.active
        ? `"${row.label}" is hidden. Members who chose it keep it until they change it.`
        : `"${row.label}" is back on the list.`
    );
  };

  const move = async (index: number, direction: -1 | 1) => {
    if (busy) return;
    const target = index + direction;
    if (target < 0 || target >= rows.length) return;

    const next = [...rows];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    setRows(next);

    setBusy('order');
    const result = await adminReorderIntentions(next.map((row) => row.id));
    setBusy(null);
    if (!result.ok) {
      setError(result.error || 'Could not save the new order.');
      await load();
      return;
    }
    flash('Order saved.');
  };

  const addIntention = async (event: React.FormEvent) => {
    event.preventDefault();
    const label = newLabel.trim();
    if (!label || busy) return;

    setBusy('add');
    const result = await adminSaveIntention({ label, emoji: newEmoji.trim() || '💍' });
    setBusy(null);
    if (!result.ok) {
      setError(result.error || 'Could not add that intention.');
      return;
    }
    setNewLabel('');
    setNewEmoji('💍');
    await load();
    flash(`"${label}" added. It is on the pickers now.`);
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <span className="font-mono text-xs font-semibold uppercase tracking-widest text-brand">
            Intention
          </span>
          <h1 className="font-display text-2xl font-bold text-ink sm:text-3xl">
            What members are looking for
          </h1>
          <p className="max-w-2xl text-[0.875rem] text-ink-muted">
            Add, rename, reorder or hide a choice. Hiding keeps every member's answer and their
            tag; it only leaves the pickers and the Discover filter.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="btn-secondary !min-h-[36px] !text-[0.75rem] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </header>

      {notice && (
        <div className="flex items-start gap-2 rounded-md border border-trust-soft bg-trust-soft px-4 py-3 text-[0.75rem] text-trust">
          <Sparkles className="mt-1 h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-md border border-brand-line bg-brand-soft px-4 py-3 text-[0.75rem] text-brand">
          <AlertCircle className="mt-1 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Master knob */}
      <section className="rounded-lg border border-hairline bg-raised p-4 shadow-raise sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[0.875rem] font-semibold text-ink">
              Intention feature:{' '}
              <span className={enabled ? 'text-trust' : 'text-brand'}>
                {enabled ? 'ON' : 'OFF'}
              </span>
            </p>
            <p className="text-[0.75rem] text-ink-muted">
              When it is off, the signup step, the My Profile card, the tags and the Discover
              filter are hidden. Every saved choice is kept.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void toggleFeature(true)}
              disabled={busy !== null || enabled}
              className="btn-primary !min-h-[36px] !text-[0.75rem] disabled:opacity-40"
            >
              {busy === 'feature' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              Turn on
            </button>
            <button
              type="button"
              onClick={() => void toggleFeature(false)}
              disabled={busy !== null || !enabled}
              className="btn-secondary !min-h-[36px] !text-[0.75rem] disabled:opacity-40"
            >
              Turn off
            </button>
          </div>
        </div>
      </section>

      {/* Add */}
      <section className="rounded-lg border border-hairline bg-raised p-4 shadow-raise sm:p-5">
        <h2 className="text-[0.875rem] font-semibold text-ink">Add an intention</h2>
        <form onSubmit={addIntention} className="mt-3 flex flex-wrap items-end gap-2">
          <label className="block w-20">
            <span className="mb-1 block text-[0.75rem] font-semibold uppercase tracking-[0.1em] text-ink-faint">
              Emoji
            </span>
            <input
              value={newEmoji}
              onChange={(event) => setNewEmoji(event.target.value.slice(0, 4))}
              className="h-10 w-full rounded-md border border-hairline-strong bg-raised px-3 text-center text-[1rem] text-ink focus:border-brand focus:outline-none"
              aria-label="New intention emoji"
            />
          </label>
          <label className="block min-w-[12rem] flex-1">
            <span className="mb-1 block text-[0.75rem] font-semibold uppercase tracking-[0.1em] text-ink-faint">
              Label
            </span>
            <input
              value={newLabel}
              onChange={(event) => setNewLabel(event.target.value.slice(0, 60))}
              placeholder="e.g. Ready for marriage"
              className="h-10 w-full rounded-md border border-hairline-strong bg-raised px-3 text-[0.875rem] text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none"
              aria-label="New intention label"
            />
          </label>
          <button
            type="submit"
            disabled={!newLabel.trim() || busy !== null}
            className="btn-primary !min-h-[40px] !text-[0.75rem] disabled:opacity-50"
          >
            {busy === 'add' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            Add
          </button>
        </form>
      </section>

      {/* The list */}
      <section className="rounded-lg border border-hairline bg-raised shadow-raise">
        <div className="flex items-center gap-2 border-b border-hairline px-4 py-3">
          <Tag className="h-4 w-4 text-brand" />
          <h2 className="text-[0.875rem] font-semibold text-ink">The list</h2>
          <span className="ml-auto font-mono text-[0.75rem] text-ink-faint">
            {rows.length} total · {rows.filter((row) => row.active).length} on
          </span>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-5 w-5 animate-spin text-brand" />
          </div>
        ) : rows.length === 0 ? (
          <p className="px-4 py-8 text-center text-[0.75rem] text-ink-muted">
            No intentions yet. Add the first one above.
          </p>
        ) : (
          <ul className="divide-y divide-hairline">
            {rows.map((row, index) => {
              const isEditing = editingId === row.id;
              const rowBusy = busy === row.id;
              return (
                <li key={row.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sunken text-[1rem]">
                      {row.emoji}
                    </span>

                    {isEditing ? (
                      <div className="flex min-w-[12rem] flex-1 flex-wrap items-center gap-2">
                        <input
                          value={editEmoji}
                          onChange={(event) => setEditEmoji(event.target.value.slice(0, 4))}
                          aria-label="Emoji"
                          className="h-9 w-16 rounded-md border border-hairline-strong bg-raised px-2 text-center text-[1rem] text-ink focus:border-brand focus:outline-none"
                        />
                        <input
                          value={editLabel}
                          onChange={(event) => setEditLabel(event.target.value.slice(0, 60))}
                          aria-label="Label"
                          className="h-9 min-w-[10rem] flex-1 rounded-md border border-hairline-strong bg-raised px-3 text-[0.875rem] text-ink focus:border-brand focus:outline-none"
                        />
                      </div>
                    ) : (
                      <div className="min-w-[10rem] flex-1">
                        <p
                          className={`text-[0.875rem] font-semibold ${
                            row.active ? 'text-ink' : 'text-ink-faint line-through'
                          }`}
                        >
                          {row.label}
                        </p>
                        <p className="text-[0.75rem] text-ink-faint">
                          {row.members} {row.members === 1 ? 'member chose' : 'members chose'} this
                          {row.active ? '' : ' · hidden'}
                        </p>
                      </div>
                    )}

                    <div className="flex items-center gap-2">
                      {isEditing ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void saveEdit(row)}
                            disabled={rowBusy || !editLabel.trim()}
                            className="inline-flex h-9 items-center gap-1 rounded-md bg-brand px-3 text-[0.75rem] font-semibold text-white disabled:opacity-50"
                          >
                            {rowBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            aria-label="Cancel editing"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-md text-ink-faint hover:bg-sunken"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => startEdit(row)}
                            aria-label={`Rename ${row.label}`}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-md text-ink-soft hover:bg-sunken"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void move(index, -1)}
                            disabled={index === 0 || busy !== null}
                            aria-label={`Move ${row.label} up`}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-md text-ink-soft hover:bg-sunken disabled:opacity-30"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void move(index, 1)}
                            disabled={index === rows.length - 1 || busy !== null}
                            aria-label={`Move ${row.label} down`}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-md text-ink-soft hover:bg-sunken disabled:opacity-30"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void toggleActive(row)}
                            disabled={rowBusy || busy === 'order'}
                            className={`inline-flex h-9 items-center gap-1 rounded-md border px-3 text-[0.75rem] font-semibold disabled:opacity-50 ${
                              row.active
                                ? 'border-hairline text-ink-soft hover:bg-sunken'
                                : 'border-trust-soft bg-trust-soft text-trust'
                            }`}
                          >
                            {rowBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : row.active ? (
                              <EyeOff className="h-3.5 w-3.5" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" />
                            )}
                            {row.active ? 'Remove' : 'Put back'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};

export default AdminIntentionsPage;
