import { useEffect, useMemo, useState } from 'react';
import type { AiStatus, Note, Reminder, Screen, Task, ThemeId } from '../types';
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
import { loadConversations } from '../lib/conversations';
import { RATE_RANGE, VOLUME_RANGE, useVoicePreferences } from '../lib/voiceSettings';
import { useSpeechSynthesis } from '../hooks/useSpeechSynthesis';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ScreenHead } from '../components/ScreenHead';
import {
  IconChat,
  IconChevronRight,
  IconReminder,
  IconShield,
  IconSpark,
  IconTrash,
} from '../components/Icons';
import { IconMic, IconSpeaker, IconStop } from '../components/VoiceIcons';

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
  const [refreshToken, setRefreshToken] = useState(0);
  const [status, setStatus] = useState('');
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);

  const { prefs: voicePrefs, update: updateVoice } = useVoicePreferences();
  const tts = useSpeechSynthesis(voicePrefs);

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
    return {
      notes: readJSON<Note[]>(KEYS.notes, []).length,
      tasks: readJSON<Task[]>(KEYS.tasks, []).length,
      reminders: readJSON<Reminder[]>(KEYS.reminders, []).length,
      memories: loadMemories().length,
      conversations: loadConversations().length,
      bytes: usage.bytes,
    };
  }, [refreshToken]);

  function testVoice() {
    tts.speak(
      'JARVIS voice systems online. Speech speed and volume match your preferences.',
    );
  }

  function handleClearData() {
    clearAllData();
    onThemeChange(theme);
    onDataCleared();
    setRefreshToken((value) => value + 1);
    setConfirmOpen(false);
    setStatus('All local JARVIS data cleared.');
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
                {stats.reminders} scheduled · notifications later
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
          Clearing removes notes, tasks, reminders, memories, chat history and
          theme preference from this device. This cannot be undone.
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
            <span className="status-val">Phone edition</span>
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
            <span className="status-val">Later update</span>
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

      <p className="footnote">{APP_NAME} {APP_VERSION} · Phone edition</p>

      <ConfirmDialog
        open={confirmOpen}
        title="Clear all local data?"
        message="This permanently deletes every note, task, reminder and chat message stored by JARVIS on this device."
        confirmLabel="Clear everything"
        destructive
        onConfirm={handleClearData}
        onCancel={() => setConfirmOpen(false)}
      />
    </section>
  );
}
