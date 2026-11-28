/**
 * JARVIS AUTOMATION ENGINE — Stage 6
 * =================================
 * Multi-step routines built from JARVIS's own features. Every step reads or
 * writes the real local stores, and each step reports its own status so the UI
 * can never claim a routine finished when a step failed.
 *
 * Safety rules:
 *  - Steps that hand a number to the phone dialer pause for confirmation.
 *  - Nothing here deletes user data; destructive work stays behind the explicit
 *    confirmations already used by Notes, Tasks, Reminders and Contacts.
 *  - A routine cannot run twice at once, and an identical run inside two seconds
 *    is refused, so a double tap never duplicates a briefing or a call.
 */
import type { Reminder, Screen, Task } from '../types';
import { PRIORITY_LABEL, PRIORITY_RANK } from '../types';
import { KEYS, readJSON, uid, writeJSON } from './storage';
import { loadNotes, loadTasks } from './records';
import { loadMemories } from './memory';
import { findContactByName, formatPhone, loadContacts } from './contacts';
import { setPendingCall } from './dialer';

export type AutomationStepKind =
  | 'tasks-summary'
  | 'reminders-upcoming'
  | 'notes-recent'
  | 'notes-search'
  | 'memories-list'
  | 'task-order'
  | 'overdue-list'
  | 'open-page'
  | 'prepare-call'
  | 'speak-summary';

export interface AutomationStep {
  id: string;
  kind: AutomationStepKind;
  label: string;
  params?: { query?: string; screen?: Screen; contact?: string };
  /** Pauses the run until the user confirms. */
  requiresConfirmation?: boolean;
}

export type StepStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped' | 'blocked';

export interface StepResult {
  stepId: string;
  label: string;
  status: StepStatus;
  detail: string;
}

export interface Automation {
  id: string;
  name: string;
  description: string;
  trigger: 'manual' | 'voice' | 'command';
  builtIn: boolean;
  steps: AutomationStep[];
}

export type RunStatus =
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'waiting-confirmation';

export interface AutomationRun {
  id: string;
  automationId: string;
  name: string;
  startedAt: number;
  finishedAt: number | null;
  status: RunStatus;
  steps: StepResult[];
  summary: string;
  pendingStepId: string | null;
  /** Set when a step asked JARVIS to open a page. */
  navigate?: Screen;
}

/* ------------------------------------------------------------- catalogues */

/** Steps a user may add in the builder. Call handoff is included with a confirm. */
export const BUILDABLE_STEPS: { kind: AutomationStepKind; label: string; description: string }[] = [
  { kind: 'tasks-summary', label: 'Read task summary', description: 'Counts of open, done and overdue tasks.' },
  { kind: 'overdue-list', label: 'List overdue tasks', description: 'Tasks past their due date.' },
  { kind: 'task-order', label: 'Suggest task order', description: 'Priority and due date, highest first.' },
  { kind: 'reminders-upcoming', label: 'Read upcoming reminders', description: 'Future reminders, soonest first.' },
  { kind: 'notes-recent', label: 'Read recent notes', description: 'The three most recently edited notes.' },
  { kind: 'notes-search', label: 'Search notes', description: 'Find notes containing a word.' },
  { kind: 'memories-list', label: 'Read saved memories', description: 'Facts the user asked JARVIS to keep.' },
  { kind: 'prepare-call', label: 'Prepare a call', description: 'Needs confirmation before the dialer opens.' },
  { kind: 'open-page', label: 'Open a JARVIS page', description: 'Jump to a screen at the end of the run.' },
  { kind: 'speak-summary', label: 'Offer to speak summary', description: 'Make the result available to text-to-speech.' },
];

const step = (
  kind: AutomationStepKind,
  label: string,
  extra: Partial<AutomationStep> = {},
): AutomationStep => ({ id: `${kind}-${uid().slice(0, 6)}`, kind, label, ...extra });

export const BUILT_IN_AUTOMATIONS: Automation[] = [
  {
    id: 'daily-briefing',
    name: 'Daily briefing',
    description: 'Today’s tasks, upcoming reminders and what is still open.',
    trigger: 'manual',
    builtIn: true,
    steps: [
      step('tasks-summary', 'Read today’s tasks'),
      step('overdue-list', 'Check overdue items'),
      step('reminders-upcoming', 'Find upcoming reminders'),
      step('speak-summary', 'Offer to speak the summary'),
    ],
  },
  {
    id: 'study-session',
    name: 'Study session',
    description: 'Study tasks, their deadlines and the notes you saved about them.',
    trigger: 'manual',
    builtIn: true,
    steps: [
      step('notes-search', 'Find study notes', { params: { query: 'study' } }),
      step('task-order', 'Order study tasks'),
      step('reminders-upcoming', 'Show upcoming deadlines'),
      step('speak-summary', 'Offer to speak the plan'),
    ],
  },
  {
    id: 'task-organisation',
    name: 'Task organisation',
    description: 'Group pending work by priority and flag anything overdue.',
    trigger: 'manual',
    builtIn: true,
    steps: [
      step('tasks-summary', 'Read pending tasks'),
      step('overdue-list', 'Identify overdue items'),
      step('task-order', 'Sort by priority and due date'),
    ],
  },
  {
    id: 'call-preparation',
    name: 'Call preparation',
    description: 'Find a saved contact, show the number, then ask before dialling.',
    trigger: 'manual',
    builtIn: true,
    steps: [
      step('prepare-call', 'Prepare the call', { requiresConfirmation: true }),
      step('open-page', 'Open the Calls screen', { params: { screen: 'calls' } }),
    ],
  },
  {
    id: 'project-preparation',
    name: 'Project preparation',
    description: 'Project notes, related tasks and upcoming project reminders.',
    trigger: 'manual',
    builtIn: true,
    steps: [
      step('notes-search', 'Find project notes', { params: { query: 'project' } }),
      step('task-order', 'Show related tasks'),
      step('reminders-upcoming', 'Show project reminders'),
    ],
  },
];

/* -------------------------------------------------------------- persistence */

function isStepKind(value: unknown): value is AutomationStepKind {
  return BUILDABLE_STEPS.some((entry) => entry.kind === value);
}

function normalizeStep(raw: Partial<AutomationStep>, index: number): AutomationStep | null {
  if (!raw || !isStepKind(raw.kind)) return null;
  const meta = BUILDABLE_STEPS.find((entry) => entry.kind === raw.kind);
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `step-${index}-${uid().slice(0, 6)}`,
    kind: raw.kind,
    label: typeof raw.label === 'string' && raw.label ? raw.label : meta?.label ?? 'Step',
    params:
      raw.params && typeof raw.params === 'object'
        ? {
            query: typeof raw.params.query === 'string' ? raw.params.query : undefined,
            contact: typeof raw.params.contact === 'string' ? raw.params.contact : undefined,
            screen: typeof raw.params.screen === 'string' ? (raw.params.screen as Screen) : undefined,
          }
        : undefined,
    requiresConfirmation: raw.requiresConfirmation === true,
  };
}

function normalizeAutomation(raw: Partial<Automation>, index: number): Automation | null {
  if (!raw || typeof raw.name !== 'string' || !raw.name.trim()) return null;
  const steps = Array.isArray(raw.steps)
    ? raw.steps
        .map((entry, position) => normalizeStep(entry ?? {}, position))
        .filter((entry): entry is AutomationStep => entry !== null)
    : [];
  if (steps.length === 0) return null;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `custom-${index}-${uid().slice(0, 6)}`,
    name: raw.name.trim().slice(0, 60),
    description: typeof raw.description === 'string' ? raw.description.slice(0, 200) : '',
    trigger: raw.trigger === 'voice' || raw.trigger === 'command' ? raw.trigger : 'manual',
    builtIn: false,
    steps: steps.slice(0, 8),
  };
}

export function loadCustomAutomations(): Automation[] {
  const raw = readJSON<Partial<Automation>[]>(KEYS.automations, []);
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry, index) => normalizeAutomation(entry ?? {}, index))
    .filter((entry): entry is Automation => entry !== null);
}

export function saveCustomAutomations(list: Automation[]): void {
  writeJSON(KEYS.automations, list);
}

/** Built-ins first, then the user's own routines. */
export function loadAutomations(): Automation[] {
  return [...BUILT_IN_AUTOMATIONS, ...loadCustomAutomations()];
}

export function findAutomation(id: string): Automation | undefined {
  return loadAutomations().find((automation) => automation.id === id);
}

export function upsertAutomation(input: {
  id?: string;
  name: string;
  description: string;
  steps: AutomationStep[];
}): Automation[] {
  const existing = loadCustomAutomations();
  const cleaned = normalizeAutomation({ ...input, builtIn: false }, existing.length);
  if (!cleaned) return existing;
  const next = input.id && existing.some((item) => item.id === input.id)
    ? existing.map((item) => (item.id === input.id ? { ...cleaned, id: input.id } : item))
    : [...existing, cleaned];
  saveCustomAutomations(next);
  return next;
}

export function removeAutomation(id: string): Automation[] {
  const next = loadCustomAutomations().filter((item) => item.id !== id);
  saveCustomAutomations(next);
  return next;
}

export function loadRuns(): AutomationRun[] {
  const raw = readJSON<AutomationRun[]>(KEYS.automationRuns, []);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((run) => run && typeof run.name === 'string')
    .map((run) => ({
      ...run,
      steps: Array.isArray(run.steps) ? run.steps : [],
      summary: typeof run.summary === 'string' ? run.summary : '',
      pendingStepId: null,
    }))
    .slice(0, 20);
}

function saveRun(run: AutomationRun): void {
  writeJSON(KEYS.automationRuns, [run, ...loadRuns()].slice(0, 20));
}

export function clearRunHistory(): void {
  writeJSON(KEYS.automationRuns, []);
}

/* ------------------------------------------------------------ step reading */

const dayFormatter = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

const momentFormatter = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

function todayIso(): string {
  const now = new Date();
  const month = `${now.getMonth() + 1}`.padStart(2, '0');
  const day = `${now.getDate()}`.padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function formatDue(dueDate: string): string {
  if (!dueDate) return 'no due date';
  const parsed = new Date(`${dueDate}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? dueDate : dayFormatter.format(parsed);
}

function loadReminders(): Reminder[] {
  const raw = readJSON<Reminder[]>(KEYS.reminders, []);
  return Array.isArray(raw) ? raw.filter((item) => item && typeof item.datetime === 'string') : [];
}

function pendingTasks(): Task[] {
  return loadTasks().filter((task) => !task.done);
}

function overdueTasks(): Task[] {
  const today = todayIso();
  return pendingTasks().filter((task) => task.dueDate && task.dueDate < today);
}

interface StepOutcome {
  status: Exclude<StepStatus, 'pending' | 'running'>;
  detail: string;
  navigate?: Screen;
}

function readStep(current: AutomationStep): StepOutcome {
  switch (current.kind) {
    case 'tasks-summary': {
      const tasks = loadTasks();
      const open = tasks.filter((task) => !task.done).length;
      const done = tasks.length - open;
      const overdue = overdueTasks().length;
      if (tasks.length === 0) {
        return { status: 'done', detail: 'No tasks saved yet.' };
      }
      return {
        status: 'done',
        detail: `${tasks.length} tasks · ${open} open · ${done} done${overdue ? ` · ${overdue} overdue` : ''}.`,
      };
    }

    case 'overdue-list': {
      const overdue = overdueTasks();
      if (overdue.length === 0) return { status: 'done', detail: 'Nothing is overdue.' };
      const listed = overdue
        .slice(0, 3)
        .map((task) => `${task.title} (${formatDue(task.dueDate)})`)
        .join('; ');
      return {
        status: 'done',
        detail: `${overdue.length} overdue: ${listed}${overdue.length > 3 ? ' and more' : ''}.`,
      };
    }

    case 'task-order': {
      const ordered = [...pendingTasks()].sort((a, b) => {
        const byPriority = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
        if (byPriority !== 0) return byPriority;
        if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
        if (a.dueDate) return -1;
        if (b.dueDate) return 1;
        return b.createdAt - a.createdAt;
      });
      if (ordered.length === 0) return { status: 'done', detail: 'No pending tasks to order.' };
      const plan = ordered
        .slice(0, 4)
        .map(
          (task, index) =>
            `${index + 1}. ${task.title} — ${PRIORITY_LABEL[task.priority]}, ${formatDue(task.dueDate)}`,
        )
        .join('\n');
      return { status: 'done', detail: `Suggested order:\n${plan}` };
    }

    case 'reminders-upcoming': {
      const now = Date.now();
      const upcoming = loadReminders()
        .filter((reminder) => !reminder.completed)
        .map((reminder) => ({ reminder, at: new Date(reminder.datetime).getTime() }))
        .filter((entry) => Number.isFinite(entry.at) && entry.at >= now)
        .sort((a, b) => a.at - b.at);
      if (upcoming.length === 0) return { status: 'done', detail: 'No upcoming reminders.' };
      const listed = upcoming
        .slice(0, 3)
        .map((entry) => `${entry.reminder.title} (${momentFormatter.format(entry.at)})`)
        .join('; ');
      return {
        status: 'done',
        detail: `${upcoming.length} upcoming: ${listed}${upcoming.length > 3 ? ' and more' : ''}.`,
      };
    }

    case 'notes-recent': {
      const notes = [...loadNotes()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 3);
      if (notes.length === 0) return { status: 'done', detail: 'No notes saved yet.' };
      return {
        status: 'done',
        detail: `Recent notes: ${notes
          .map((note) => note.title || note.text.slice(0, 30))
          .join('; ')}.`,
      };
    }

    case 'notes-search': {
      const query = (current.params?.query ?? '').trim().toLowerCase();
      if (!query) return { status: 'failed', detail: 'This step needs a search word.' };
      const matches = loadNotes().filter(
        (note) =>
          note.title.toLowerCase().includes(query) ||
          note.text.toLowerCase().includes(query) ||
          note.category.toLowerCase().includes(query),
      );
      if (matches.length === 0) {
        return { status: 'done', detail: `No notes mention “${query}”.` };
      }
      return {
        status: 'done',
        detail: `${matches.length} note${matches.length === 1 ? '' : 's'} mention “${query}”: ${matches
          .slice(0, 3)
          .map((note) => note.title || note.text.slice(0, 28))
          .join('; ')}.`,
      };
    }

    case 'memories-list': {
      const memories = loadMemories();
      if (memories.length === 0) return { status: 'done', detail: 'No saved memories yet.' };
      return {
        status: 'done',
        detail: `${memories.length} saved memories. Latest: ${memories
          .slice(0, 2)
          .map((memory) => memory.text.slice(0, 60))
          .join('; ')}.`,
      };
    }

    case 'prepare-call': {
      const contacts = loadContacts();
      const wanted = (current.params?.contact ?? '').trim();
      const contact = wanted
        ? findContactByName(contacts, wanted)
        : contacts.length === 1
          ? contacts[0]
          : undefined;
      if (!contact) {
        return {
          status: 'blocked',
          detail: wanted
            ? `No saved contact matches “${wanted}”. Add it on the Contacts screen first.`
            : 'Add or name a contact before preparing a call.',
        };
      }
      setPendingCall({ name: contact.name, phone: contact.phone, source: 'command' });
      return {
        status: 'done',
        detail: `Prepared ${contact.name} (${formatPhone(contact.phone)}). The dialer opens only after you confirm on the Calls screen.`,
        navigate: 'calls',
      };
    }

    case 'open-page': {
      const screen = current.params?.screen ?? 'home';
      return { status: 'done', detail: `Ready to open ${screen}.`, navigate: screen };
    }

    case 'speak-summary':
      return {
        status: 'done',
        detail: 'Summary is ready to be spoken with the speaker button.',
      };

    default:
      return { status: 'failed', detail: 'Unsupported step — skipped.' };
  }
}

/* -------------------------------------------------------------- execution */

const activeRuns = new Set<string>();
const lastRunAt = new Map<string, number>();
const DUPLICATE_WINDOW = 2000;

function blankRun(automation: Automation): AutomationRun {
  return {
    id: uid(),
    automationId: automation.id,
    name: automation.name,
    startedAt: Date.now(),
    finishedAt: null,
    status: 'running',
    summary: '',
    pendingStepId: null,
    steps: automation.steps.map((entry) => ({
      stepId: entry.id,
      label: entry.label,
      status: 'pending' as StepStatus,
      detail: '',
    })),
  };
}

function summarize(run: AutomationRun): string {
  const done = run.steps.filter((entry) => entry.status === 'done');
  const failed = run.steps.filter(
    (entry) => entry.status === 'failed' || entry.status === 'blocked',
  );
  const lines = done.map((entry) => `• ${entry.detail}`).filter((line) => line.trim().length > 2);
  if (failed.length > 0) {
    lines.push(`• Needs attention: ${failed.map((entry) => entry.detail).join(' ')}`);
  }
  if (lines.length === 0) return 'Nothing to report for this routine.';
  return lines.join('\n');
}

/**
 * Runs a routine from the start. Returns a run that is either finished or
 * paused on a step that needs confirmation — never a run that silently skipped
 * a confirmation.
 */
/**
 * Runs every step immediately and synchronously.
 *
 * Every step reads local storage synchronously, so a chat turn can show the
 * real outcome instead of a placeholder "running" status.
 */
export function runAutomationNow(
  automation: Automation,
  options: { confirmedStepIds?: string[] } = {},
): AutomationRun {
  const confirmed = new Set(options.confirmedStepIds ?? []);

  if (activeRuns.has(automation.id)) {
    const blocked = blankRun(automation);
    blocked.status = 'failed';
    blocked.finishedAt = Date.now();
    blocked.summary = 'That routine is already running. Wait for it to finish.';
    return blocked;
  }

  const previous = lastRunAt.get(automation.id) ?? 0;
  if (Date.now() - previous < DUPLICATE_WINDOW) {
    const blocked = blankRun(automation);
    blocked.status = 'failed';
    blocked.finishedAt = Date.now();
    blocked.summary = 'Just ran a moment ago — duplicate runs are ignored.';
    return blocked;
  }

  activeRuns.add(automation.id);
  lastRunAt.set(automation.id, Date.now());
  const run = blankRun(automation);

  try {
    for (const current of automation.steps) {
      const result = run.steps.find((entry) => entry.stepId === current.id);
      if (!result) continue;

      if (current.requiresConfirmation && !confirmed.has(current.id)) {
        run.status = 'waiting-confirmation';
        run.pendingStepId = current.id;
        run.summary = summarize(run);
        return run;
      }

      result.status = 'running';
      const outcome = readStep(current);
      result.status = outcome.status;
      result.detail = outcome.detail;
      if (outcome.navigate) run.navigate = outcome.navigate;
    }

    const failed = run.steps.some(
      (entry) => entry.status === 'failed' || entry.status === 'blocked',
    );
    run.status = failed ? 'failed' : 'completed';
    run.finishedAt = Date.now();
    run.summary = summarize(run);
    saveRun(run);
    return run;
  } finally {
    activeRuns.delete(automation.id);
  }
}

/** Async wrapper for callers that prefer to await a run. */
export async function startAutomation(
  automation: Automation,
  options: { confirmedStepIds?: string[] } = {},
): Promise<AutomationRun> {
  return runAutomationNow(automation, options);
}

/** Continues a paused run after the user confirmed (or declined) the step. */
export async function resumeAutomation(
  paused: AutomationRun,
  automation: Automation,
  decision: 'confirm' | 'cancel',
): Promise<AutomationRun> {
  if (decision === 'cancel') {
    const cancelled: AutomationRun = {
      ...paused,
      status: 'cancelled',
      finishedAt: Date.now(),
      pendingStepId: null,
      steps: paused.steps.map((entry) =>
        entry.stepId === paused.pendingStepId
          ? { ...entry, status: 'skipped' as StepStatus, detail: 'Cancelled by you.' }
          : entry,
      ),
      summary: 'Routine cancelled. Nothing was dialled.',
    };
    saveRun(cancelled);
    return cancelled;
  }

  const pendingStep = automation.steps.find((entry) => entry.id === paused.pendingStepId);
  if (!pendingStep) {
    return { ...paused, status: 'cancelled', summary: 'Nothing left to confirm.' };
  }

  const result = readStep(pendingStep);
  const steps = paused.steps.map((entry) =>
    entry.stepId === pendingStep.id
      ? { ...entry, status: result.status, detail: result.detail }
      : entry,
  );

  const remaining = automation.steps.slice(automation.steps.indexOf(pendingStep) + 1);
  const run: AutomationRun = {
    ...paused,
    steps,
    pendingStepId: null,
    status: 'running',
    navigate: result.navigate ?? paused.navigate,
  };

  for (const current of remaining) {
    const entry = run.steps.find((item) => item.stepId === current.id);
    if (!entry) continue;
    entry.status = 'running';
    const outcome = readStep(current);
    entry.status = outcome.status;
    entry.detail = outcome.detail;
    if (outcome.navigate) run.navigate = outcome.navigate;
  }

  const failed = run.steps.some(
    (entry) => entry.status === 'failed' || entry.status === 'blocked',
  );
  run.status = failed ? 'failed' : 'completed';
  run.finishedAt = Date.now();
  run.summary = summarize(run);
  saveRun(run);
  return run;
}

/** Cancel a run that never started executing (paused on confirmation). */
export function cancelRun(paused: AutomationRun): AutomationRun {
  const cancelled: AutomationRun = {
    ...paused,
    status: 'cancelled',
    finishedAt: Date.now(),
    pendingStepId: null,
    steps: paused.steps.map((entry) =>
      entry.status === 'pending' ? { ...entry, status: 'skipped', detail: 'Cancelled.' } : entry,
    ),
    summary: 'Routine cancelled before completing.',
  };
  saveRun(cancelled);
  return cancelled;
}

/** Matches a spoken or typed sentence to a routine, e.g. "run my daily briefing". */
export function matchAutomation(text: string): Automation | undefined {
  const needle = text.toLowerCase();
  if (!/\b(run|start|do|give|show|prepare|open)\b/.test(needle)) return undefined;
  const scored = loadAutomations()
    .map((automation) => {
      const name = automation.name.toLowerCase();
      const words = name.split(' ');
      let score = 0;
      if (needle.includes(name)) score += 40;
      for (const word of words) {
        if (word.length > 3 && needle.includes(word)) score += 8;
      }
      if (automation.id === 'daily-briefing' && /\bbriefing|summary|overview\b/.test(needle)) score += 14;
      if (automation.id === 'study-session' && /\bstudy|revision\b/.test(needle)) score += 14;
      if (automation.id === 'task-organisation' && /\borganise|organize|priorit\b/.test(needle)) score += 14;
      if (automation.id === 'call-preparation' && /\bcall\b/.test(needle)) score += 10;
      if (automation.id === 'project-preparation' && /\bproject\b/.test(needle)) score += 14;
      return { automation, score };
    })
    .filter((entry) => entry.score >= 14)
    .sort((a, b) => b.score - a.score);

  return scored[0]?.automation;
}
