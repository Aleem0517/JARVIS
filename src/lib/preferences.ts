/**
 * JARVIS PERSONALISATION — Stage 6
 * ===============================
 * One store for how JARVIS behaves and looks: personality, custom response
 * instructions, accent colour, animation preference, dashboard density and the
 * user's own ordering of quick actions.
 *
 * Everything is normalised on read, so a preference added in a later stage — or
 * a corrupted value — can never crash a screen.
 */
import { useCallback } from 'react';
import { KEYS, readJSON, usePersistentState } from './storage';

export type PersonalityId =
  | 'professional'
  | 'concise'
  | 'detailed'
  | 'friendly'
  | 'technical';

export interface PersonalityOption {
  id: PersonalityId;
  label: string;
  description: string;
  /** Appended to the provider system prompt; ignored by the demo engine. */
  directive: string;
}

export const PERSONALITIES: PersonalityOption[] = [
  {
    id: 'professional',
    label: 'Professional',
    description: 'Calm, precise, business-like. The default JARVIS voice.',
    directive:
      'Tone: professional and precise. Complete sentences, no slang, no filler. Address the user respectfully.',
  },
  {
    id: 'concise',
    label: 'Concise',
    description: 'Shortest useful answer. One or two sentences.',
    directive:
      'Tone: concise. Answer in at most two short sentences. Omit pleasantries and background unless asked.',
  },
  {
    id: 'detailed',
    label: 'Detailed',
    description: 'Explains the reasoning and the next steps.',
    directive:
      'Tone: thorough. Explain the reasoning, then give the concrete next step. Use short paragraphs; lists only when comparing items.',
  },
  {
    id: 'friendly',
    label: 'Friendly',
    description: 'Warm and encouraging, still efficient.',
    directive:
      'Tone: warm and encouraging without being chatty. Keep answers useful and short, and acknowledge progress.',
  },
  {
    id: 'technical',
    label: 'Technical',
    description: 'Precise terminology, assumes familiarity.',
    directive:
      'Tone: technical. Use precise terminology, include concrete values and constraints, and skip beginner explanations.',
  },
];

export const DEFAULT_PERSONALITY: PersonalityId = 'professional';

export function personalityOption(id: PersonalityId): PersonalityOption {
  return PERSONALITIES.find((option) => option.id === id) ?? PERSONALITIES[0];
}

/* ------------------------------------------------------------------ accent */

export type AccentId = 'blue' | 'cyan' | 'violet' | 'emerald';

export interface AccentOption {
  id: AccentId;
  label: string;
  /** Primary and secondary accent, applied as CSS variables. */
  swatch: [string, string];
}

export const ACCENTS: AccentOption[] = [
  { id: 'blue', label: 'Electric blue', swatch: ['#3b82ff', '#22e6ff'] },
  { id: 'cyan', label: 'Cyan', swatch: ['#22e6ff', '#7df9ff'] },
  { id: 'violet', label: 'Violet', swatch: ['#8b5cff', '#c084fc'] },
  { id: 'emerald', label: 'Emerald', swatch: ['#18d68c', '#7bffd0'] },
];

export const DEFAULT_ACCENT: AccentId = 'blue';

export function accentOption(id: AccentId): AccentOption {
  return ACCENTS.find((option) => option.id === id) ?? ACCENTS[0];
}

/* -------------------------------------------------------------- shortcuts */

export type QuickActionId =
  | 'assistant'
  | 'voice'
  | 'note'
  | 'task'
  | 'reminder'
  | 'calls'
  | 'dialer'
  | 'automations'
  | 'briefing'
  | 'device';

export interface QuickActionMeta {
  id: QuickActionId;
  label: string;
  description: string;
}

export const QUICK_ACTION_CATALOGUE: QuickActionMeta[] = [
  { id: 'assistant', label: 'AI Assistant', description: 'Open the chat.' },
  { id: 'voice', label: 'Voice Mode', description: 'Start a spoken conversation.' },
  { id: 'note', label: 'Create Note', description: 'Jump to the note composer.' },
  { id: 'task', label: 'Add Task', description: 'Jump to the task composer.' },
  { id: 'reminder', label: 'Set Reminder', description: 'Jump to the reminder composer.' },
  { id: 'calls', label: 'Call Contact', description: 'Prepare a call with confirmation.' },
  { id: 'dialer', label: 'Open Dialer', description: 'Hand a number to the phone app.' },
  { id: 'automations', label: 'Automations', description: 'Run a multi-step routine.' },
  { id: 'briefing', label: 'Daily Briefing', description: 'Read today’s summary.' },
  { id: 'device', label: 'Device Check', description: 'See what this browser supports.' },
];

export const DEFAULT_QUICK_ACTIONS: QuickActionId[] = [
  'assistant',
  'voice',
  'note',
  'task',
  'reminder',
  'calls',
  'dialer',
];

/* ------------------------------------------------------------ preferences */

export type DashboardLayout = 'full' | 'compact';

export interface Preferences {
  personality: PersonalityId;
  /** Free-form instruction appended to the provider prompt. Max 400 chars. */
  customInstructions: string;
  accent: AccentId;
  animations: boolean;
  dashboardLayout: DashboardLayout;
  quickActions: QuickActionId[];
}

export const MAX_CUSTOM_INSTRUCTIONS = 400;

export const DEFAULT_PREFERENCES: Preferences = {
  personality: DEFAULT_PERSONALITY,
  customInstructions: '',
  accent: DEFAULT_ACCENT,
  animations: true,
  dashboardLayout: 'full',
  quickActions: DEFAULT_QUICK_ACTIONS,
};

const PERSONALITY_IDS = PERSONALITIES.map((option) => option.id);
const ACCENT_IDS = ACCENTS.map((option) => option.id);
const ACTION_IDS = QUICK_ACTION_CATALOGUE.map((option) => option.id);

function isActionId(value: unknown): value is QuickActionId {
  return typeof value === 'string' && ACTION_IDS.includes(value as QuickActionId);
}

/** Drops unknown shortcuts, removes duplicates and keeps a usable minimum. */
function normalizeQuickActions(input: unknown): QuickActionId[] {
  if (!Array.isArray(input)) return [...DEFAULT_QUICK_ACTIONS];
  const seen = new Set<QuickActionId>();
  for (const item of input) {
    if (isActionId(item) && !seen.has(item)) seen.add(item);
  }
  const list = [...seen];
  return list.length > 0 ? list.slice(0, 10) : [...DEFAULT_QUICK_ACTIONS];
}

export function normalizePreferences(
  input: Partial<Preferences> | null | undefined,
): Preferences {
  const base = DEFAULT_PREFERENCES;
  if (!input || typeof input !== 'object') return { ...base };

  const personality =
    typeof input.personality === 'string' && PERSONALITY_IDS.includes(input.personality as PersonalityId)
      ? (input.personality as PersonalityId)
      : base.personality;

  const accent =
    typeof input.accent === 'string' && ACCENT_IDS.includes(input.accent as AccentId)
      ? (input.accent as AccentId)
      : base.accent;

  return {
    personality,
    customInstructions:
      typeof input.customInstructions === 'string'
        ? input.customInstructions.slice(0, MAX_CUSTOM_INSTRUCTIONS)
        : base.customInstructions,
    accent,
    animations: typeof input.animations === 'boolean' ? input.animations : base.animations,
    dashboardLayout:
      input.dashboardLayout === 'compact' || input.dashboardLayout === 'full'
        ? input.dashboardLayout
        : base.dashboardLayout,
    quickActions: normalizeQuickActions(input.quickActions),
  };
}

export function loadPreferences(): Preferences {
  return normalizePreferences(readJSON<Partial<Preferences>>(KEYS.preferences, {}));
}

/** Shared hook: `update()` merges a patch and persists it immediately. */
export function usePreferences() {
  const [stored, setStored] = usePersistentState<Preferences>(
    KEYS.preferences,
    DEFAULT_PREFERENCES,
  );

  const prefs = normalizePreferences(stored);

  const update = useCallback(
    (patch: Partial<Preferences>) => {
      setStored((previous) =>
        normalizePreferences({ ...normalizePreferences(previous), ...patch }),
      );
    },
    [setStored],
  );

  return { prefs, update };
}

/**
 * Prompt block for a connected AI provider. The demo engine ignores this — the
 * Personalisation screen says so, rather than implying it changes demo output.
 */
export function buildPersonalityDirective(prefs: Preferences): string {
  const personality = personalityOption(prefs.personality);
  const lines = [personality.directive];
  const custom = prefs.customInstructions.trim();
  if (custom) {
    lines.push(
      `User response preferences (follow unless they conflict with safety): ${custom}`,
    );
  }
  return lines.join('\n');
}

/** Visual preferences are applied as attributes on <html>. */
export function applyVisualPreferences(prefs: Preferences): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const accent = accentOption(prefs.accent);
  root.dataset.accent = prefs.accent;
  root.dataset.animations = prefs.animations ? 'on' : 'off';
  root.dataset.dashboard = prefs.dashboardLayout;
  root.style.setProperty('--accent', accent.swatch[0]);
  root.style.setProperty('--accent-2', accent.swatch[1]);
}
