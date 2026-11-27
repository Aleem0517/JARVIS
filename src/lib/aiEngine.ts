/**
 * JARVIS AI ENGINE — Stage 1 (demo)
 * =================================
 * This module is the ONLY place that produces assistant replies. It is fully
 * isolated from the UI so Stage 2 can replace `generateReply()` with a real
 * engine (local model, backend route, or on-device inference) without touching
 * a single component.
 *
 * Stage 1 contract:
 *   generateReply(input, context) => Promise<{ text, engine, at }>
 *
 * No network requests, no API keys, no paid services.
 */
import type { ChatMessage } from '../types';

export const AI_ENGINE = {
  id: 'jarvis-demo',
  name: 'Demo Response Engine',
  mode: 'demo' as const,
  stage: 1,
  description: 'Local rule-based responses. No network calls, no API keys.',
} as const;

/** Device data the engine may use to make demo replies feel aware. */
export interface AssistantContext {
  notes: number;
  tasks: number;
  openTasks: number;
  reminders: number;
}

export interface AssistantReply {
  text: string;
  engine: string;
  at: number;
}

export const EMPTY_CONTEXT: AssistantContext = {
  notes: 0,
  tasks: 0,
  openTasks: 0,
  reminders: 0,
};

export const WELCOME_MESSAGE =
  'JARVIS online. I am running the Stage 1 demo engine, so my answers are local and offline. Ask about your notes, tasks or reminders — or tap a suggestion below.';

export const SUGGESTIONS = [
  'What can you do?',
  'System status',
  'How many notes do I have?',
  'What time is it?',
] as const;

interface Rule {
  id: string;
  test: RegExp;
  reply: (input: string, ctx: AssistantContext) => string;
}

const timeFormatter = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
});
const dateFormatter = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

const RULES: Rule[] = [
  {
    id: 'greeting',
    test: /\b(hi|hey|hello|yo|good (morning|afternoon|evening)|greetings)\b/i,
    reply: () =>
      'Good day. All systems are nominal. What would you like to work on — a note, a task, or a reminder?',
  },
  {
    id: 'identity',
    test: /\b(who are you|what are you|your name|introduce yourself)\b/i,
    reply: () =>
      'I am JARVIS, your personal assistant in the Phone Edition. Stage 1 gives me a working interface, local memory and this demo response engine. My real reasoning core arrives in Stage 2.',
  },
  {
    id: 'capabilities',
    test: /\b(what can you do|help me|capabilit|features|commands|how do i)\b/i,
    reply: (_input, ctx) =>
      [
        'Right now I can do four things well:',
        '• Capture notes and keep them on this device',
        '• Track tasks and mark them complete',
        '• Store reminders with a date and time',
        `• Report my own status (${plural(ctx.notes, 'note')}, ${plural(ctx.tasks, 'task')}, ${plural(ctx.reminders, 'reminder')} stored)`,
        '',
        'Voice, notifications and real AI reasoning are planned for later stages.',
      ].join('\n'),
  },
  {
    id: 'time',
    test: /\b(time|clock|what hour)\b/i,
    reply: () => `It is ${timeFormatter.format(new Date())} on this device.`,
  },
  {
    id: 'date',
    test: /\b(date|today|what day|calendar)\b/i,
    reply: () => `Today is ${dateFormatter.format(new Date())}.`,
  },
  {
    id: 'notes',
    test: /\bnotes?\b/i,
    reply: (_input, ctx) =>
      ctx.notes === 0
        ? 'You have no notes stored yet. Open Notes from the home screen and I will keep your first one on this device.'
        : `You have ${plural(ctx.notes, 'note')} stored locally. Open the Notes tab to read, add or delete them.`,
  },
  {
    id: 'tasks',
    test: /\b(tasks?|to-?dos?|checklist)\b/i,
    reply: (_input, ctx) =>
      ctx.tasks === 0
        ? 'Your task list is empty. Add one in the Tasks tab and I will track it.'
        : `You have ${plural(ctx.tasks, 'task')} saved, with ${ctx.openTasks} still open. The Tasks tab lets you tick them off.`,
  },
  {
    id: 'reminders',
    test: /\b(remind|reminders?|alarm|schedule)\b/i,
    reply: (_input, ctx) =>
      ctx.reminders === 0
        ? 'No reminders are scheduled. You can store one from the home quick-access cards. Push notifications are planned for Stage 5.'
        : `You have ${plural(ctx.reminders, 'reminder')} scheduled. Notifications are not active in Stage 1 — the Reminders screen shows everything you saved.`,
  },
  {
    id: 'status',
    test: /\b(status|system|diagnostic|report|online|health)\b/i,
    reply: (_input, ctx) =>
      [
        'JARVIS SYSTEM ONLINE',
        '• Core: nominal',
        '• Memory: local device storage',
        `• Records: ${ctx.notes} notes · ${ctx.tasks} tasks · ${ctx.reminders} reminders`,
        '• AI engine: demo mode (Stage 1)',
        '• Network calls: none',
      ].join('\n'),
  },
  {
    id: 'stage',
    test: /\b(stage ?2|real ai|voice|speech|notification|api key|connect|android app)\b/i,
    reply: () =>
      'Stage 2 will connect a real AI engine behind the same interface. Voice input, text-to-speech, notifications and Android packaging come later, and no API key is needed to use what you see now.',
  },
  {
    id: 'thanks',
    test: /\b(thanks|thank you|cheers|appreciate)\b/i,
    reply: () => 'Always. Standing by for your next instruction.',
  },
  {
    id: 'bye',
    test: /\b(bye|goodbye|see you|good night)\b/i,
    reply: () => 'Going idle. Tap START CHAT whenever you need me.',
  },
];

const FALLBACK_REPLIES = [
  (input: string) =>
    `Understood: "${input}". This is the Stage 1 demo engine, so I can only confirm what I heard — real reasoning arrives in Stage 2. Meanwhile I can report system status or count your notes, tasks and reminders.`,
  (input: string) =>
    `Logged "${input}". My demo engine has no reasoning core yet, but your notes, tasks and reminders are fully functional on this device.`,
  (input: string) =>
    `"${input}" — noted. Try asking "system status", or open Notes, Tasks and Reminders to see the working Stage 1 features.`,
];

function hash(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i += 1) {
    h = (h * 31 + input.charCodeAt(i)) % 1000003;
  }
  return h;
}

/** Local, deterministic reply generation. Replace in Stage 2. */
export async function generateReply(
  input: string,
  context: AssistantContext = EMPTY_CONTEXT,
): Promise<AssistantReply> {
  const trimmed = input.trim();
  const startedAt = Date.now();

  // Small deliberate latency so the typing indicator behaves like a real engine.
  await new Promise<void>((resolve) => {
    const jitter = 320 + (hash(trimmed) % 380);
    setTimeout(resolve, jitter);
  });

  const rule = RULES.find((candidate) => candidate.test.test(trimmed));
  const text = rule
    ? rule.reply(trimmed, context)
    : FALLBACK_REPLIES[hash(trimmed) % FALLBACK_REPLIES.length](trimmed);

  return {
    text,
    engine: AI_ENGINE.id,
    at: startedAt,
  };
}

/** Convenience helper for screens that need a fresh welcome bubble. */
export function createWelcomeMessage(id: string): ChatMessage {
  return {
    id,
    role: 'assistant',
    text: WELCOME_MESSAGE,
    at: Date.now(),
  };
}
