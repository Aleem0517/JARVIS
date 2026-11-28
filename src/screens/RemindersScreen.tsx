import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type { Reminder, Screen } from '../types';
import { uid } from '../lib/storage';
import {
  pastReminders,
  upcomingReminders,
  useReminders,
} from '../lib/records';
import {
  defaultReminderValue,
  formatReminderWhen,
  relativeReminder,
} from '../lib/time';
import { formatWhen, parseWhen, toDateTimeLocal } from '../lib/nlDate';
import { ScreenHead } from '../components/ScreenHead';
import { ConfirmDialog } from '../components/ConfirmDialog';
import {
  IconCheck,
  IconChevronLeft,
  IconPlus,
  IconReminder,
  IconSpark,
  IconTrash,
} from '../components/Icons';

interface RemindersScreenProps {
  onNavigate: (screen: Screen) => void;
}

export default function RemindersScreen({ onNavigate }: RemindersScreenProps) {
  const [reminders, setReminders] = useReminders();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [datetime, setDatetime] = useState(() => defaultReminderValue());
  const [editingId, setEditingId] = useState<string | null>(null);

  const [smart, setSmart] = useState('');
  const [pendingDelete, setPendingDelete] = useState<Reminder | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  const upcoming = useMemo(() => upcomingReminders(reminders), [reminders]);
  const past = useMemo(() => pastReminders(reminders), [reminders]);

  function resetForm() {
    setTitle('');
    setDescription('');
    setDatetime(defaultReminderValue());
    setEditingId(null);
  }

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

    if (editingId) {
      setReminders((previous) =>
        previous.map((reminder) =>
          reminder.id === editingId
            ? { ...reminder, title: trimmed, description: description.trim(), datetime }
            : reminder,
        ),
      );
      setStatus('Reminder updated.');
    } else {
      setReminders((previous) => [
        ...previous,
        {
          id: uid(),
          title: trimmed,
          description: description.trim(),
          datetime,
          completed: false,
          completedAt: null,
          createdAt: Date.now(),
        },
      ]);
      setStatus('Reminder saved on this device.');
    }
    setError('');
    resetForm();
  }

  function beginEdit(reminder: Reminder) {
    setEditingId(reminder.id);
    setTitle(reminder.title);
    setDescription(reminder.description);
    setDatetime(reminder.datetime);
    setError('');
    setStatus(`Editing “${reminder.title}”.`);
  }

  function toggleCompleted(reminder: Reminder) {
    const completed = !reminder.completed;
    setReminders((previous) =>
      previous.map((item) =>
        item.id === reminder.id
          ? { ...item, completed, completedAt: completed ? Date.now() : null }
          : item,
      ),
    );
    setStatus(completed ? `Marked “${reminder.title}” done.` : `Reopened “${reminder.title}”.`);
  }

  function confirmDelete() {
    if (!pendingDelete) return;
    const label = pendingDelete.title;
    setReminders((previous) => previous.filter((item) => item.id !== pendingDelete.id));
    if (editingId === pendingDelete.id) resetForm();
    setPendingDelete(null);
    setStatus(`Deleted “${label}”.`);
  }

  /** Turns "remind me to study at 5 pm" into a prefilled reminder form. */
  function applySmartText(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const raw = smart.trim();
    if (!raw) return;
    const parsed = parseWhen(raw, new Date());
    if (!parsed.date) {
      setError('I could not find a date or time in that sentence. Try “study tomorrow at 6 pm”.');
      return;
    }
    setTitle(parsed.rest || raw);
    setDatetime(toDateTimeLocal(parsed.date));
    setError('');
    setStatus(`Date understood: ${formatWhen(parsed.date)}. Adjust and save.`);
  }

  function renderReminder(reminder: Reminder) {
    const relative = relativeReminder(reminder.datetime);
    return (
      <article
        className={`item-card reminder-card${reminder.completed ? ' reminder-card--done' : ''}`}
        key={reminder.id}
      >
        <div className="reminder-main">
          <p className="note-text">{reminder.title}</p>
          {reminder.description !== '' && (
            <p className="task-desc">{reminder.description}</p>
          )}
          <p className="item-time">{formatReminderWhen(reminder.datetime)}</p>
          <div className="task-actions">
            <button
              type="button"
              className="tool-btn"
              aria-label={`Edit reminder: ${reminder.title}`}
              onClick={() => beginEdit(reminder)}
            >
              Edit
            </button>
            <button
              type="button"
              className="tool-btn"
              aria-label={`${reminder.completed ? 'Reopen' : 'Complete'} reminder: ${reminder.title}`}
              onClick={() => toggleCompleted(reminder)}
            >
              <IconCheck width={13} height={13} />
              {reminder.completed ? 'Reopen' : 'Done'}
            </button>
          </div>
        </div>
        <div className="reminder-side">
          <span
            className={`badge badge--${reminder.completed ? 'past' : relative.state}`}
          >
            {reminder.completed ? 'Done' : relative.label}
          </span>
          <button
            type="button"
            className="icon-btn icon-btn--danger"
            aria-label={`Delete reminder: ${reminder.title}`}
            onClick={() => setPendingDelete(reminder)}
          >
            <IconTrash width={17} height={17} />
          </button>
        </div>
      </article>
    );
  }

  return (
    <section className="screen" aria-label="Reminders">
      <ScreenHead
        title="Reminders"
        subtitle="Scheduled locally · alerts while JARVIS is open"
        badge={<span className="count-badge">{upcoming.length} upcoming</span>}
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

      <form className="smart-add" onSubmit={applySmartText}>
        <label className="field-label" htmlFor="reminder-smart">
          <IconSpark width={14} height={14} /> Quick add in plain language
        </label>
        <div className="smart-row">
          <input
            id="reminder-smart"
            className="input"
            type="text"
            value={smart}
            onChange={(event) => setSmart(event.target.value)}
            placeholder="study tomorrow at 6 pm"
          />
          <button type="submit" className="btn btn-ghost" disabled={!smart.trim()}>
            Fill
          </button>
        </div>
      </form>

      <form className="form-stack" onSubmit={saveReminder}>
        <div className="field">
          <label className="field-label" htmlFor="reminder-title">
            {editingId ? 'Edit reminder' : 'Reminder title'}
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
          <label className="field-label" htmlFor="reminder-description">
            Description
          </label>
          <textarea
            id="reminder-description"
            className="textarea textarea--short"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Optional detail"
            maxLength={400}
            rows={2}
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

        <div className="form-actions">
          <span className="char-count">
            {editingId ? 'Editing saved reminder' : 'Saved on this device'}
          </span>
          <div className="form-actions-right">
            {editingId && (
              <button type="button" className="btn btn-ghost" onClick={resetForm}>
                Cancel
              </button>
            )}
            <button type="submit" className="btn btn-primary" disabled={!title.trim()}>
              <IconPlus width={18} height={18} />
              {editingId ? 'Save changes' : 'Save Reminder'}
            </button>
          </div>
        </div>
      </form>

      <p className="stage-note">
        <IconReminder width={15} height={15} />
        Reminders are stored on this device. With notifications enabled in Settings, JARVIS alerts you while the app is open — there is no push server, so closed-tab alerts are not guaranteed.
      </p>

      <p className="sr-only" role="status" aria-live="polite">
        {status}
      </p>

      {reminders.length === 0 ? (
        <div className="empty">
          No reminders scheduled. Add a title and time above and JARVIS will keep it
          ready.
        </div>
      ) : (
        <>
          <section className="block" aria-labelledby="upcoming-title">
            <div className="block-head">
              <h2 className="block-title" id="upcoming-title">
                Upcoming
              </h2>
              <span className="block-note">{upcoming.length}</span>
            </div>
            {upcoming.length === 0 ? (
              <div className="empty empty--tight">Nothing upcoming.</div>
            ) : (
              <div className="card-list">{upcoming.map(renderReminder)}</div>
            )}
          </section>

          {past.length > 0 && (
            <section className="block" aria-labelledby="past-title">
              <div className="block-head">
                <h2 className="block-title" id="past-title">
                  Past
                </h2>
                <span className="block-note">{past.length}</span>
              </div>
              <div className="card-list">{past.map(renderReminder)}</div>
            </section>
          )}
        </>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete this reminder?"
        message={`“${pendingDelete?.title ?? ''}” will be removed from this device. This cannot be undone.`}
        confirmLabel="Delete reminder"
        destructive
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </section>
  );
}
