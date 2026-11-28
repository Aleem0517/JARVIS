import { useEffect, useMemo, useState } from 'react';
import type { ComponentType, SVGProps } from 'react';
import type { Screen } from '../types';
import { isStorageAvailable } from '../lib/storage';
import {
  loadNotes,
  loadReminders,
  loadTasks,
  sortNotes,
  taskStats,
  upcomingReminders,
} from '../lib/records';
import { formatClock, formatDateLine, formatUptime } from '../lib/time';
import { Orb } from '../components/Orb';
import {
  IconChat,
  IconNotes,
  IconPlus,
  IconReminder,
  IconTasks,
} from '../components/Icons';
import { IconMic } from '../components/VoiceIcons';

type IconComponent = ComponentType<SVGProps<SVGSVGElement>>;

interface QuickCard {
  id: Screen;
  label: string;
  hint: string;
  Icon: IconComponent;
  /** Spans both columns — used for the Voice Mode entry. */
  wide?: boolean;
}

interface QuickAction {
  id: Screen;
  label: string;
  Icon: IconComponent;
}

interface HomeScreenProps {
  onNavigate: (screen: Screen) => void;
}

export default function HomeScreen({ onNavigate }: HomeScreenProps) {
  const [now, setNow] = useState(() => new Date());
  const [mountedAt] = useState(() => Date.now());
  const [online, setOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  // Read once per mount: the counts cannot change while Home is on screen.
  const data = useMemo(() => {
    const tasks = loadTasks();
    const notes = loadNotes();
    const reminders = loadReminders();
    return {
      notes,
      reminders,
      stats: taskStats(tasks),
      upcoming: upcomingReminders(reminders).length,
      recentNotes: sortNotes(notes, 'newest').slice(0, 2),
      openTasks: tasks.filter((task) => !task.done).slice(0, 3),
    };
  }, []);

  const storageReady = useMemo(() => isStorageAvailable(), []);
  const uptimeSeconds = Math.max(0, Math.floor((now.getTime() - mountedAt) / 1000));

  const quickCards: QuickCard[] = [
    {
      id: 'assistant',
      label: 'AI Assistant',
      hint: 'Chat and command',
      Icon: IconChat,
    },
    {
      id: 'notes',
      label: 'Notes',
      hint: `${data.notes.length} saved`,
      Icon: IconNotes,
    },
    {
      id: 'tasks',
      label: 'Tasks',
      hint: `${data.stats.pending} pending`,
      Icon: IconTasks,
    },
    {
      id: 'reminders',
      label: 'Reminders',
      hint: `${data.upcoming} upcoming`,
      Icon: IconReminder,
    },
    {
      id: 'voice',
      label: 'Voice Mode',
      hint: 'Speak with JARVIS hands-free',
      Icon: IconMic,
      wide: true,
    },
  ];

  const quickActions: QuickAction[] = [
    { id: 'notes', label: 'Create Note', Icon: IconNotes },
    { id: 'tasks', label: 'Add Task', Icon: IconTasks },
    { id: 'reminders', label: 'Create Reminder', Icon: IconReminder },
    { id: 'assistant', label: 'Open AI Assistant', Icon: IconChat },
    { id: 'voice', label: 'Start Voice Mode', Icon: IconMic },
  ];

  return (
    <section className="screen screen--home" aria-label="Home dashboard">
      <header className="home-head">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <span>J</span>
          </div>
          <div className="brand-text">
            <h1 className="brand-name">JARVIS</h1>
          </div>
        </div>
        <div className="status-pill">
          <span className="status-dot" aria-hidden="true" />
          JARVIS SYSTEM ONLINE
        </div>
      </header>

      <div className="hero">
        <p className="greeting">Good day. How can I assist you?</p>
        <p className="greeting-sub">
          {formatDateLine(now)} · {formatClock(now)}
        </p>

        <div className="orb-wrap">
          <Orb />
        </div>

        <button
          type="button"
          className="btn btn-primary btn-block btn-start"
          onClick={() => onNavigate('assistant')}
        >
          <IconChat width={19} height={19} />
          START CHAT
        </button>
      </div>

      <section className="block" aria-labelledby="command-centre-title">
        <div className="block-head">
          <h2 className="block-title" id="command-centre-title">
            Command centre
          </h2>
          <span className="block-note">Today</span>
        </div>

        <div className="metric-grid">
          <div className="metric">
            <span className="metric-value">{data.stats.total}</span>
            <span className="metric-label">Total tasks</span>
          </div>
          <div className="metric">
            <span className="metric-value">{data.stats.pending}</span>
            <span className="metric-label">Pending</span>
          </div>
          <div className="metric">
            <span className="metric-value">{data.stats.done}</span>
            <span className="metric-label">Completed</span>
          </div>
          <div className="metric">
            <span className="metric-value">{data.upcoming}</span>
            <span className="metric-label">Upcoming reminders</span>
          </div>
        </div>

        <div className="panel progress-panel">
          <div className="progress-head">
            <span className="status-key">Today&apos;s productivity</span>
            <span className="status-val">{data.stats.percent}%</span>
          </div>
          <div
            className="progress"
            role="progressbar"
            aria-valuenow={data.stats.percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Today's productivity progress"
          >
            <div className="progress-bar" style={{ width: `${data.stats.percent}%` }} />
          </div>
          <p className="progress-note">
            {data.stats.doneToday} completed today · {data.stats.dueToday} due today
            {data.stats.overdue > 0 ? ` · ${data.stats.overdue} overdue` : ''}
          </p>
        </div>

        <div className="quick-actions" role="group" aria-label="Quick actions">
          {quickActions.map(({ id, label, Icon }) => (
            <button
              key={`${id}-${label}`}
              type="button"
              className="quick-action"
              onClick={() => onNavigate(id)}
            >
              <Icon width={16} height={16} />
              {label}
            </button>
          ))}
        </div>
      </section>

      <section className="block" aria-labelledby="briefing-title">
        <div className="block-head">
          <h2 className="block-title" id="briefing-title">
            Briefing
          </h2>
          <span className="block-note">Local data</span>
        </div>

        <div className="panel">
          <div className="status-row">
            <span className="status-key">Open tasks</span>
            <span className="status-val">
              {data.openTasks.length === 0
                ? 'Nothing pending'
                : data.openTasks.map((task) => task.title).join(' · ')}
            </span>
          </div>
          <div className="status-row">
            <span className="status-key">Recent notes</span>
            <span className="status-val">
              {data.recentNotes.length === 0
                ? 'No notes yet'
                : data.recentNotes.map((note) => note.title).join(' · ')}
            </span>
          </div>
          <div className="status-row">
            <span className="status-key">Next reminder</span>
            <span className="status-val">
              {data.upcoming === 0
                ? 'None scheduled'
                : `${data.upcoming} scheduled`}
            </span>
          </div>
        </div>
      </section>

      <section className="block" aria-labelledby="quick-access-title">
        <div className="block-head">
          <h2 className="block-title" id="quick-access-title">
            Quick access
          </h2>
          <span className="block-note">Tap to open</span>
        </div>
        <div className="quick-grid">
          {quickCards.map(({ id, label, hint, Icon, wide }) => (
            <button
              key={id}
              type="button"
              className={`quick-card${wide ? ' quick-card--wide' : ''}`}
              onClick={() => onNavigate(id)}
            >
              <span className="quick-icon">
                <Icon width={18} height={18} />
              </span>
              <span className="quick-label">{label}</span>
              <span className="quick-hint">{hint}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="block" aria-labelledby="system-status-title">
        <div className="block-head">
          <h2 className="block-title" id="system-status-title">
            System status
          </h2>
          <span className="block-note">{storageReady ? 'Local' : 'Session'}</span>
        </div>
        <div className="panel">
          <div className="status-row">
            <span className="status-key">Core system</span>
            <span className="status-val status-val--ok">
              <span className="dot" aria-hidden="true" />
              Online
            </span>
          </div>
          <div className="status-row">
            <span className="status-key">AI engine</span>
            <span className="status-val">Provider-ready · demo fallback</span>
          </div>
          <div className="status-row">
            <span className="status-key">Local memory</span>
            <span className={`status-val${storageReady ? ' status-val--ok' : ''}`}>
              {storageReady ? 'Active' : 'Unavailable'}
            </span>
          </div>
          <div className="status-row">
            <span className="status-key">Stored items</span>
            <span className="status-val">
              {data.notes.length} notes · {data.stats.total} tasks ·{' '}
              {data.reminders.length} reminders
            </span>
          </div>
          <div className="status-row">
            <span className="status-key">Session uptime</span>
            <span className="status-val">{formatUptime(uptimeSeconds)}</span>
          </div>
          <div className="status-row">
            <span className="status-key">Network</span>
            <span className={`status-val${online ? ' status-val--ok' : ''}`}>
              {online ? 'Connected' : 'Offline'}
            </span>
          </div>
        </div>
      </section>

      <p className="footnote">
        <IconPlus width={12} height={12} /> JARVIS · local-first · no cloud keys
      </p>
    </section>
  );
}
