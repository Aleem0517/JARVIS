import { useEffect, useMemo, useState } from 'react';
import type { AiStatus, Note, Reminder, Screen, ThemeId } from '../types';
import { APP_NAME, APP_VERSION, THEME_OPTIONS } from '../types';
import {
  KEYS,
  clearAllData,
  formatBytes,
  readJSON,
  storageStats,
} from '../lib/storage';
import { describeStatus, fetchAiStatus } from '../lib/aiEngine';
import { loadMemories } from '../lib/memory';
import { loadConversations, saveConversations } from '../lib/conversations';
import { loadNotes, loadTasks, saveTasks } from '../lib/records';
import { RATE_RANGE, VOLUME_RANGE, useVoicePreferences } from '../lib/voiceSettings';
import {
  LEAD_RANGE,
  notificationPermission,
  notificationsSupported,
  permissionLabel,
  registerNotificationWorker,
  requestNotificationPermission,
  sendTestNotification,
  useNotificationPreferences,
} from '../lib/notifications';
import { loadContacts } from '../lib/contacts';
import { dialerSupport } from '../lib/dialer';
import {
  registerServiceWorker,
  shellCacheState,
  useInstallPrompt,
  type ShellCacheState,
} from '../lib/pwa';
import { useSpeechSynthesis } from '../hooks/useSpeechSynthesis';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ScreenHead } from '../components/ScreenHead';
import {
  IconChat,
  IconChevronRight,
  IconNotes,
  IconReminder,
  IconShield,
  IconSpark,
  IconTasks,
  IconTrash,
} from '../components/Icons';
import { IconMic, IconSpeaker, IconStop } from '../components/VoiceIcons';
import { IconBell, IconContact, IconDialer } from '../components/Stage5Icons';

interface SettingsScreenProps {
  theme: ThemeId;
  onThemeChange: (theme: ThemeId) => void;
  onNavigate: (screen: Screen) => void;
  onDataCleared: () => void;
}

export default function SettingsScreen({
  theme,
  onThemeChange,
  onNavigate,
  onDataCleared,
}: SettingsScreenProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [dataAction, setDataAction] = useState<'completed' | 'chats' | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const [status, setStatus] = useState('');
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);

  const { prefs: voicePrefs, update: updateVoice } = useVoicePreferences();
  const tts = useSpeechSynthesis(voicePrefs);

  const { prefs: notifPrefs, update: updateNotif } = useNotificationPreferences();
  const [permission, setPermission] = useState(() => notificationPermission());
  const [notifStatus, setNotifStatus] = useState('');
  const dialer = useMemo(() => dialerSupport(), []);

  // PWA: real install prompt state and real shell-cache state, never assumed.
  const installPrompt = useInstallPrompt();
  const [shellCache, setShellCache] = useState<ShellCacheState>('pending');
  const [installStatus, setInstallStatus] = useState('');

  useEffect(() => {
    let cancelled = false;
    void registerServiceWorker()
      .then(() => shellCacheState())
      .then((state) => {
        if (!cancelled) setShellCache(state);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void fetchAiStatus().then((next) => {
      if (!cancelled) setAiStatus(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const stats = useMemo(() => {
    void refreshToken; // recompute after clearing local data
    const usage = storageStats();
    const tasks = loadTasks();
    const conversations = loadConversations();
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    return {
      notes: readJSON<Note[]>(KEYS.notes, []).length,
      tasks: tasks.length,
      completed: tasks.filter((task) => task.done).length,
      reminders: readJSON<Reminder[]>(KEYS.reminders, []).length,
      memories: loadMemories().length,
      contacts: loadContacts().length,
      conversations: conversations.length,
      oldChats: conversations.filter((item) => item.updatedAt < cutoff).length,
      bytes: usage.bytes,
    };
  }, [refreshToken]);

  function testVoice() {
    tts.speak(
      'JARVIS voice systems online. Speech speed and volume match your preferences.',
    );
  }

  /**
   * Permission is only requested on this explicit tap, and the switch reflects
   * what the browser actually granted — never the user's intention.
   */
  async function toggleNotifications() {
    setNotifStatus('');
    if (notifPrefs.enabled) {
      updateNotif({ enabled: false });
      setNotifStatus('Notifications switched off. Nothing will be delivered.');
      return;
    }
    if (!notificationsSupported()) {
      setNotifStatus('This browser does not support notifications.');
      return;
    }
    const result = await requestNotificationPermission();
    setPermission(result);
    if (result === 'granted') {
      updateNotif({ enabled: true });
      void registerNotificationWorker();
      setNotifStatus(
        'Notifications enabled. Reminders and task deadlines will alert you while JARVIS is open.',
      );
    } else if (result === 'denied') {
      updateNotif({ enabled: false });
      setNotifStatus(
        'Permission is blocked. Allow notifications for this site in your browser settings, then try again.',
      );
    } else {
      updateNotif({ enabled: false });
      setNotifStatus('Permission was dismissed, so no notifications will be sent.');
    }
  }

  async function testNotification() {
    const result = await sendTestNotification();
    setNotifStatus(result.message);
  }

  function handleClearData() {
    clearAllData();
    onThemeChange(theme);
    onDataCleared();
    setRefreshToken((value) => value + 1);
    setConfirmOpen(false);
    setStatus('All local JARVIS data cleared.');
  }

  /** Downloads a JSON copy of notes and tasks. Nothing leaves the device. */
  function exportProductivity() {
    const notes = loadNotes();
    const tasks = loadTasks();
    const payload = {
      app: `${APP_NAME} ${APP_VERSION}`,
      exportedAt: new Date().toISOString(),
      notes,
      tasks,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `jarvis-export-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setStatus(`Exported ${notes.length} notes and ${tasks.length} tasks.`);
  }

  function handleClearCompleted() {
    const tasks = loadTasks();
    const remaining = tasks.filter((task) => !task.done);
    const removed = tasks.length - remaining.length;
    saveTasks(remaining);
    setDataAction(null);
    setRefreshToken((value) => value + 1);
    setStatus(`${removed} completed ${removed === 1 ? 'task' : 'tasks'} cleared.`);
  }

  function handleClearChats() {
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const conversations = loadConversations();
    const kept = conversations.filter((item) => item.updatedAt >= cutoff);
    const removed = conversations.length - kept.length;
    saveConversations(kept);
    setDataAction(null);
    setRefreshToken((value) => value + 1);
    setStatus(`${removed} old ${removed === 1 ? 'conversation' : 'conversations'} cleared.`);
  }

  return (
    <section className="screen" aria-label="Settings">
      <ScreenHead
        title="Settings"
        subtitle="System configuration"
        badge={<span className="count-badge">v{APP_VERSION}</span>}
      />

      <div className="settings-app">
        <div className="brand-mark brand-mark--lg" aria-hidden="true">
          <span>J</span>
        </div>
        <div>
          <h2 className="settings-app-name">
            {APP_NAME} <span className="version-chip">{APP_VERSION}</span>
          </h2>
        </div>
      </div>

      <section className="settings-group" aria-labelledby="appearance-title">
        <div className="block-head">
          <h2 className="block-title" id="appearance-title">
            Appearance
          </h2>
          <span className="block-note">Dark default</span>
        </div>
        <div className="theme-grid" role="radiogroup" aria-labelledby="appearance-title">
          {THEME_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              className="theme-option"
              role="radio"
              aria-checked={theme === option.id}
              onClick={() => onThemeChange(option.id)}
            >
              <span
                className="theme-swatch"
                style={{
                  background: `linear-gradient(135deg, ${option.swatch[0]}, ${option.swatch[1]})`,
                }}
                aria-hidden="true"
              />
              <span className="theme-copy">
                <span className="theme-name">{option.label}</span>
                <span className="theme-desc">{option.description}</span>
              </span>
              <span className="theme-radio" aria-hidden="true" />
            </button>
          ))}
        </div>
      </section>

      <section className="settings-group" aria-labelledby="voice-title">
        <div className="block-head">
          <h2 className="block-title" id="voice-title">
            Voice
          </h2>
          <span className="block-note">
            {tts.supported ? `${tts.voices.length} device voices` : 'Unavailable'}
          </span>
        </div>

        {!tts.supported && (
          <p className="voice-note">
            This browser cannot speak replies aloud. Typing and voice input keep
            working wherever the browser allows them.
          </p>
        )}

        <div className="panel">
          <div className="setting-row">
            <span className="setting-icon">
              <IconSpeaker width={18} height={18} />
            </span>
            <span className="setting-copy">
              <span className="setting-label">Speak replies automatically</span>
              <span className="setting-value">
                Off by default — tap Speak on any message to hear it
              </span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={voicePrefs.autoSpeak}
              aria-label="Speak replies automatically"
              className={`switch${voicePrefs.autoSpeak ? ' switch--on' : ''}`}
              onClick={() => updateVoice({ autoSpeak: !voicePrefs.autoSpeak })}
              disabled={!tts.supported}
            >
              <span className="switch-knob" aria-hidden="true" />
            </button>
          </div>

          <div className="setting-row">
            <span className="setting-icon">
              <IconMic width={18} height={18} />
            </span>
            <span className="setting-copy">
              <span className="setting-label">Voice Mode</span>
              <span className="setting-value">
                Allow hands-free spoken conversations with JARVIS
              </span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={voicePrefs.voiceModeEnabled}
              aria-label="Enable Voice Mode"
              className={`switch${voicePrefs.voiceModeEnabled ? ' switch--on' : ''}`}
              onClick={() => updateVoice({ voiceModeEnabled: !voicePrefs.voiceModeEnabled })}
            >
              <span className="switch-knob" aria-hidden="true" />
            </button>
          </div>

          <div className="setting-row setting-row--stack">
            <label className="setting-label" htmlFor="voice-select">
              Device voice
            </label>
            <select
              id="voice-select"
              className="voice-select"
              value={voicePrefs.voiceURI}
              onChange={(event) => updateVoice({ voiceURI: event.target.value })}
              disabled={!tts.supported || tts.voices.length === 0}
            >
              <option value="">System default</option>
              {tts.voices.map((option) => (
                <option key={option.voiceURI} value={option.voiceURI}>
                  {option.name} ({option.lang})
                </option>
              ))}
            </select>
            <span className="setting-value">
              {tts.voice ? `Active: ${tts.voice.name}` : 'Using the system default voice'}
            </span>
          </div>

          <div className="setting-row setting-row--stack">
            <label className="setting-label" htmlFor="voice-rate">
              Speech speed — {voicePrefs.rate.toFixed(2)}×
            </label>
            <input
              id="voice-rate"
              className="range"
              type="range"
              min={RATE_RANGE.min}
              max={RATE_RANGE.max}
              step={RATE_RANGE.step}
              value={voicePrefs.rate}
              onChange={(event) => updateVoice({ rate: Number(event.target.value) })}
            />
          </div>

          <div className="setting-row setting-row--stack">
            <label className="setting-label" htmlFor="voice-volume">
              Volume — {Math.round(voicePrefs.volume * 100)}%
            </label>
            <input
              id="voice-volume"
              className="range"
              type="range"
              min={VOLUME_RANGE.min}
              max={VOLUME_RANGE.max}
              step={VOLUME_RANGE.step}
              value={voicePrefs.volume}
              onChange={(event) => updateVoice({ volume: Number(event.target.value) })}
            />
          </div>
        </div>

        <div className="voice-test-row">
          <button
            type="button"
            className="btn btn-primary"
            onClick={testVoice}
            disabled={!tts.supported}
          >
            <IconSpeaker width={17} height={17} />
            Test voice
          </button>
          {(tts.speaking || tts.paused) && (
            <button type="button" className="btn btn-ghost" onClick={tts.stop}>
              <IconStop width={17} height={17} />
              Stop speaking
            </button>
          )}
          <button type="button" className="btn btn-ghost" onClick={() => onNavigate('voice')}>
            <IconMic width={17} height={17} />
            Voice Mode
          </button>
        </div>

        {tts.error && (
          <p className="error-text" role="alert">
            {tts.error}
          </p>
        )}
      </section>

      <section className="settings-group" aria-labelledby="notifications-title">
        <div className="block-head">
          <h2 className="block-title" id="notifications-title">
            Notifications
          </h2>
          <span className="block-note">
            {notificationsSupported() ? permissionLabel(permission) : 'Unsupported'}
          </span>
        </div>

        {!notificationsSupported() && (
          <p className="notif-note">
            This browser cannot display notifications. Reminders and tasks keep
            working; JARVIS simply cannot alert you about them here.
          </p>
        )}

        <div className="panel">
          <div className="setting-row">
            <span className="setting-icon">
              <IconBell width={18} height={18} />
            </span>
            <span className="setting-copy">
              <span className="setting-label">Browser notifications</span>
              <span className="setting-value">
                Reminders and task deadlines · while JARVIS is open
              </span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={notifPrefs.enabled}
              aria-label="Enable browser notifications"
              className={`switch${notifPrefs.enabled ? ' switch--on' : ''}`}
              onClick={toggleNotifications}
              disabled={!notificationsSupported()}
            >
              <span className="switch-knob" aria-hidden="true" />
            </button>
          </div>

          <div className="setting-row">
            <span className="setting-icon">
              <IconReminder width={18} height={18} />
            </span>
            <span className="setting-copy">
              <span className="setting-label">Reminder alerts</span>
              <span className="setting-value">Alert before a reminder is due</span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={notifPrefs.reminders}
              aria-label="Alert me about reminders"
              className={`switch${notifPrefs.reminders ? ' switch--on' : ''}`}
              onClick={() => updateNotif({ reminders: !notifPrefs.reminders })}
              disabled={!notifPrefs.enabled}
            >
              <span className="switch-knob" aria-hidden="true" />
            </button>
          </div>

          <div className="setting-row">
            <span className="setting-icon">
              <IconTasks width={18} height={18} />
            </span>
            <span className="setting-copy">
              <span className="setting-label">Task deadlines</span>
              <span className="setting-value">Alert on due-today and overdue tasks</span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={notifPrefs.tasks}
              aria-label="Alert me about task deadlines"
              className={`switch${notifPrefs.tasks ? ' switch--on' : ''}`}
              onClick={() => updateNotif({ tasks: !notifPrefs.tasks })}
              disabled={!notifPrefs.enabled}
            >
              <span className="switch-knob" aria-hidden="true" />
            </button>
          </div>

          <div className="setting-row setting-row--stack">
            <label className="setting-label" htmlFor="notif-lead">
              Alert lead time — {notifPrefs.leadMinutes} min before
            </label>
            <input
              id="notif-lead"
              className="range"
              type="range"
              min={LEAD_RANGE.min}
              max={LEAD_RANGE.max}
              step={LEAD_RANGE.step}
              value={notifPrefs.leadMinutes}
              onChange={(event) =>
                updateNotif({ leadMinutes: Number(event.target.value) })
              }
              disabled={!notifPrefs.enabled || !notifPrefs.reminders}
            />
          </div>
        </div>

        <div className="settings-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={testNotification}
            disabled={permission !== 'granted'}
          >
            <IconBell width={17} height={17} />
            Send test notification
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={toggleNotifications}
            disabled={!notificationsSupported()}
          >
            {notifPrefs.enabled ? 'Disable notifications' : 'Enable notifications'}
          </button>
        </div>

        {notifStatus && (
          <p className="call-notice" role="status">
            {notifStatus}
          </p>
        )}

        <p className="notif-note">
          JARVIS has no push server, so alerts are delivered by this browser while
          the app is open. Nothing is reported as sent unless the browser actually
          displayed it, and each reminder or deadline alerts only once.
        </p>
      </section>

      <section className="settings-group" aria-labelledby="shortcuts-title">
        <div className="block-head">
          <h2 className="block-title" id="shortcuts-title">
            Shortcuts
          </h2>
        </div>
        <div className="panel">
          <button
            type="button"
            className="setting-row setting-row--button"
            onClick={() => onNavigate('reminders')}
          >
            <span className="setting-icon">
              <IconReminder width={18} height={18} />
            </span>
            <span className="setting-copy">
              <span className="setting-label">Reminders</span>
              <span className="setting-value">
                {stats.reminders} scheduled · {notifPrefs.enabled ? 'alerts on' : 'alerts off'}
              </span>
            </span>
            <IconChevronRight width={18} height={18} className="setting-chevron" />
          </button>
          <button
            type="button"
            className="setting-row setting-row--button"
            onClick={() => onNavigate('calls')}
          >
            <span className="setting-icon">
              <IconDialer width={18} height={18} />
            </span>
            <span className="setting-copy">
              <span className="setting-label">Calls</span>
              <span className="setting-value">
                {dialer.supported ? 'Dialer handoff ready' : 'Dialer unavailable here'}
              </span>
            </span>
            <IconChevronRight width={18} height={18} className="setting-chevron" />
          </button>
          <button
            type="button"
            className="setting-row setting-row--button"
            onClick={() => onNavigate('contacts')}
          >
            <span className="setting-icon">
              <IconContact width={18} height={18} />
            </span>
            <span className="setting-copy">
              <span className="setting-label">Contacts</span>
              <span className="setting-value">
                {stats.contacts} saved {stats.contacts === 1 ? 'contact' : 'contacts'}
              </span>
            </span>
            <IconChevronRight width={18} height={18} className="setting-chevron" />
          </button>
          <button
            type="button"
            className="setting-row setting-row--button"
            onClick={() => onNavigate('memory')}
          >
            <span className="setting-icon">
              <IconSpark width={18} height={18} />
            </span>
            <span className="setting-copy">
              <span className="setting-label">Memory</span>
              <span className="setting-value">
                {stats.memories} saved facts · on this device
              </span>
            </span>
            <IconChevronRight width={18} height={18} className="setting-chevron" />
          </button>
          <button
            type="button"
            className="setting-row setting-row--button"
            onClick={() => onNavigate('history')}
          >
            <span className="setting-icon">
              <IconChat width={18} height={18} />
            </span>
            <span className="setting-copy">
              <span className="setting-label">Chat history</span>
              <span className="setting-value">
                {stats.conversations} saved conversations
              </span>
            </span>
            <IconChevronRight width={18} height={18} className="setting-chevron" />
          </button>
          <button
            type="button"
            className="setting-row setting-row--button"
            onClick={() => onNavigate('assistant')}
          >
            <span className="setting-icon">
              <IconShield width={18} height={18} />
            </span>
            <span className="setting-copy">
              <span className="setting-label">AI engine</span>
              <span className="setting-value">
                {describeStatus(aiStatus)} · keys stay on the server
              </span>
            </span>
            <IconChevronRight width={18} height={18} className="setting-chevron" />
          </button>
        </div>
      </section>

      <section className="settings-group" aria-labelledby="install-title">
        <div className="block-head">
          <h2 className="block-title" id="install-title">
            Install app
          </h2>
          <span className="block-note">
            {installPrompt.installed
              ? 'Installed'
              : installPrompt.canInstall
                ? 'Available'
                : 'Manual'}
          </span>
        </div>
        <div className="panel">
          <div className="status-row">
            <span className="status-key">App mode</span>
            <span className="status-val">
              {installPrompt.installed ? 'Standalone' : 'Browser tab'}
            </span>
          </div>
          <div className="status-row">
            <span className="status-key">Offline shell</span>
            <span className="status-val">
              {shellCache === 'cached'
                ? 'Cached'
                : shellCache === 'pending'
                  ? 'Caching…'
                  : 'Unavailable'}
            </span>
          </div>
        </div>
        {installPrompt.installed ? (
          <p className="footnote">
            JARVIS is installed on this device. Open it from your home screen for
            the full-screen app experience.
          </p>
        ) : installPrompt.canInstall ? (
          <button
            type="button"
            className="btn btn-primary btn-block"
            onClick={() => {
              void installPrompt.install().then((outcome) => {
                if (outcome === 'accepted') {
                  setInstallStatus('JARVIS was added to your device.');
                } else if (outcome === 'dismissed') {
                  setInstallStatus(
                    'Installation dismissed. You can install JARVIS any time from this screen.',
                  );
                } else {
                  setInstallStatus(
                    'This browser did not offer an install prompt. Use the Chrome menu instead.',
                  );
                }
              });
            }}
          >
            Install JARVIS
          </button>
        ) : (
          <p className="footnote">
            This browser is not offering an install prompt right now. On Android,
            open JARVIS in Chrome, tap the ⋮ menu and choose “Add to Home
            screen”. Installation needs HTTPS and appears once the app has loaded
            successfully.
          </p>
        )}
        {installStatus ? <p className="footnote">{installStatus}</p> : null}
      </section>

      <section className="settings-group" aria-labelledby="data-title">
        <div className="block-head">
          <h2 className="block-title" id="data-title">
            Local data
          </h2>
          <span className="block-note">{formatBytes(stats.bytes)}</span>
        </div>
        <div className="panel">
          <div className="status-row">
            <span className="status-key">Notes</span>
            <span className="status-val">{stats.notes}</span>
          </div>
          <div className="status-row">
            <span className="status-key">Tasks</span>
            <span className="status-val">{stats.tasks}</span>
          </div>
          <div className="status-row">
            <span className="status-key">Reminders</span>
            <span className="status-val">{stats.reminders}</span>
          </div>
          <div className="status-row">
            <span className="status-key">Contacts</span>
            <span className="status-val">{stats.contacts}</span>
          </div>
          <div className="status-row">
            <span className="status-key">Memories</span>
            <span className="status-val">{stats.memories}</span>
          </div>
          <div className="status-row">
            <span className="status-key">Conversations</span>
            <span className="status-val">{stats.conversations}</span>
          </div>
          <div className="status-row">
            <span className="status-key">Storage</span>
            <span className="status-val">This device only</span>
          </div>
        </div>
        <p className="danger-note">
          Clearing removes notes, tasks, reminders, memories, contacts, chat
          history, notification settings and theme preference from this device.
          This cannot be undone.
        </p>
        <button
          type="button"
          className="btn btn-danger btn-block"
          onClick={() => setConfirmOpen(true)}
        >
          <IconTrash width={18} height={18} />
          Clear local data
        </button>
      </section>

      <section className="settings-group" aria-labelledby="productivity-title">
        <div className="block-head">
          <h2 className="block-title" id="productivity-title">
            Productivity data
          </h2>
          <span className="block-note">{formatBytes(stats.bytes)} used</span>
        </div>
        <div className="settings-actions">
          <button type="button" className="btn btn-ghost" onClick={exportProductivity}>
            <IconNotes width={17} height={17} />
            Export notes &amp; tasks
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setDataAction('completed')}
            disabled={stats.completed === 0}
          >
            <IconTasks width={17} height={17} />
            Clear completed tasks ({stats.completed})
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setDataAction('chats')}
            disabled={stats.oldChats === 0}
          >
            <IconChat width={17} height={17} />
            Clear old chats ({stats.oldChats})
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => onNavigate('reminders')}>
            <IconReminder width={17} height={17} />
            Manage reminders
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => onNavigate('memory')}>
            <IconSpark width={17} height={17} />
            Manage memories
          </button>
        </div>
        <p className="voice-note">
          Export writes a JSON copy of your notes and tasks to this device. Nothing
          is uploaded, and chats older than seven days can be cleared here.
        </p>
      </section>

      <section className="settings-group" aria-labelledby="tools-title">
        <div className="block-head">
          <h2 className="block-title" id="tools-title">
            Device &amp; automation
          </h2>
          <span className="block-note">Stage 6</span>
        </div>
        <div className="settings-actions">
          <button type="button" className="btn btn-ghost" onClick={() => onNavigate('device')}>
            Device capabilities &amp; actions
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => onNavigate('personalisation')}
          >
            Personalisation
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => onNavigate('automations')}
          >
            Automations
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => onNavigate('data')}>
            Data &amp; privacy
          </button>
        </div>
        <p className="voice-note">
          Device capabilities are checked live. Nothing is reported as available
          until the browser confirms it.
        </p>
      </section>

      <section className="settings-group" aria-labelledby="about-title">
        <div className="block-head">
          <h2 className="block-title" id="about-title">
            About
          </h2>
        </div>
        <div className="panel">
          <div className="status-row">
            <span className="status-key">App</span>
            <span className="status-val">
              {APP_NAME} {APP_VERSION}
            </span>
          </div>
          <div className="status-row">
            <span className="status-key">Platform</span>
            <span className="status-val">Mobile web</span>
          </div>
          <div className="status-row">
            <span className="status-key">AI engine</span>
            <span className="status-val">{describeStatus(aiStatus)}</span>
          </div>
          <div className="status-row">
            <span className="status-key">Voice engine</span>
            <span className="status-val">
              {tts.supported ? 'On-device speech' : 'Not supported'}
            </span>
          </div>
          <div className="status-row">
            <span className="status-key">Notifications</span>
            <span className="status-val">
              {notificationsSupported() ? permissionLabel(permission) : 'Not supported here'}
            </span>
          </div>
          <div className="status-row">
            <span className="status-key">Phone dialer</span>
            <span className="status-val">
              {dialer.supported ? 'Handoff available' : 'Not available here'}
            </span>
          </div>
          <div className="status-row">
            <span className="status-key">API keys</span>
            <span className="status-val">Server-side only</span>
          </div>
        </div>
      </section>

      <p className="sr-only" role="status" aria-live="polite">
        {status}
      </p>

      <p className="footnote">{APP_NAME} {APP_VERSION}</p>

      <ConfirmDialog
        open={dataAction === 'completed'}
        title="Clear completed tasks?"
        message={`${stats.completed} completed ${stats.completed === 1 ? 'task' : 'tasks'} will be deleted. Pending tasks are kept.`}
        confirmLabel="Clear completed"
        destructive
        onConfirm={handleClearCompleted}
        onCancel={() => setDataAction(null)}
      />

      <ConfirmDialog
        open={dataAction === 'chats'}
        title="Clear old conversations?"
        message={`${stats.oldChats} ${stats.oldChats === 1 ? 'conversation' : 'conversations'} not used in the last seven days will be deleted from this device.`}
        confirmLabel="Clear old chats"
        destructive
        onConfirm={handleClearChats}
        onCancel={() => setDataAction(null)}
      />

      <ConfirmDialog
        open={confirmOpen}
        title="Clear all local data?"
        message="This permanently deletes every note, task, reminder, contact and chat message stored by JARVIS on this device."
        confirmLabel="Clear everything"
        destructive
        onConfirm={handleClearData}
        onCancel={() => setConfirmOpen(false)}
      />
    </section>
  );
}
