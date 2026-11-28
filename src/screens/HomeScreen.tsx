import { useEffect, useMemo, useState } from 'react';
import type { ComponentType, SVGProps } from 'react';
import type { Note, Reminder, Screen, Task } from '../types';
import { APP_VERSION } from '../types';
import { KEYS, isStorageAvailable, readJSON } from '../lib/storage';
import { formatClock, formatDateLine, formatUptime } from '../lib/time';
import { Orb } from '../components/Orb';
import {
  IconChat,
  IconNotes,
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
  const counts = useMemo(() => {
    const tasks = readJSON<Task[]>(KEYS.tasks, []);
    return {
      notes: readJSON<Note[]>(KEYS.notes, []).length,
      tasks: tasks.length,
      openTasks: tasks.filter((task) => !task.done).length,
      reminders: readJSON<Reminder[]>(KEYS.reminders, []).length,
    };
  }, []);

  const storageReady = useMemo(() => isStorageAvailable(), []);
  const uptimeSeconds = Math.max(
    0,
    Math.floor((now.getTime() - mountedAt) / 1000),
  );

  const quickCards: QuickCard[] = [
    {
      id: 'assistant',
      label: 'AI Assistant',
      hint: 'Demo engine ready',
      Icon: IconChat,
    },
    {
      id: 'notes',
      label: 'Notes',
      hint: `${counts.notes} saved`,
      Icon: IconNotes,
    },
    {
      id: 'tasks',
      label: 'Tasks',
      hint: `${counts.openTasks} open`,
      Icon: IconTasks,
    },
    {
      id: 'reminders',
      label: 'Reminders',
      hint: `${counts.reminders} scheduled`,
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
            <span className="status-val">Demo fallback ready</span>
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
              {counts.notes} notes · {counts.tasks} tasks · {counts.reminders} reminders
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
        JARVIS {APP_VERSION} · Voice intelligence · No cloud keys
      </p>
    </section>
  );
}
