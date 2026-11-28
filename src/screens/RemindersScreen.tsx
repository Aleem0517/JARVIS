import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type { Reminder, Screen } from '../types';
import { KEYS, uid, usePersistentState } from '../lib/storage';
import {
  defaultReminderValue,
  formatReminderWhen,
  relativeReminder,
} from '../lib/time';
import { ScreenHead } from '../components/ScreenHead';
import { IconChevronLeft, IconPlus, IconReminder, IconTrash } from '../components/Icons';

interface RemindersScreenProps {
  onNavigate: (screen: Screen) => void;
}

export default function RemindersScreen({ onNavigate }: RemindersScreenProps) {
  const [reminders, setReminders] = usePersistentState<Reminder[]>(KEYS.reminders, []);
  const [title, setTitle] = useState('');
  const [datetime, setDatetime] = useState(() => defaultReminderValue());
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  const sorted = useMemo(
    () =>
      [...reminders].sort(
        (a, b) => new Date(a.datetime).getTime() - new Date(b.datetime).getTime(),
      ),
    [reminders],
  );

  function saveReminder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = title.trim();

    if (!trimmed) {
      setError('Give the reminder a title first.');
      return;
    }
    if (!datetime || Number.isNaN(new Date(datetime).getTime())) {
      setError('Pick a valid date and time.');
      return;
    }

    setReminders((previous) => [
      ...previous,
      { id: uid(), title: trimmed, datetime, createdAt: Date.now() },
    ]);
    setTitle('');
    setDatetime(defaultReminderValue());
    setError('');
    setStatus('Reminder saved.');
  }

  function deleteReminder(id: string) {
    setReminders((previous) => previous.filter((reminder) => reminder.id !== id));
    setStatus('Reminder deleted.');
  }

  return (
    <section className="screen" aria-label="Reminders">
      <ScreenHead
        title="Reminders"
        subtitle="Scheduled locally · notifications arrive in a later update"
        action={
          <button
            type="button"
            className="icon-btn"
            aria-label="Back to home"
            onClick={() => onNavigate('home')}
          >
            <IconChevronLeft width={20} height={20} />
          </button>
        }
      />

      <form className="form-stack" onSubmit={saveReminder}>
        <div className="field">
          <label className="field-label" htmlFor="reminder-title">
            Reminder title
          </label>
          <input
            id="reminder-title"
            className="input"
            type="text"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="What should JARVIS remind you about?"
            maxLength={120}
          />
        </div>

        <div className="field">
          <label className="field-label" htmlFor="reminder-datetime">
            Date &amp; time
          </label>
          <input
            id="reminder-datetime"
            className="input"
            type="datetime-local"
            value={datetime}
            onChange={(event) => setDatetime(event.target.value)}
          />
        </div>

        {error !== '' && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}

        <button type="submit" className="btn btn-primary btn-block">
          <IconPlus width={18} height={18} />
          Save Reminder
        </button>
      </form>

      <p className="stage-note">
        <IconReminder width={15} height={15} />
        Reminders are stored on this device. Notifications arrive in a later update.
      </p>

      <p className="sr-only" role="status" aria-live="polite">
        {status}
      </p>

      {sorted.length === 0 ? (
        <div className="empty">
          No reminders scheduled. Add a title and time above and JARVIS will keep
          it ready.
        </div>
      ) : (
        <div className="card-list">
          {sorted.map((reminder) => {
            const relative = relativeReminder(reminder.datetime);
            return (
              <article className="item-card reminder-card" key={reminder.id}>
                <div className="reminder-main">
                  <p className="note-text">{reminder.title}</p>
                  <p className="item-time">{formatReminderWhen(reminder.datetime)}</p>
                </div>
                <div className="reminder-side">
                  <span className={`badge badge--${relative.state}`}>
                    {relative.label}
                  </span>
                  <button
                    type="button"
                    className="icon-btn icon-btn--danger"
                    aria-label={`Delete reminder: ${reminder.title}`}
                    onClick={() => deleteReminder(reminder.id)}
                  >
                    <IconTrash width={17} height={17} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
