/**
 * JARVIS COMMAND RUNNER (Stage 4)
 * ==============================
 * Executes a parsed command against the real Notes / Tasks / Reminders / Memory
 * stores and reports what actually happened.
 *
 * Honesty rules enforced here:
 *  - A reply is only written after the store accepted the change.
 *  - A missing detail produces a clarification question, never a guess.
 *  - Destructive actions return a confirmation request; nothing is deleted until
 *    the user confirms in the UI (voice requests cannot confirm, so they hand
 *    over to the Assistant screen instead).
 *  - Reminders and task deadlines are stored, listed and handed to the Stage 5
 *    notification engine; nothing here claims a notification was delivered.
 */
import type { Note, Priority, Reminder, Screen, Task } from '../types';
import { DEFAULT_NOTE_CATEGORY, PRIORITY_LABEL } from '../types';
import type { ParsedCommand } from './commands';
import { formatRecall } from './commands';
import { addMemory, loadMemories } from './memory';
import {
  deriveNoteTitle,
  isDueToday,
  isOverdue,
  loadNotes,
  loadReminders,
  loadTasks,
  saveNotes,
  saveReminders,
  saveTasks,
} from './records';
import { parseWhen } from './nlDate';
import { answerFromNotes, rewriteNote, summariseNote } from './noteAi';
import { uid } from './storage';
import {
  findContactByName,
  formatPhone,
  isValidPhone,
  loadContacts,
  removeContact,
  saveContacts,
  searchContacts,
  sortContacts,
  splitContactPhrase,
  upsertContact,
} from './contacts';
import { dialerSupport, loadHandoffs, openDialer } from './dialer';

/* --------------------------------------------------------------- outcomes */

export type ConfirmAction =
  | { kind: 'delete-note'; id: string; label: string }
  | { kind: 'delete-task'; id: string; label: string }
  | { kind: 'delete-reminder'; id: string; label: string }
  | { kind: 'clear-completed'; count: number }
  | { kind: 'apply-rewrite'; id: string; label: string; text: string }
  /* Stage 5 */
  | { kind: 'delete-contact'; id: string; label: string }
  | { kind: 'confirm-call'; name: string; phone: string };

export interface CommandConfirm {
  title: string;
  message: string;
  confirmLabel: string;
  /** Defaults to destructive styling; calls set this false. */
  danger?: boolean;
  action: ConfirmAction;
}

export type ClarificationIntent =
  | 'add-task'
  | 'add-reminder'
  | 'add-note'
  | 'complete-task'
  | 'reopen-task'
  | 'delete-task'
  | 'complete-reminder'
  | 'delete-reminder'
  | 'delete-note'
  | 'summarise-note'
  | 'rewrite-note'
  | 'call-contact'
  | 'save-contact';

export interface PendingClarification {
  intent: ClarificationIntent;
  question: string;
  data?: {
    title?: string;
    due?: string;
    priority?: Priority;
    datetime?: string;
    name?: string;
    phone?: string;
  };
}

export interface CommandOutcome {
  reply: string;
  /** True when a store was actually written. */
  changed?: boolean;
  navigate?: Screen;
  action?: 'new-chat' | 'clear-chat' | 'forget-all';
  confirm?: CommandConfirm;
  clarify?: PendingClarification;
}

export interface RunOptions {
  /** Voice requests cannot press a confirm button, so they hand over instead. */
  source?: 'chat' | 'voice';
}

/* ---------------------------------------------------------------- helpers */

function formatDue(dueDate: string): string {
  if (!dueDate) return '';
  const parsed = new Date(`${dueDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return dueDate;
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(parsed);
}

function formatMoment(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed);
}

function shortList(items: string[], max = 3): string {
  const shown = items.slice(0, max);
  const rest = items.length - shown.length;
  return rest > 0 ? `${shown.join(', ')} and ${rest} more` : shown.join(', ');
}

function cleanTarget(target: string): string {
  return target
    .toLowerCase()
    .replace(/\b(my|the|a|an|tasks?|to-?dos?|reminders?|notes?)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

interface Resolved<T> {
  match?: T;
  options?: T[];
  /** True when nothing in the store matched the words at all. */
  empty?: boolean;
}

/**
 * Picks the record a command refers to. Supports ordinals ("first", "last") and
 * falls back to word-overlap scoring; ties and misses ask for clarification
 * rather than acting on the wrong item.
 */
function resolveTarget<T extends { id: string }>(
  items: T[],
  target: string,
  label: (item: T) => string,
): Resolved<T> {
  if (items.length === 0) return { empty: true };

  const needle = cleanTarget(target);
  if (!needle) return { options: items };

  if (/^(first|1st|1)$/.test(needle)) return { match: items[0] };
  if (/^(second|2nd|2)$/.test(needle)) return items[1] ? { match: items[1] } : { options: items };
  if (/^(third|3rd|3)$/.test(needle)) return items[2] ? { match: items[2] } : { options: items };
  if (/^(last|latest|newest|most recent)$/.test(needle)) return { match: items[items.length - 1] };
  if (/^(oldest|first added)$/.test(needle)) return { match: items[0] };

  const terms = needle.split(' ').filter((word) => word.length > 2);
  if (terms.length === 0) return { options: items };

  const scored = items
    .map((item) => {
      const haystack = label(item).toLowerCase();
      let score = 0;
      if (haystack === needle) score += 20;
      if (haystack.includes(needle)) score += 8;
      for (const term of terms) {
        if (haystack.includes(term)) score += term.length;
      }
      return { item, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) return { options: items };
  if (scored.length > 1 && scored[0].score === scored[1].score) {
    return { options: scored.map((entry) => entry.item) };
  }
  return { match: scored[0].item };
}

function ambiguity<T>(items: T[], label: (item: T) => string): string {
  const names = items.slice(0, 4).map((item) => `“${label(item)}”`);
  return `I found more than one match: ${names.join(', ')}. Which one do you mean?`;
}

/* --------------------------------------------------------------- executor */

export function runCommand(command: ParsedCommand, options: RunOptions = {}): CommandOutcome {
  const voice = options.source === 'voice';

  switch (command.kind) {
    /* ------------------------------------------------------- navigation */

    case 'show-notes': {
      const notes = loadNotes();
      if (notes.length === 0) {
        return {
          reply: 'Your notes are empty. Say "create a note about…" and I will save it.',
          navigate: 'notes',
        };
      }
      const matches = command.query
        ? notes.filter((note) =>
            `${note.title} ${note.category} ${note.text}`
              .toLowerCase()
              .includes(command.query!.toLowerCase()),
          )
        : notes;
      if (command.query && matches.length === 0) {
        return {
          reply: `No notes mention “${command.query}”. You have ${notes.length} ${notes.length === 1 ? 'note' : 'notes'} saved.`,
          navigate: 'notes',
        };
      }
      return {
        reply: `Opening your notes — ${matches.length} ${matches.length === 1 ? 'note' : 'notes'}: ${shortList(matches.map((note) => note.title))}.`,
        navigate: 'notes',
      };
    }

    case 'show-tasks': {
      const tasks = loadTasks();
      if (tasks.length === 0) {
        return {
          reply: 'You have no tasks yet. Say "add a task to…" and I will create one.',
          navigate: 'tasks',
        };
      }
      const open = tasks.filter((task) => !task.done);
      let selected = open;
      let description = 'pending';

      if (command.filter === 'done') {
        selected = tasks.filter((task) => task.done);
        description = 'completed';
      } else if (command.filter === 'today') {
        selected = open.filter((task) => isDueToday(task));
        description = 'due today';
      } else if (command.filter === 'overdue') {
        selected = open.filter((task) => isOverdue(task));
        description = 'overdue';
      } else if (command.filter === 'high') {
        selected = open.filter((task) => task.priority === 'high');
        description = 'high priority';
      }

      if (selected.length === 0) {
        return {
          reply: `You have no ${description} tasks right now. ${open.length} pending in total.`,
          navigate: 'tasks',
        };
      }

      return {
        reply: `You have ${selected.length} ${description} ${selected.length === 1 ? 'task' : 'tasks'}: ${shortList(selected.map((task) => task.title))}.`,
        navigate: 'tasks',
      };
    }

    case 'show-reminders': {
      const reminders = loadReminders().filter((reminder) => !reminder.completed);
      if (reminders.length === 0) {
        return {
          reply: 'You have no open reminders. Say "remind me to… at…" and I will set one.',
          navigate: 'reminders',
        };
      }
      const sorted = [...reminders].sort(
        (a, b) => new Date(a.datetime).getTime() - new Date(b.datetime).getTime(),
      );
      const next = sorted[0];
      return {
        reply: `${reminders.length} open ${reminders.length === 1 ? 'reminder' : 'reminders'}. Next: “${next.title}” — ${formatMoment(next.datetime)}.`,
        navigate: 'reminders',
      };
    }

    case 'show-memory':
      return { reply: formatRecall(loadMemories()), navigate: 'memory' };

    case 'show-home':
      return { reply: 'Opening your command centre.', navigate: 'home' };

    case 'open-assistant':
      return { reply: 'Here with you. What do you need?', navigate: 'assistant' };

    case 'open-voice':
      return { reply: 'Opening Voice Mode.', navigate: 'voice' };

    /* ------------------------------------------------------------ notes */

    case 'add-note': {
      const text = command.text.trim();
      if (!text) {
        return {
          clarify: { intent: 'add-note', question: 'What should the note say?' },
          reply: 'What should the note say?',
        };
      }
      const now = Date.now();
      const note: Note = {
        id: uid(),
        title: deriveNoteTitle(text),
        text,
        category: command.category ?? DEFAULT_NOTE_CATEGORY,
        pinned: false,
        createdAt: now,
        updatedAt: now,
      };
      saveNotes([note, ...loadNotes()]);
      return {
        reply: `Saved a note titled “${note.title}” in ${note.category}. You can edit, pin or categorise it on the Notes screen.`,
        changed: true,
        navigate: 'notes',
      };
    }

    case 'summarise-note': {
      const notes = loadNotes();
      if (notes.length === 0) {
        return {
          reply: 'You have no notes to summarise yet.',
          navigate: 'notes',
        };
      }
      if (!command.target) {
        const note = notes[0];
        const result = summariseNote(note);
        return {
          reply: [
            `On-device summary of “${note.title}” (${result.words} words):`,
            result.summary,
            'This is a local extractive summary, not an AI-written one.',
          ].join('\n'),
          navigate: 'notes',
        };
      }
      const resolved = resolveTarget(notes, command.target, (note) => `${note.title} ${note.category}`);
      if (resolved.options) {
        return {
          reply: ambiguity(resolved.options, (note) => note.title),
          clarify: { intent: 'summarise-note', question: 'Which note should I summarise?' },
        };
      }
      if (!resolved.match) {
        return { reply: `I could not find a note matching “${command.target}”.`, navigate: 'notes' };
      }
      const result = summariseNote(resolved.match);
      return {
        reply: [
          `On-device summary of “${resolved.match.title}” (${result.words} words):`,
          result.summary,
          'This is a local extractive summary, not an AI-written one.',
        ].join('\n'),
        navigate: 'notes',
      };
    }

    case 'rewrite-note': {
      const notes = loadNotes();
      if (notes.length === 0) return { reply: 'You have no notes to rewrite yet.', navigate: 'notes' };

      const resolved = command.target
        ? resolveTarget(notes, command.target, (note) => `${note.title} ${note.category}`)
        : { match: notes[0] };

      if ('options' in resolved && resolved.options) {
        return {
          reply: ambiguity(resolved.options, (note) => note.title),
          clarify: { intent: 'rewrite-note', question: 'Which note should I tidy up?' },
        };
      }
      if (!('match' in resolved) || !resolved.match) {
        return { reply: `I could not find a note matching “${command.target}”.`, navigate: 'notes' };
      }

      const note = resolved.match;
      const rewritten = rewriteNote(note);
      if (!rewritten) {
        return { reply: `“${note.title}” has no text to rewrite.`, navigate: 'notes' };
      }

      return {
        reply: `Here is a tidier version of “${note.title}”:\n\n${rewritten}\n\nOn-device tidy-up — it restructures your own words and adds nothing new. Confirm below to replace the note.`,
        confirm: {
          title: 'Replace note text?',
          message: `This replaces the body of “${note.title}” with the tidied version.`,
          confirmLabel: 'Replace note',
          action: { kind: 'apply-rewrite', id: note.id, label: note.title, text: rewritten },
        },
        navigate: 'notes',
      };
    }

    case 'ask-notes': {
      const answer = answerFromNotes(loadNotes(), command.query);
      return { reply: answer.reply, navigate: 'notes' };
    }

    case 'delete-note': {
      const notes = loadNotes();
      const resolved = resolveTarget(notes, command.target, (note) => `${note.title} ${note.category}`);
      if (resolved.empty) return { reply: 'You have no notes to delete.', navigate: 'notes' };
      if (resolved.options) {
        return {
          reply: ambiguity(resolved.options, (note) => note.title),
          clarify: { intent: 'delete-note', question: 'Which note should I delete?' },
        };
      }
      const note = resolved.match!;
      if (voice) {
        return {
          reply: `Deleting a note needs confirmation, so I have not removed “${note.title}”. Open the Assistant screen to confirm.`,
          navigate: 'assistant',
        };
      }
      return {
        reply: `Ready to delete “${note.title}”. Confirm below and it is gone.`,
        confirm: {
          title: 'Delete note?',
          message: `“${note.title}” will be permanently removed from this device.`,
          confirmLabel: 'Delete note',
          action: { kind: 'delete-note', id: note.id, label: note.title },
        },
        navigate: 'notes',
      };
    }

    /* ------------------------------------------------------------ tasks */

    case 'add-task': {
      const title = command.title.trim();
      if (!title) {
        return {
          clarify: {
            intent: 'add-task',
            question: command.due
              ? `What should the task be called? It is due ${formatDue(command.due)}.`
              : 'What should the task be called?',
            data: { due: command.due, priority: command.priority },
          },
          reply: command.due
            ? `What should the task be called? It is due ${formatDue(command.due)}.`
            : 'What should the task be called?',
        };
      }
      const task: Task = {
        id: uid(),
        title,
        description: '',
        dueDate: command.due ?? '',
        priority: command.priority ?? 'medium',
        done: false,
        createdAt: Date.now(),
        completedAt: null,
      };
      saveTasks([task, ...loadTasks()]);
      const details = [
        task.dueDate ? `due ${formatDue(task.dueDate)}` : 'no due date',
        `${PRIORITY_LABEL[task.priority].toLowerCase()} priority`,
      ].join(', ');
      return {
        reply: `Added “${task.title}” to your tasks (${details}).`,
        changed: true,
        navigate: 'tasks',
      };
    }

    case 'complete-task': {
      const tasks = loadTasks();
      const open = tasks.filter((task) => !task.done);
      const resolved = resolveTarget(open.length > 0 ? open : tasks, command.target, (task) => task.title);
      if (resolved.empty) return { reply: 'You have no tasks yet.', navigate: 'tasks' };
      if (resolved.options) {
        return {
          reply: ambiguity(resolved.options, (task) => task.title),
          clarify: { intent: 'complete-task', question: 'Which task should I complete?' },
        };
      }
      const task = resolved.match!;
      if (task.done) return { reply: `“${task.title}” is already completed.`, navigate: 'tasks' };
      const next = tasks.map((item) =>
        item.id === task.id ? { ...item, done: true, completedAt: Date.now() } : item,
      );
      saveTasks(next);
      return {
        reply: `Marked “${task.title}” as completed. ${next.filter((item) => !item.done).length} tasks still pending.`,
        changed: true,
        navigate: 'tasks',
      };
    }

    case 'reopen-task': {
      const tasks = loadTasks();
      const done = tasks.filter((task) => task.done);
      const resolved = resolveTarget(done.length > 0 ? done : tasks, command.target, (task) => task.title);
      if (resolved.empty) return { reply: 'You have no tasks yet.', navigate: 'tasks' };
      if (resolved.options) {
        return {
          reply: ambiguity(resolved.options, (task) => task.title),
          clarify: { intent: 'reopen-task', question: 'Which task should I reopen?' },
        };
      }
      const task = resolved.match!;
      if (!task.done) return { reply: `“${task.title}” is already open.`, navigate: 'tasks' };
      saveTasks(tasks.map((item) => (item.id === task.id ? { ...item, done: false, completedAt: null } : item)));
      return { reply: `Reopened “${task.title}”.`, changed: true, navigate: 'tasks' };
    }

    case 'delete-task': {
      const tasks = loadTasks();
      const resolved = resolveTarget(tasks, command.target, (task) => task.title);
      if (resolved.empty) return { reply: 'You have no tasks to delete.', navigate: 'tasks' };
      if (resolved.options) {
        return {
          reply: ambiguity(resolved.options, (task) => task.title),
          clarify: { intent: 'delete-task', question: 'Which task should I delete?' },
        };
      }
      const task = resolved.match!;
      if (voice) {
        return {
          reply: `Deleting a task needs confirmation, so “${task.title}” is still there. Open the Assistant screen to confirm.`,
          navigate: 'assistant',
        };
      }
      return {
        reply: `Ready to delete “${task.title}”. Confirm below and I will remove it.`,
        confirm: {
          title: 'Delete task?',
          message: `“${task.title}” will be permanently removed.`,
          confirmLabel: 'Delete task',
          action: { kind: 'delete-task', id: task.id, label: task.title },
        },
        navigate: 'tasks',
      };
    }

    case 'clear-completed-tasks': {
      const done = loadTasks().filter((task) => task.done);
      if (done.length === 0) return { reply: 'There are no completed tasks to clear.', navigate: 'tasks' };
      if (voice) {
        return {
          reply: `Clearing ${done.length} completed tasks needs confirmation, so nothing was removed. Open the Assistant screen to confirm.`,
          navigate: 'assistant',
        };
      }
      return {
        reply: `${done.length} completed ${done.length === 1 ? 'task' : 'tasks'} will be removed. Confirm below.`,
        confirm: {
          title: 'Clear completed tasks?',
          message: `${done.length} completed ${done.length === 1 ? 'task' : 'tasks'} will be permanently removed.`,
          confirmLabel: 'Clear completed',
          action: { kind: 'clear-completed', count: done.length },
        },
        navigate: 'tasks',
      };
    }

    /* -------------------------------------------------------- reminders */

    case 'add-reminder': {
      const title = command.title.trim();
      if (!command.datetime) {
        const question = title
          ? `When should I remind you about “${title}”? Try "tomorrow at 9am".`
          : 'What should I remind you about, and when?';
        return {
          clarify: { intent: 'add-reminder', question, data: { title } },
          reply: question,
        };
      }
      if (!title) {
        const question = `What should I remind you about at ${formatMoment(command.datetime)}?`;
        return {
          clarify: { intent: 'add-reminder', question, data: { datetime: command.datetime } },
          reply: question,
        };
      }
      const reminder: Reminder = {
        id: uid(),
        title,
        description: '',
        datetime: command.datetime,
        completed: false,
        completedAt: null,
        createdAt: Date.now(),
      };
      saveReminders([reminder, ...loadReminders()]);
      return {
        reply: `Reminder saved: “${reminder.title}” — ${formatMoment(reminder.datetime)}. It is in your reminders list now; a browser notification is sent while JARVIS is open, if notifications are enabled in Settings.`,
        changed: true,
        navigate: 'reminders',
      };
    }

    case 'complete-reminder': {
      const reminders = loadReminders();
      const open = reminders.filter((reminder) => !reminder.completed);
      const resolved = resolveTarget(
        open.length > 0 ? open : reminders,
        command.target,
        (reminder) => reminder.title,
      );
      if (resolved.empty) return { reply: 'You have no reminders yet.', navigate: 'reminders' };
      if (resolved.options) {
        return {
          reply: ambiguity(resolved.options, (reminder) => reminder.title),
          clarify: { intent: 'complete-reminder', question: 'Which reminder should I complete?' },
        };
      }
      const reminder = resolved.match!;
      if (reminder.completed) {
        return { reply: `“${reminder.title}” is already completed.`, navigate: 'reminders' };
      }
      saveReminders(
        reminders.map((item) =>
          item.id === reminder.id ? { ...item, completed: true, completedAt: Date.now() } : item,
        ),
      );
      return {
        reply: `Marked the reminder “${reminder.title}” as completed.`,
        changed: true,
        navigate: 'reminders',
      };
    }

    case 'delete-reminder': {
      const reminders = loadReminders();
      const resolved = resolveTarget(reminders, command.target, (reminder) => reminder.title);
      if (resolved.empty) return { reply: 'You have no reminders to delete.', navigate: 'reminders' };
      if (resolved.options) {
        return {
          reply: ambiguity(resolved.options, (reminder) => reminder.title),
          clarify: { intent: 'delete-reminder', question: 'Which reminder should I delete?' },
        };
      }
      const reminder = resolved.match!;
      if (voice) {
        return {
          reply: `Deleting a reminder needs confirmation, so “${reminder.title}” is still saved. Open the Assistant screen to confirm.`,
          navigate: 'assistant',
        };
      }
      return {
        reply: `Ready to delete the reminder “${reminder.title}”. Confirm below.`,
        confirm: {
          title: 'Delete reminder?',
          message: `“${reminder.title}” will be permanently removed.`,
          confirmLabel: 'Delete reminder',
          action: { kind: 'delete-reminder', id: reminder.id, label: reminder.title },
        },
        navigate: 'reminders',
      };
    }

    /* -------------------------------------------------- calls & contacts */

    case 'show-contacts': {
      const contacts = loadContacts();
      if (contacts.length === 0) {
        return {
          reply:
            'No contacts are saved yet. Open Contacts to add a name and number, or give me a number and I can prepare the call.',
          navigate: 'contacts',
        };
      }

      const matches = command.query ? searchContacts(contacts, command.query) : sortContacts(contacts);
      if (matches.length === 0) {
        return {
          reply: `No saved contact matches “${command.query}”. You can add them on the Contacts screen.`,
          navigate: 'contacts',
        };
      }

      const lines = matches
        .slice(0, 5)
        .map((contact) => `• ${contact.name} — ${formatPhone(contact.phone)}`);
      const rest = matches.length > 5 ? `\n…and ${matches.length - 5} more.` : '';
      return {
        reply: `${command.query ? 'Matching contacts' : 'Saved contacts'}:\n${lines.join('\n')}${rest}\nSay “call ${matches[0].name}” to prepare a call.`,
        navigate: 'contacts',
      };
    }

    case 'show-calls': {
      const handoffs = loadHandoffs();
      if (handoffs.length === 0) {
        return {
          reply:
            'No dialer handoffs yet. I cannot see your phone’s own call history — only numbers I have passed to the dialer.',
          navigate: 'calls',
        };
      }
      const lines = handoffs
        .slice(0, 5)
        .map(
          (entry) =>
            `• ${entry.name ? `${entry.name} — ` : ''}${formatPhone(entry.phone)} (${new Date(entry.at).toLocaleString()})`,
        );
      return {
        reply: `Recent dialer handoffs:\n${lines.join('\n')}`,
        navigate: 'calls',
      };
    }

    case 'open-dialer': {
      const support = dialerSupport();
      if (!support.supported) {
        return { reply: support.reason, navigate: 'calls' };
      }
      return {
        reply:
          'Calls is open. Tap “Open dialer” to hand off to your phone — I cannot place a call from the browser, and I never dial without your tap.',
        navigate: 'calls',
      };
    }

    case 'call-contact': {
      const target = command.target.trim();
      if (!target) {
        return {
          reply:
            'Who should I prepare a call for? Give me a saved contact name or a phone number.',
          clarify: {
            intent: 'call-contact',
            question: 'Who should I prepare a call for? Give me a saved contact name or a phone number.',
          },
          navigate: 'calls',
        };
      }

      const match = findContactByName(loadContacts(), target);
      if (!match) {
        return {
          reply: `I have no saved contact called “${target}”. What number should I use?`,
          clarify: {
            intent: 'call-contact',
            question: `I have no saved contact called “${target}”. What number should I use? You can also save them on the Contacts screen.`,
            data: { name: target },
          },
          navigate: 'calls',
        };
      }

      return {
        reply: `Ready to prepare a call to ${match.name} at ${formatPhone(match.phone)}. Confirm below and your phone’s dialer will open.`,
        confirm: {
          title: 'Prepare call?',
          message: `${match.name} — ${formatPhone(match.phone)}. Your phone’s dialer will open; the call itself stays in your hands.`,
          confirmLabel: 'Open dialer',
          danger: false,
          action: { kind: 'confirm-call', name: match.name, phone: match.phone },
        },
        navigate: 'calls',
      };
    }

    case 'dial-number': {
      if (!isValidPhone(command.number)) {
        return {
          reply: `“${command.number}” does not look like a dialable number. Include at least 5 digits, for example 07123 456789.`,
          navigate: 'calls',
        };
      }

      const pretty = formatPhone(command.number);
      return {
        reply: `Ready to dial ${pretty}. Confirm below and your phone’s dialer will open.`,
        confirm: {
          title: 'Prepare call?',
          message: `${command.name ? `${command.name} — ` : ''}${pretty}. Your phone’s dialer will open; you start the call there.`,
          confirmLabel: 'Open dialer',
          danger: false,
          action: { kind: 'confirm-call', name: command.name ?? '', phone: command.number },
        },
        navigate: 'calls',
      };
    }

    case 'save-contact': {
      const name = command.name?.trim() ?? '';
      const phone = command.phone?.trim() ?? '';

      if (!name || !phone) {
        return {
          reply:
            'I need a name and a number to save a contact. For example: “save contact Alex 07123 456789”.',
          clarify: {
            intent: 'save-contact',
            question:
              'I need a name and a number to save a contact. For example: “save contact Alex 07123 456789”.',
            data: { name: name || undefined, phone: phone || undefined },
          },
          navigate: 'contacts',
        };
      }

      if (!isValidPhone(phone)) {
        return {
          reply: `“${phone}” is not a dialable number, so I did not save it. Include at least 5 digits.`,
          navigate: 'contacts',
        };
      }

      const existing = findContactByName(loadContacts(), name);
      const next = upsertContact(loadContacts(), { id: existing?.id, name, phone });
      saveContacts(next);
      const saved = next.find((contact) => contact.name === name) ?? next[0];
      return {
        reply: `${existing ? 'Updated' : 'Saved'} ${saved.name} — ${formatPhone(saved.phone)} in your contacts.`,
        changed: true,
        navigate: 'contacts',
      };
    }

    /* ----------------------------------------------------------- memory */

    case 'remember': {
      const payload = command.payload.trim();
      if (!payload) {
        return {
          reply: 'Tell me what to remember, for example "remember that my favourite colour is blue".',
        };
      }
      const result = addMemory(payload, 'command');
      if (!result.ok) return { reply: result.reason };
      return {
        reply: `Noted — I will remember that. You now have ${result.list.length} ${result.list.length === 1 ? 'memory' : 'memories'} stored on this device.`,
        changed: true,
      };
    }

    case 'recall':
      return { reply: formatRecall(loadMemories()), navigate: 'memory' };

    case 'forget-all':
      return {
        reply: 'This will delete every saved memory on this device. Confirm below.',
        action: 'forget-all',
        navigate: 'memory',
      };

    case 'new-chat':
      return { reply: '', action: 'new-chat' };

    case 'clear-chat':
      return { reply: 'Clearing this conversation needs confirmation.', action: 'clear-chat' };

    /* ------------------------------------------------------- daily brief */

    case 'what-today': {
      const tasks = loadTasks();
      const open = tasks.filter((task) => !task.done);
      const dueToday = open.filter((task) => isDueToday(task));
      const overdue = open.filter((task) => isOverdue(task));
      const high = open.filter((task) => task.priority === 'high');
      const reminders = loadReminders()
        .filter((reminder) => !reminder.completed)
        .sort((a, b) => new Date(a.datetime).getTime() - new Date(b.datetime).getTime());
      const notes = loadNotes();

      const lines: string[] = ['Here is your day at a glance:'];

      if (open.length === 0 && reminders.length === 0 && notes.length === 0) {
        return {
          reply: 'Nothing is pending: no open tasks, no reminders and no notes yet. Say "add a task to…" to get started.',
        };
      }

      lines.push(
        open.length === 0
          ? '• Tasks: none pending.'
          : `• Tasks: ${open.length} pending${dueToday.length ? `, ${dueToday.length} due today` : ''}${overdue.length ? `, ${overdue.length} overdue` : ''}.`,
      );

      if (high.length > 0) {
        lines.push(`• High priority: ${shortList(high.map((task) => task.title), 2)}.`);
      }

      lines.push(
        reminders.length === 0
          ? '• Reminders: none scheduled.'
          : `• Next reminder: “${reminders[0].title}” — ${formatMoment(reminders[0].datetime)}.`,
      );

      if (notes.length > 0) {
        const today = new Date().toDateString();
        const updatedToday = notes.filter((note) => new Date(note.updatedAt).toDateString() === today);
        lines.push(
          `• Notes: ${notes.length} saved${updatedToday.length ? `, ${updatedToday.length} touched today` : ''}.`,
        );
      }

      return { reply: lines.join('\n') };
    }

    default:
      return { reply: 'I did not catch what you wanted me to do.' };
  }
}

/* ------------------------------------------------------ clarification flow */

/** Combines an answer to a clarification question with the original intent. */
export function applyClarification(
  pending: PendingClarification,
  answer: string,
): ParsedCommand | null {
  const text = answer.trim();
  if (!text) return null;

  switch (pending.intent) {
    case 'add-task':
      return {
        kind: 'add-task',
        title: text,
        due: pending.data?.due,
        priority: pending.data?.priority,
      };
    case 'add-reminder': {
      if (pending.data?.datetime) {
        return { kind: 'add-reminder', title: text, datetime: pending.data.datetime };
      }
      const when = parseWhen(text);
      const title = pending.data?.title?.trim() || when.rest.trim() || text;
      return {
        kind: 'add-reminder',
        title,
        datetime: when.date
          ? `${when.date.getFullYear()}-${String(when.date.getMonth() + 1).padStart(2, '0')}-${String(
              when.date.getDate(),
            ).padStart(2, '0')}T${String(when.date.getHours()).padStart(2, '0')}:${String(
              when.date.getMinutes(),
            ).padStart(2, '0')}`
          : undefined,
      };
    }
    case 'add-note':
      return { kind: 'add-note', text };
    case 'complete-task':
      return { kind: 'complete-task', target: text };
    case 'reopen-task':
      return { kind: 'reopen-task', target: text };
    case 'delete-task':
      return { kind: 'delete-task', target: text };
    case 'complete-reminder':
      return { kind: 'complete-reminder', target: text };
    case 'delete-reminder':
      return { kind: 'delete-reminder', target: text };
    case 'delete-note':
      return { kind: 'delete-note', target: text };
    case 'summarise-note':
      return { kind: 'summarise-note', target: text };
    case 'rewrite-note':
      return { kind: 'rewrite-note', target: text };
    case 'call-contact': {
      if (isValidPhone(text)) {
        return { kind: 'dial-number', number: text, name: pending.data?.name };
      }
      return { kind: 'call-contact', target: text };
    }
    case 'save-contact': {
      const split = splitContactPhrase(text);
      return {
        kind: 'save-contact',
        name: pending.data?.name || split.name || undefined,
        phone:
          split.phone || (isValidPhone(text) ? text : '') || pending.data?.phone || undefined,
      };
    }
    default:
      return null;
  }
}

/* ---------------------------------------------------- confirmation actions */

/** Applies a confirmed destructive action and reports the real result. */
export function applyConfirm(action: ConfirmAction): CommandOutcome {
  switch (action.kind) {
    case 'delete-note': {
      const notes = loadNotes();
      const next = notes.filter((note) => note.id !== action.id);
      if (next.length === notes.length) {
        return { reply: `“${action.label}” was already removed.`, changed: true, navigate: 'notes' };
      }
      saveNotes(next);
      return { reply: `Deleted the note “${action.label}”.`, changed: true, navigate: 'notes' };
    }
    case 'delete-task': {
      const tasks = loadTasks();
      const next = tasks.filter((task) => task.id !== action.id);
      if (next.length === tasks.length) {
        return { reply: `“${action.label}” was already removed.`, changed: true, navigate: 'tasks' };
      }
      saveTasks(next);
      return { reply: `Deleted the task “${action.label}”.`, changed: true, navigate: 'tasks' };
    }
    case 'delete-reminder': {
      const reminders = loadReminders();
      const next = reminders.filter((reminder) => reminder.id !== action.id);
      if (next.length === reminders.length) {
        return {
          reply: `“${action.label}” was already removed.`,
          changed: true,
          navigate: 'reminders',
        };
      }
      saveReminders(next);
      return { reply: `Deleted the reminder “${action.label}”.`, changed: true, navigate: 'reminders' };
    }
    case 'clear-completed': {
      const tasks = loadTasks();
      const next = tasks.filter((task) => !task.done);
      const removed = tasks.length - next.length;
      saveTasks(next);
      return {
        reply:
          removed > 0
            ? `Cleared ${removed} completed ${removed === 1 ? 'task' : 'tasks'}.`
            : 'There were no completed tasks left to clear.',
        changed: true,
        navigate: 'tasks',
      };
    }
    case 'apply-rewrite': {
      const notes = loadNotes();
      const existing = notes.find((note) => note.id === action.id);
      if (!existing) {
        return { reply: 'That note no longer exists, so nothing was changed.', navigate: 'notes' };
      }
      saveNotes(
        notes.map((note) =>
          note.id === action.id
            ? { ...note, text: action.text, title: deriveNoteTitle(action.text), updatedAt: Date.now() }
            : note,
        ),
      );
      return {
        reply: `Updated “${action.label}” with the tidied text.`,
        changed: true,
        navigate: 'notes',
      };
    }
    case 'delete-contact': {
      const contacts = loadContacts();
      const next = removeContact(contacts, action.id);
      if (next.length === contacts.length) {
        return {
          reply: `${action.label} was already removed.`,
          changed: true,
          navigate: 'contacts',
        };
      }
      saveContacts(next);
      return {
        reply: `Deleted the contact ${action.label}.`,
        changed: true,
        navigate: 'contacts',
      };
    }
    case 'confirm-call': {
      const result = openDialer(action.phone, action.name);
      return { reply: result.message, changed: result.ok, navigate: 'calls' };
    }
    default:
      return { reply: 'Nothing was changed.' };
  }
}
