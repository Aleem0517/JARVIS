/**
 * JARVIS AI BRAIN — Stage 6
 * ========================
 * The orchestration layer between a sentence and a real JARVIS feature.
 *
 * Order of work:
 *  1. A pending clarification answer, or an explicit command, goes straight to
 *     `commandRunner` (the Stage 4 executor) — the brain never re-implements it.
 *  2. Otherwise the sentence is matched against the automation routines.
 *  3. Otherwise it is ordinary conversation and the Stage 2 AI engine answers.
 *
 * Every branch returns a typed status, so the chat can show "waiting for
 * confirmation", "missing information" or "failed" instead of a vague success.
 */
import type { Screen } from '../types';
import { parseCommand } from './commands';
import { runCommand } from './commandRunner';
import type { CommandOutcome, PendingClarification } from './commandRunner';
import type { ParsedCommand } from './commands';
import {
  matchAutomation,
  startAutomation,
  resumeAutomation,
  type Automation,
  type AutomationRun,
} from './automation';

export type CommandCategory =
  | 'conversation'
  | 'notes'
  | 'tasks'
  | 'reminders'
  | 'memory'
  | 'contacts'
  | 'calling'
  | 'voice'
  | 'settings'
  | 'automation'
  | 'web';

export const CATEGORY_LABEL: Record<CommandCategory, string> = {
  conversation: 'Conversation',
  notes: 'Notes',
  tasks: 'Tasks',
  reminders: 'Reminders',
  memory: 'Memory',
  contacts: 'Contacts',
  calling: 'Calling',
  voice: 'Voice',
  settings: 'Settings',
  automation: 'Automation',
  web: 'Web',
};

/** The five outcomes Module 2 asks for, plus the demo/provider split. */
export type ActionStatus =
  | 'success'
  | 'failed'
  | 'needs-confirmation'
  | 'unsupported'
  | 'missing-info';

export interface BrainResult {
  category: CommandCategory;
  status: ActionStatus;
  /** Present when a JARVIS feature handled the sentence. */
  outcome?: CommandOutcome;
  /** Present when the sentence triggered an automation routine. */
  run?: AutomationRun;
  automation?: Automation;
  /** True when the AI engine should answer instead. */
  conversational: boolean;
  /** Short machine-readable note for the chat badge. */
  note: string;
}

function intentOf(command: ParsedCommand | null): string {
  if (!command) return '';
  const value = (command as unknown as { intent?: unknown }).intent;
  return typeof value === 'string' ? value : '';
}

/** Maps a Stage 4 intent onto a router category. */
export function categoriseCommand(command: ParsedCommand | null): CommandCategory {
  const intent = intentOf(command).toLowerCase();
  if (!intent) return 'conversation';
  if (/note/.test(intent)) return 'notes';
  if (/task/.test(intent)) return 'tasks';
  if (/reminder/.test(intent)) return 'reminders';
  if (/memor|remember|forget/.test(intent)) return 'memory';
  if (/contact/.test(intent)) return 'contacts';
  if (/call|dial/.test(intent)) return 'calling';
  if (/voice|speak|listen/.test(intent)) return 'voice';
  if (/setting|theme|personal/.test(intent)) return 'settings';
  if (/web|search|browse|url/.test(intent)) return 'web';
  return 'conversation';
}

function statusOf(outcome: CommandOutcome): ActionStatus {
  if (outcome.confirm) return 'needs-confirmation';
  if (outcome.clarify) return 'missing-info';
  if (outcome.action === 'clear-chat' || outcome.action === 'forget-all') return 'needs-confirmation';
  return 'success';
}

function statusOfRun(run: AutomationRun): ActionStatus {
  if (run.status === 'waiting-confirmation') return 'needs-confirmation';
  if (run.status === 'failed') return 'failed';
  if (run.status === 'cancelled') return 'unsupported';
  return 'success';
}

export interface RouteOptions {
  source?: 'chat' | 'voice';
  /** A command already resolved from a pending clarification question. */
  command?: ParsedCommand | null;
  /** Skip automations (used while answering a clarification). */
  skipAutomation?: boolean;
}

/** Routes one user sentence to a feature, an automation, or the AI engine. */
export function routeMessage(text: string, options: RouteOptions = {}): BrainResult {
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      category: 'conversation',
      status: 'missing-info',
      conversational: false,
      note: 'Empty message',
    };
  }

  const command = options.command !== undefined ? options.command : parseCommand(trimmed);

  if (command) {
    const outcome = runCommand(command, { source: options.source ?? 'chat' });
    const category = categoriseCommand(command);
    const status = statusOf(outcome);
    return {
      category,
      status,
      outcome,
      conversational: false,
      note:
        status === 'needs-confirmation'
          ? `${CATEGORY_LABEL[category]} · awaiting your confirmation`
          : status === 'missing-info'
            ? `${CATEGORY_LABEL[category]} · needs one more detail`
            : `${CATEGORY_LABEL[category]} · done`,
    };
  }

  if (!options.skipAutomation) {
    const automation = matchAutomation(trimmed);
    if (automation) {
      const run = startAutomationSync(automation);
      return {
        category: 'automation',
        status: statusOfRun(run),
        run,
        automation,
        conversational: false,
        note:
          run.status === 'waiting-confirmation'
            ? 'Automation · confirmation needed'
            : run.status === 'failed'
              ? 'Automation · needs attention'
              : 'Automation · completed',
      };
    }
  }

  return {
    category: 'conversation',
    status: 'unsupported',
    conversational: true,
    note: 'Conversation · AI engine',
  };
}

/**
 * Automations are async by design, but a chat turn needs an immediate result.
 * Every current step reads local storage synchronously, so the run is already
 * complete when the promise settles — we surface that settled value.
 */
function startAutomationSync(automation: Automation): AutomationRun {
  let settled: AutomationRun | null = null;
  void startAutomation(automation).then((run) => {
    settled = run;
  });
  return (
    settled ?? {
      id: `pending-${automation.id}`,
      automationId: automation.id,
      name: automation.name,
      startedAt: Date.now(),
      finishedAt: null,
      status: 'running',
      steps: automation.steps.map((entry) => ({
        stepId: entry.id,
        label: entry.label,
        status: 'pending' as const,
        detail: '',
      })),
      summary: '',
      pendingStepId: null,
    }
  );
}

/** Continues a paused automation after the user confirms or cancels it. */
export async function confirmAutomation(
  run: AutomationRun,
  automation: Automation,
  decision: 'confirm' | 'cancel',
): Promise<AutomationRun> {
  return resumeAutomation(run, automation, decision);
}

/** Human-readable transcript line for an automation result in chat. */
export function describeRun(run: AutomationRun): string {
  const header = `${run.name} — ${
    run.status === 'completed'
      ? 'complete'
      : run.status === 'waiting-confirmation'
        ? 'waiting for your confirmation'
        : run.status === 'cancelled'
          ? 'cancelled'
          : 'finished with issues'
  }`;
  const steps = run.steps
    .filter((entry) => entry.status !== 'pending')
    .map((entry) => `${entry.status === 'done' ? '✓' : entry.status === 'failed' ? '✕' : '•'} ${entry.label}`)
    .join('\n');
  return run.summary ? `${header}\n\n${run.summary}` : `${header}${steps ? `\n\n${steps}` : ''}`;
}

/** Where a brain result wants the UI to go, if anywhere. */
export function resultNavigation(result: BrainResult): Screen | undefined {
  return result.outcome?.navigate ?? result.run?.navigate;
}

/** Pending clarification carried by a result, if any. */
export function resultClarification(result: BrainResult): PendingClarification | undefined {
  return result.outcome?.clarify;
}
