/**
 * Admin · Chat controls.
 *
 * Every switch and number here is a row in `app_settings`, read on each request,
 * so a change takes effect with no redeploy. The master switch ships OFF.
 */

import React, { useEffect, useState } from 'react';
import { Loader2, MessageCircle } from 'lucide-react';
import {
  fetchAdminChatSettings,
  setAdminChatSetting,
  type AdminChatSettings,
  type ChatSettingKey,
} from '../../services/chat';

function Toggle({
  label,
  hint,
  value,
  disabled,
  onChange,
}: {
  label: string;
  hint: string;
  value: boolean;
  disabled: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-sunken py-3 last:border-b-0">
      <div className="min-w-0">
        <p className="text-[0.75rem] font-semibold text-ink">{label}</p>
        <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-muted">{hint}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={value}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!value)}
        className={`relative mt-1 h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
          value ? 'bg-brand' : 'bg-sunken'
        }`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
            value ? 'left-[22px]' : 'left-0.5'
          }`}
        />
      </button>
    </div>
  );
}

function DayField({
  label,
  hint,
  value,
  disabled,
  onSave,
}: {
  label: string;
  hint: string;
  value: number;
  disabled: boolean;
  onSave: (next: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  return (
    <div className="flex items-start justify-between gap-4 border-b border-sunken py-3 last:border-b-0">
      <div className="min-w-0">
        <p className="text-[0.75rem] font-semibold text-ink">{label}</p>
        <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-muted">{hint}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <input
          type="number"
          min={0}
          max={365}
          value={draft}
          disabled={disabled}
          onChange={(event) => setDraft(event.target.value)}
          aria-label={label}
          className="w-16 rounded-md border border-hairline-strong bg-raised px-2 py-2 text-center text-[0.75rem] text-ink focus:border-brand focus:outline-none disabled:opacity-50"
        />
        <button
          type="button"
          disabled={disabled || draft === String(value)}
          onClick={() => onSave(Math.max(0, Math.min(365, Number(draft) || 0)))}
          className="rounded-md border border-hairline px-3 py-2 text-[0.75rem] font-semibold text-ink-soft hover:bg-sunken disabled:opacity-40"
        >
          Save
        </button>
      </div>
    </div>
  );
}

export const ChatControls: React.FC = () => {
  const [settings, setSettings] = useState<AdminChatSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await fetchAdminChatSettings();
      if (data) {
        setSettings(data);
      } else {
        console.error('fetchAdminChatSettings returned null');
        setLoadError('Could not load the chat settings. Check the browser console for details.');
      }
    } catch (err) {
      console.error('fetchAdminChatSettings threw', err);
      setLoadError(err instanceof Error ? err.message : 'Could not load the chat settings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const save = async (key: ChatSettingKey, value: string, patch: Partial<AdminChatSettings>) => {
    if (!settings || busy) return;
    setBusy(true);
    setNote(null);
    const result = await setAdminChatSetting(key, value);
    if (result.ok) {
      setSettings({ ...settings, ...patch });
      setNote('Saved. It applies to members immediately.');
    } else {
      setNote(result.message || 'Could not save the setting.');
    }
    setBusy(false);
  };

  if (loading) {
    return (
      <div className="rounded-lg border border-hairline bg-raised p-5 shadow-raise sm:p-6">
        <p className="text-[0.75rem] text-ink-muted">Loading chat controls…</p>
      </div>
    );
  }

  if (!settings) {
    return (
      <div className="rounded-lg border border-hairline bg-raised p-5 shadow-raise sm:p-6">
        <p className="text-[0.75rem] text-ink-muted">
          {loadError ?? 'Chat controls are unavailable.'}
        </p>
        <button
          type="button"
          onClick={() => void load()}
          className="mt-3 rounded-md border border-hairline px-3 py-2 text-[0.75rem] font-semibold text-ink-soft hover:bg-sunken"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-hairline bg-raised p-5 shadow-raise sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[0.75rem] font-semibold text-ink-faint uppercase tracking-wider font-mono">
            Chat controls
          </p>
          <h2 className="mt-1 flex items-center gap-2 font-display text-xl font-bold text-ink">
            <MessageCircle className="h-4 w-4 text-brand" />
            In-app chat
            <span
              className={`rounded-full px-2 py-1 text-[0.75rem] font-bold uppercase tracking-wider ${
                settings.enabled ? 'bg-trust-soft text-trust' : 'bg-sunken text-ink-soft'
              }`}
            >
              {settings.enabled ? 'ON' : 'OFF'}
            </span>
          </h2>
          <p className="mt-1 max-w-xl text-[0.75rem] text-ink-muted">
            Text messages between connected members. While the master switch is off, no member
            sees a chat screen and the bottom nav keeps its Verified item.
          </p>
        </div>
      </div>

      <div className="mt-4">
        <Toggle
          label="Chat feature"
          hint="Master switch. Off means nothing changes for members."
          value={settings.enabled}
          disabled={busy}
          onChange={(next) => void save('chat_enabled', String(next), { enabled: next })}
        />
        <Toggle
          label="Follow plan time frame"
          hint="On: chat follows the member's plan and free window. Off: chat is open to everyone."
          value={settings.follow_plan}
          disabled={busy}
          onChange={(next) => void save('chat_follow_plan', String(next), { follow_plan: next })}
        />
        <DayField
          label="Free chat window — Men"
          hint="Days a free man can chat before it locks."
          value={settings.free_days_men}
          disabled={busy}
          onSave={(next) => void save('chat_free_days_men', String(next), { free_days_men: next })}
        />
        <DayField
          label="Free chat window — Women"
          hint="Ignored while the women-free switch is on."
          value={settings.free_days_women}
          disabled={busy}
          onSave={(next) =>
            void save('chat_free_days_women', String(next), { free_days_women: next })
          }
        />
        <Toggle
          label="Show online status in chat"
          hint="Off hides online and last seen in chat. On reuses the existing presence data."
          value={settings.show_online}
          disabled={busy}
          onChange={(next) => void save('chat_show_online', String(next), { show_online: next })}
        />
        <Toggle
          label="Photo & voice messages"
          hint="Keep off. Chat is text only."
          value={settings.media_enabled}
          disabled={busy}
          onChange={(next) => void save('chat_media_enabled', String(next), { media_enabled: next })}
        />
        <Toggle
          label="WhatsApp hand-off (paid)"
          hint="On: only paid members inside a plan can open WhatsApp from a profile."
          value={settings.whatsapp_paid}
          disabled={busy}
          onChange={(next) => void save('chat_whatsapp_paid', String(next), { whatsapp_paid: next })}
        />
        <Toggle
          label="Chat notifications"
          hint="On: members get a push and an in-app row when a match messages them. Off: no chat pushes; other notifications still fire."
          value={settings.notifications}
          disabled={busy}
          onChange={(next) => void save('chat_notifications', String(next), { notifications: next })}
        />
        <Toggle
          label="Email alerts (first message / interest)"
          hint="On: the first time someone messages or shows interest, email the recipient a login link. Off: no alert emails. Broadcast emails still work."
          value={settings.email_alerts}
          disabled={busy}
          onChange={(next) => void save('chat_email_alerts', String(next), { email_alerts: next })}
        />
      </div>

      {note && (
        <p className="mt-3 flex items-center gap-2 text-[0.75rem] text-ink-muted">
          {busy && <Loader2 className="h-3 w-3 animate-spin" />}
          {note}
        </p>
      )}
    </div>
  );
};

export default ChatControls;
