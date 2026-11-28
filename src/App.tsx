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

  const navigate = useCallback((next: Screen) => {
    if (screenRef.current === next) return;
    screenRef.current = next;
    // Keeps the Android back gesture inside the app instead of leaving it.
    window.history.pushState({ jarvisScreen: next }, '');
    setScreen(next);
  }, []);

  useEffect(() => {
    window.history.replaceState({ jarvisScreen: 'home' }, '');
    const onPopState = (event: PopStateEvent) => {
      const state = event.state as { jarvisScreen?: Screen } | null;
      const next = state?.jarvisScreen ?? 'home';
      screenRef.current = next;
      setScreen(next);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const known = THEME_OPTIONS.some((option) => option.id === theme);
    const applied: ThemeId = known ? theme : 'dark';
    root.dataset.theme = applied;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', THEME_COLORS[applied]);
  }, [theme]);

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
        </div>
      </main>
      <BottomNav active={screen} onChange={navigate} />
    </div>
  );
}
