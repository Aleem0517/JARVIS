import { useCallback, useEffect, useRef, useState } from 'react';
import type { Screen, ThemeId } from './types';
import { THEME_OPTIONS } from './types';
import { KEYS, usePersistentState } from './lib/storage';
import { BottomNav } from './components/BottomNav';
import HomeScreen from './screens/HomeScreen';
import AssistantScreen from './screens/AssistantScreen';
import NotesScreen from './screens/NotesScreen';
import TasksScreen from './screens/TasksScreen';
import RemindersScreen from './screens/RemindersScreen';
import SettingsScreen from './screens/SettingsScreen';
import MemoryScreen from './screens/MemoryScreen';
import HistoryScreen from './screens/HistoryScreen';
import VoiceScreen from './screens/VoiceScreen';
import CallsScreen from './screens/CallsScreen';
import ContactsScreen from './screens/ContactsScreen';
import DeviceScreen from './screens/DeviceScreen';
import PersonalisationScreen from './screens/PersonalisationScreen';
import AutomationsScreen from './screens/AutomationsScreen';
import DataScreen from './screens/DataScreen';
import { applyVisualPreferences, usePreferences } from './lib/preferences';
import {
  notificationPermission,
  registerNotificationWorker,
  runNotificationSweep,
  useNotificationPreferences,
} from './lib/notifications';

const THEME_COLORS: Record<ThemeId, string> = {
  dark: '#04060d',
  navy: '#03080f',
  cyan: '#03060a',
};

export default function App() {
  const [screen, setScreen] = useState<Screen>('home');
  const [theme, setTheme] = usePersistentState<ThemeId>(KEYS.theme, 'dark');
  const [dataEpoch, setDataEpoch] = useState(0);
  const screenRef = useRef<Screen>('home');
  const { prefs: personalisation } = usePreferences();
  const { prefs: notificationPrefs } = useNotificationPreferences();

  const navigate = useCallback((next: Screen) => {
    if (screenRef.current === next) return;
    screenRef.current = next;
    // Keeps the Android back gesture inside the app instead of leaving it.
    window.history.pushState({ jarvisScreen: next }, '');
    setScreen(next);
  }, []);

  useEffect(() => {
    window.history.replaceState({ jarvisScreen: 'home' }, '');
    // A notification tap opens JARVIS with ?open=<screen>.
    const requested = new URLSearchParams(window.location.search).get('open');
    const allowed: Screen[] = [
      'home',
      'assistant',
      'notes',
      'tasks',
      'reminders',
      'settings',
      'memory',
      'history',
      'voice',
      'calls',
      'contacts',
      'device',
      'personalisation',
      'automations',
      'data',
    ];
    const target = allowed.find((candidate) => candidate === requested);
    if (target && target !== 'home') {
      screenRef.current = target;
      window.history.replaceState({ jarvisScreen: target }, '');
      setScreen(target);
    }

    const onPopState = (event: PopStateEvent) => {
      const state = event.state as { jarvisScreen?: Screen } | null;
      const next = state?.jarvisScreen ?? 'home';
      screenRef.current = next;
      setScreen(next);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  /**
   * Notification delivery: JARVIS has no push server, so the sweep runs while the
   * app is open. It only notifies when the user enabled it and the browser
   * actually granted permission; the ledger inside the sweep prevents repeats.
   */
  useEffect(() => {
    if (!notificationPrefs.enabled) return;
    if (notificationPermission() !== 'granted') return;

    let cancelled = false;
    const tick = () => {
      if (cancelled) return;
      void runNotificationSweep(notificationPrefs);
    };

    void registerNotificationWorker();
    tick();
    const timer = window.setInterval(tick, 30_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [
    notificationPrefs.enabled,
    notificationPrefs.reminders,
    notificationPrefs.tasks,
    notificationPrefs.leadMinutes,
  ]);

  useEffect(() => {
    const root = document.documentElement;
    const known = THEME_OPTIONS.some((option) => option.id === theme);
    const applied: ThemeId = known ? theme : 'dark';
    root.dataset.theme = applied;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', THEME_COLORS[applied]);
  }, [theme]);

  // Accent colour, motion preference and layout are applied at the document root
  // so every existing Stage 1–5 screen picks them up without a rewrite.
  useEffect(() => {
    applyVisualPreferences(personalisation);
  }, [personalisation]);

  const handleDataCleared = useCallback(() => {
    setDataEpoch((value) => value + 1);
  }, []);

  return (
    <div className="app-shell">
      <main className="app-main">
        <div className="screen-wrap" key={`${screen}-${dataEpoch}`}>
          {screen === 'home' && <HomeScreen onNavigate={navigate} />}
          {screen === 'assistant' && <AssistantScreen onNavigate={navigate} />}
          {screen === 'notes' && <NotesScreen />}
          {screen === 'tasks' && <TasksScreen />}
          {screen === 'reminders' && <RemindersScreen onNavigate={navigate} />}
          {screen === 'settings' && (
            <SettingsScreen
              theme={theme}
              onThemeChange={setTheme}
              onNavigate={navigate}
              onDataCleared={handleDataCleared}
            />
          )}
          {screen === 'memory' && <MemoryScreen onNavigate={navigate} />}
          {screen === 'history' && <HistoryScreen onNavigate={navigate} />}
          {screen === 'voice' && <VoiceScreen onNavigate={navigate} />}
          {screen === 'calls' && <CallsScreen onNavigate={navigate} />}
          {screen === 'contacts' && <ContactsScreen onNavigate={navigate} />}
          {screen === 'device' && <DeviceScreen onNavigate={navigate} />}
          {screen === 'personalisation' && <PersonalisationScreen onNavigate={navigate} />}
          {screen === 'automations' && <AutomationsScreen onNavigate={navigate} />}
          {screen === 'data' && (
            <DataScreen onNavigate={navigate} onDataCleared={handleDataCleared} />
          )}
        </div>
      </main>
      <BottomNav active={screen} onChange={navigate} />
    </div>
  );
}
