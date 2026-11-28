/**
 * JARVIS AI ENGINE — Stage 2
 * ==========================
 * The single place that turns a user message into a reply. Two backends sit
 * behind one contract:
 *
 *   1. `provider` — a real AI model reached through our own backend
 *      (`POST /api/chat`). The API key lives only in the server environment;
 *      this file never sees, stores or transmits a credential.
 *   2. `demo` — a local, deterministic rule engine used when no provider is
 *      configured. Replies are always labelled as demo output so they are
 *      never mistaken for real AI reasoning.
 *
 * The UI depends only on `generateReply()` and `fetchAiStatus()`, so adding a
 * different provider (OpenAI-compatible, Anthropic, self-hosted) is a backend
 * change with no component edits.
 */
import type { AiMode, AiStatus, ChatMessage, Memory } from '../types';
import { formatMemoriesForPrompt } from './memory';

export const AI_ENGINE = {
  id: 'jarvis-engine',
  name: 'JARVIS AI Engine',
  stage: 3,
  description:
    'Provider-agnostic engine: backend AI when a key is configured, labelled demo otherwise. Shared by the typed chat and Voice Mode.',
} as const;

export interface AssistantContext {
  notes: number;
  tasks: number;
  openTasks: number;
  reminders: number;
  memories?: number;
}

export const EMPTY_CONTEXT: AssistantContext = {
  notes: 0,
  tasks: 0,
  openTasks: 0,
  reminders: 0,
  memories: 0,
};

export interface EngineRequest {
  /** The new user message. */
  input: string;
  /** Earlier messages in this conversation, oldest first. */
  history: ChatMessage[];
  /** Facts the user asked JARVIS to remember. */
  memories: Memory[];
  context: AssistantContext;
  /** Cached status; fetched when omitted. */
  status?: AiStatus;
}

export interface EngineReply {
  text: string;
  source: Exclude<AiMode, never> | 'demo';
  engine: string;
  model?: string;
}

export type AiErrorKind = 'offline' | 'auth' | 'rate' | 'timeout' | 'provider';

/** A failure the UI can turn into a friendly, actionable message. */
export class AiError extends Error {
  readonly kind: AiErrorKind;

  constructor(kind: AiErrorKind, message: string) {
    super(message);
    this.name = 'AiError';
    this.kind = kind;
  }
}

export const OFFLINE_STATUS: AiStatus = {
  connected: false,
  mode: 'demo',
  provider: 'none',
  model: '',
  message: 'Backend unreachable — the offline demo engine is handling this chat.',
};

const STATUS_TIMEOUT = 6000;
const REQUEST_TIMEOUT = 45000;

export const WELCOME_MESSAGE =
  'JARVIS online. Ask me anything, tap the microphone to speak, or tell me to remember a fact. When no AI provider is connected I answer with a clearly labelled offline demo engine.';

export const SUGGESTIONS = [
  'What do you remember about me?',
  'Show my tasks',
  'What can you do?',
  'System status',
] as const;

/** Asks the backend whether a provider is configured. Never returns secrets. */
export async function fetchAiStatus(): Promise<AiStatus> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), STATUS_TIMEOUT);
  try {
    const response = await fetch('/api/ai/status', {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!response.ok) return OFFLINE_STATUS;
    const data = (await response.json()) as Partial<AiStatus>;
    const connected = Boolean(data.connected);
    return {
      connected,
      mode: connected ? 'provider' : 'demo',
      provider: typeof data.provider === 'string' ? data.provider : 'none',
      model: typeof data.model === 'string' ? data.model : '',
      message:
        typeof data.message === 'string' && data.message
          ? data.message
          : connected
            ? 'Connected to the configured AI provider.'
            : 'No AI provider connected — demo mode active.',
    };
  } catch {
    return OFFLINE_STATUS;
  } finally {
    clearTimeout(timer);
  }
}

const dateFormatter = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});
const timeFormatter = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
});

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

/**
 * Personality contract sent with every provider request. Kept here so tone is
 * tuned in one place and never duplicated inside components.
 */
export function buildSystemPrompt(
  memories: Memory[],
  context: AssistantContext,
): string {
  const lines = [
    'You are JARVIS, a personal assistant running in a mobile app called JARVIS Phone Edition.',
    'Voice and manner: professional, calm, precise and quietly warm. Address the user as "sir" only occasionally, never in every reply.',
    'Be concise: answer in one to three short sentences unless the user asks for detail. Prefer plain sentences over headings, and avoid bullet lists for short answers.',
    'Explain reasoning clearly when it helps, and say plainly when you do not know something or cannot do it.',
    'Do not use robotic catchphrases, and never pretend to have performed an action you did not perform.',
    'You cannot send messages, make calls, control the phone, or set notifications. Say so if asked.',
    'The user can ask you to remember facts. Only facts listed under "Known facts" are remembered; never invent new ones.',
    `Local app data available right now: ${context.notes} notes, ${context.tasks} tasks (${context.openTasks} open), ${context.reminders} reminders.`,
  ];

  const memoryBlock = formatMemoriesForPrompt(memories);
  if (memoryBlock) {
    lines.push('Known facts about the user (they asked you to remember these):', memoryBlock);
  } else {
    lines.push('Known facts about the user: none saved yet.');
  }

  lines.push(
    'Never ask for or repeat passwords, API keys, PINs or payment details. If the user offers one, tell them JARVIS does not store credentials.',
  );

  return lines.join('\n');
}

interface DemoRule {
  test: RegExp;
  reply: (input: string, ctx: AssistantContext, memories: Memory[]) => string;
}

const DEMO_RULES: DemoRule[] = [
  {
    test: /\b(hi|hey|hello|good (morning|afternoon|evening)|greetings)\b/i,
    reply: () =>
      'Good day. Systems are nominal. What would you like to work on — a note, a task, a reminder, or a question?',
  },
  {
    test: /\b(who are you|what are you|your name|introduce yourself)\b/i,
    reply: () =>
      'I am JARVIS, your assistant in the Phone Edition. My interface, memory and chat history are fully operational; my reasoning currently runs on a local demo engine rather than a connected AI provider.',
  },
  {
    test: /\b(what can you do|capabilit|features|commands|help me)\b/i,
    reply: (_input, ctx) => {
      const rows = [
        'Here is what is operational:',
        '• Chat with timestamps, copy and history',
        '• Memory — say "remember that…" and I keep it on this device',
        '• Notes, tasks and reminders from the same screen',
        `• Current records: ${plural(ctx.notes, 'note')}, ${plural(ctx.tasks, 'task')}, ${plural(ctx.reminders, 'reminder')}`,
        '',
        'Try "what do you remember about me?", "show my notes", or "start a new chat".',
      ];
      return rows.join('\n');
    },
  },
  {
    test: /\b(time|clock|what hour)\b/i,
    reply: () => `It is ${timeFormatter.format(new Date())} on this device.`,
  },
  {
    test: /\b(date|today|what day)\b/i,
    reply: () => `Today is ${dateFormatter.format(new Date())}.`,
  },
  {
    test: /\bnotes?\b/i,
    reply: (_input, ctx) =>
      ctx.notes === 0
        ? 'You have no notes stored yet. Open the Notes tab and I will keep your first one on this device.'
        : `You have ${plural(ctx.notes, 'note')} stored locally. Open the Notes tab to read, add or delete them.`,
  },
  {
    test: /\b(tasks?|to-?dos?|checklist)\b/i,
    reply: (_input, ctx) =>
      ctx.tasks === 0
        ? 'Your task list is empty. Add one in the Tasks tab and I will track it.'
        : `You have ${plural(ctx.tasks, 'task')} saved, with ${ctx.openTasks} still open.`,
  },
  {
    test: /\b(remind|reminders?|alarm|schedule)\b/i,
    reply: (_input, ctx) =>
      ctx.reminders === 0
        ? 'No reminders are scheduled. You can store one from the home quick-access cards; with browser notifications enabled I alert you while JARVIS is open.'
        : `You have ${plural(ctx.reminders, 'reminder')} scheduled. Browser notifications fire only while JARVIS is open — the Reminders screen lists everything you saved.`,
  },
  {
    test: /\b(status|system|diagnostic|report|online|health)\b/i,
    reply: (_input, ctx, memories) =>
      [
        'JARVIS SYSTEM ONLINE',
        '• Core: nominal',
        '• AI engine: demo (no provider connected)',
        `• Memory: ${plural(memories.length, 'saved fact')}`,
        `• Records: ${ctx.notes} notes · ${ctx.tasks} tasks · ${ctx.reminders} reminders`,
        '• Chat history: stored on this device',
      ].join('\n'),
  },
  {
    test: /\b(thanks|thank you|cheers|appreciate)\b/i,
    reply: () => 'Always. Standing by for your next instruction.',
  },
  {
    test: /\b(bye|goodbye|see you|good night)\b/i,
    reply: () => 'Going idle. Open the assistant whenever you need me.',
  },
];

const DEMO_FALLBACKS = [
  (input: string) =>
    `Understood: "${input}". This is the offline demo engine, so I can only confirm what I heard — connect an AI provider for real reasoning. In the meantime I can report status or open your notes, tasks and reminders.`,
  (input: string) =>
    `Noted: "${input}". Demo engine here, without a reasoning core. Say "remember that…" and I will keep the fact on this device.`,
  (input: string) =>
    `"${input}" — recorded in the conversation. Try "system status" or "show my tasks" to see the working features.`,
];

function hash(input: string): number {
  let value = 0;
  for (let index = 0; index < input.length; index += 1) {
    value = (value * 31 + input.charCodeAt(index)) % 1000003;
  }
  return value;
}

/** Local, deterministic reply. Never presented to the user as real AI output. */
async function demoReply(request: EngineRequest): Promise<EngineReply> {
  const trimmed = request.input.trim();
  await new Promise<void>((resolve) => {
    const jitter = 380 + (hash(trimmed) % 420);
    setTimeout(resolve, jitter);
  });

  const rule = DEMO_RULES.find((candidate) => candidate.test.test(trimmed));
  const text = rule
    ? rule.reply(trimmed, request.context, request.memories)
    : DEMO_FALLBACKS[hash(trimmed) % DEMO_FALLBACKS.length](trimmed);

  return { text, source: 'demo', engine: AI_ENGINE.id };
}

function mapFailure(status: number): AiError {
  if (status === 401 || status === 403) {
    return new AiError(
      'auth',
      'The AI provider rejected the server credentials. Check the API key saved for this app, then try again.',
    );
  }
  if (status === 429) {
    return new AiError(
      'rate',
      'The AI provider is rate limiting requests. Give it a moment, then send that again.',
    );
  }
  if (status === 503) {
    return new AiError(
      'provider',
      'The AI service is unavailable right now. Your conversation is safe — try again shortly.',
    );
  }
  return new AiError(
    'provider',
    'The AI provider could not complete that request. Please try again.',
  );
}

async function providerReply(request: EngineRequest): Promise<EngineReply> {
  const history = request.history
    .filter((message) => !message.failed && message.text.trim().length > 0)
    .slice(-12)
    .map((message) => ({ role: message.role, content: message.text }));

  let response: Response;
  try {
    response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        system: buildSystemPrompt(request.memories, request.context),
        messages: [...history, { role: 'user', content: request.input }],
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT),
    });
  } catch (error) {
    const timedOut =
      error instanceof DOMException &&
      (error.name === 'TimeoutError' || error.name === 'AbortError');
    throw new AiError(
      timedOut ? 'timeout' : 'offline',
      timedOut
        ? 'The AI service took too long to answer. Please try that again.'
        : 'I could not reach the AI service. Check your connection and try again.',
    );
  }

  if (!response.ok) throw mapFailure(response.status);

  let data: { text?: unknown; model?: unknown; provider?: unknown };
  try {
    data = (await response.json()) as typeof data;
  } catch {
    throw new AiError('provider', 'The AI service sent an unreadable response.');
  }

  const text = typeof data.text === 'string' ? data.text.trim() : '';
  if (!text) {
    throw new AiError('provider', 'The AI service returned an empty answer.');
  }

  return {
    text,
    source: 'provider',
    engine: typeof data.provider === 'string' ? data.provider : 'provider',
    model: typeof data.model === 'string' ? data.model : undefined,
  };
}

/**
 * Single entry point for every reply.
 * Throws `AiError` when a configured provider fails, so the UI can show a
 * friendly message instead of silently substituting demo text.
 */
export async function generateReply(request: EngineRequest): Promise<EngineReply> {
  const status = request.status ?? (await fetchAiStatus());
  if (status.connected) return providerReply(request);
  return demoReply(request);
}

export function describeStatus(status: AiStatus | null): string {
  if (!status) return 'Checking AI connection…';
  if (status.connected) {
    return `AI CONNECTED · ${status.provider}${status.model ? ` · ${status.model}` : ''}`;
  }
  return 'AI NOT CONNECTED · DEMO MODE';
}

/** Fresh welcome bubble for a new conversation. */
export function createWelcomeMessage(id: string): ChatMessage {
  return {
    id,
    role: 'assistant',
    text: WELCOME_MESSAGE,
    at: Date.now(),
    source: 'demo',
  };
}
