import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '../components/Button';
import { OptionGroup, OptionRow, SwitchRow } from '../components/SettingsCard';
import { useAuth } from '../lib/auth';
import {
  loadDigestSettings,
  saveDigestSettings,
  type DigestSettings as Fields,
} from '../lib/planner';
import { formatTime, todayKey, wallClockToUTC, zoneAbbrev } from '../lib/time';

/**
 * When the digest arrives, and how far ahead it looks.
 *
 * The schema and the scheduler have read these since Phase 0; they simply had
 * no way to be changed. The time is stored as local wall-clock and the
 * scheduler resolves it per day, so 07:00 stays 07:00 across both DST
 * transitions without anything here needing to know that.
 *
 * The windows are separate on purpose. Work needs a shorter horizon than
 * events: seven days of assignments is a plan, but seven days of notice for an
 * exam is not enough to do anything about it.
 */
const pad = (n: number) => String(n).padStart(2, '0');
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function DigestSettings({ onSaved }: { onSaved?: () => void }) {
  const { session } = useAuth();
  const userId = session?.user.id ?? '';

  const [fields, setFields] = useState<Fields | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void loadDigestSettings().then(setFields);
  }, []);

  if (!fields) return null;

  const set = <K extends keyof Fields>(key: K, value: Fields[K]) =>
    setFields((f) => (f ? { ...f, [key]: value } : f));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!fields) return;

    setSaving(true);
    setMessage(null);
    const { error } = await saveDigestSettings(userId, fields);
    setSaving(false);

    setMessage(error ? `Couldn't save. ${error}` : 'Saved.');
    if (!error) onSaved?.();
  }

  // Shown back as a real instant so the effect of the setting is concrete
  // rather than two numbers in boxes.
  const preview = formatTime(
    wallClockToUTC(todayKey(), fields.digest_hour, fields.digest_minute),
  );

  return (
    <form onSubmit={submit}>
      <OptionGroup title="Morning digest">
        <SwitchRow
          label="Send a morning digest"
          note="What is due and what is on, before the day starts"
          checked={fields.digest_enabled}
          onChange={(on) => set('digest_enabled', on)}
        />
        {fields.digest_enabled && (
          <>
            <OptionRow label={<label htmlFor="digest-time">Time</label>} note={`Arrives at ${preview} ${zoneAbbrev()}, all year`}>
              <input
                id="digest-time"
                type="time"
                className="well w-32 px-3 type-body"
                value={`${pad(fields.digest_hour)}:${pad(fields.digest_minute)}`}
                onChange={(e) => {
                  const [h, m] = e.target.value.split(':').map(Number);
                  if (Number.isFinite(h) && Number.isFinite(m)) {
                    setFields((f) => (f ? { ...f, digest_hour: h, digest_minute: m } : f));
                  }
                }}
              />
            </OptionRow>
            <OptionRow label={<label htmlFor="digest-work">Look ahead for work</label>} note="Days. Overdue work is always included, however old">
              <input
                id="digest-work"
                type="number"
                inputMode="numeric"
                min={1}
                max={90}
                className="well w-20 px-3 type-body"
                value={fields.assignment_window_days}
                onChange={(e) => set('assignment_window_days', Number(e.target.value) || 1)}
              />
            </OptionRow>
            <OptionRow label={<label htmlFor="digest-events">Look ahead for events</label>} note="Usually longer. A week’s notice for an exam is not enough to act on">
              <input
                id="digest-events"
                type="number"
                inputMode="numeric"
                min={1}
                max={90}
                className="well w-20 px-3 type-body"
                value={fields.event_window_days}
                onChange={(e) => set('event_window_days', Number(e.target.value) || 1)}
              />
            </OptionRow>
          </>
        )}
      </OptionGroup>

      {/*
        A second recurring message, off unless asked for. It rides the
        digest's send time rather than adding another time to set: two
        configurable times for two notifications is more setup than the
        feature is worth.
      */}
      <OptionGroup title="Weekly review">
        <SwitchRow
          label="Weekly review"
          note="What you finished, what is due next, and anything that has been sitting. Sent at the digest’s time"
          checked={fields.weekly_review_enabled}
          onChange={(on) => set('weekly_review_enabled', on)}
        />
        {fields.weekly_review_enabled && (
          <OptionRow label={<label htmlFor="review-day">Day</label>}>
            <select
              id="review-day"
              className="well w-auto px-3 type-body"
              value={fields.weekly_review_weekday}
              onChange={(e) => set('weekly_review_weekday', Number(e.target.value))}
            >
              {DAYS.map((d, i) => (
                <option key={d} value={i + 1}>
                  {d}
                </option>
              ))}
            </select>
          </OptionRow>
        )}
      </OptionGroup>

      <div className="-mt-4 mb-8 flex flex-wrap items-center gap-3 px-1">
        <Button type="submit" variant="primary" disabled={saving}>
          {saving ? 'Saving' : 'Save'}
        </Button>
        {message && <span role="status" className="type-note text-text-mid">{message}</span>}
      </div>
    </form>
  );
}
