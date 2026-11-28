/**
 * JARVIS COMMAND UNDERSTANDING — Stage 4
 * ======================================
 * The intent layer. It converts ordinary sentences into a typed command that
 * `commandRunner` executes against the real Notes / Tasks / Reminders / Memory
 * stores. Anything it does not recognise returns `null` and becomes normal
 * conversation for the AI engine, so a command never hijacks a question.
 *
 * Design rules:
 *  - Wording variants map to one intent ("open my notes", "show notes", "notes").
 *  - A command that needs a missing detail returns it with empty fields, so the
 *    runner can ask a clarifying question instead of guessing.
 *  - Nothing here mutates data or claims success; execution is the runner's job.
 */
import type { Memory, Priority } from '../types';
import { parseWhen, toDateInput } from './nlDate';
import { splitContactPhrase } from './contacts';

export type TaskFilter = 'all' | 'open' | 'done' | 'today' | 'overdue' | 'high';

export type ParsedCommand =
  | { kind: 'show-notes'; query?: string }
  | { kind: 'show-tasks'; filter: TaskFilter }
  | { kind: 'show-reminders' }
  | { kind: 'show-memory' }
  | { kind: 'show-home' }
  | { kind: 'open-assistant' }
  | { kind: 'open-voice' }
  | { kind: 'add-note'; title?: string; text: string; category?: string }
  | { kind: 'add-task'; title: string; due?: string; priority?: Priority; description?: string }
  | { kind: 'add-reminder'; title: string; datetime?: string }
  | { kind: 'complete-task'; target: string }
  | { kind: 'reopen-task'; target: string }
  | { kind: 'delete-task'; target: string }
  | { kind: 'clear-completed-tasks' }
  | { kind: 'complete-reminder'; target: string }
  | { kind: 'delete-reminder'; target: string }
  | { kind: 'delete-note'; target: string }
  | { kind: 'summarise-note'; target?: string }
  | { kind: 'rewrite-note'; target?: string }
  | { kind: 'ask-notes'; query: string }
  | { kind: 'what-today' }
  | { kind: 'remember'; payload: string }
  | { kind: 'recall' }
  | { kind: 'forget-all' }
  | { kind: 'new-chat' }
  | { kind: 'clear-chat' }
  /* Stage 5 — calls, contacts and the phone dialer. */
  | { kind: 'show-contacts'; query?: string }
  | { kind: 'show-calls' }
  | { kind: 'call-contact'; target: string }
  | { kind: 'dial-number'; number: string; name?: string }
  | { kind: 'open-dialer' }
  | { kind: 'save-contact'; name?: string; phone?: string };

/** Lower-cases nothing: titles must keep their capitalisation. */
function normalise(raw: string): string {
  return raw
    .trim()
    .replace(/^(?:hey\s+|ok(?:ay)?\s+|yo\s+)?jarvis[,\s]+/i, '')
    .replace(/^(?:please|kindly)\s+/i, '')
    .replace(/\s+/g, ' ')
    .replace(/[.!?]+$/g, '')
    .trim();
}

/** Strips the filler words that survive after a verb has been consumed. */
function cleanTitle(value: string): string {
  let text = value.trim();
  // "add a task to study" leaves "a to study": peel leading articles that only
  // introduce a connector, then the connector itself, repeating as needed.
  for (let pass = 0; pass < 4; pass += 1) {
    const before = text;
    text = text
      .replace(
        /^(?:a|an|the)\s+(?=(?:to|for|about|that|called|named|titled|saying|which)\b)/i,
        '',
      )
      .replace(
        /^(?:to|for|about|that|called|named|titled|saying|which is|is)\b\s*/i,
        '',
      )
      .trim();
    if (text === before) break;
  }
  return text
    .replace(/^[:\-–—]\s*/, '')
    .replace(/\b(?:please|thanks|thank you)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;:.\-–—]+/, '')
    .replace(/[\s,;:.\-–—]+$/, '')
    .trim();
}

function detectPriority(text: string): Priority | undefined {
  if (/\b(high|urgent|critical|important|top)\b/i.test(text)) return 'high';
  if (/\b(low|someday|whenever|not urgent)\b/i.test(text)) return 'low';
  if (/\bmedium\b/i.test(text)) return 'medium';
  return undefined;
}

/** Removes priority words so they do not end up in the task title. */
function stripPriority(text: string): string {
  return text
    .replace(/\b(high|medium|low)[\s-]?priority\b/gi, ' ')
    .replace(/\b(urgent|critical|important|someday|whenever|not urgent|top)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const RECALL =
  /^(?:what do you (?:remember|know)|what have you (?:remembered|noted)|what'?s in (?:your )?memory|recall (?:my|what)|show (?:me )?(?:my )?memor(?:y|ies)|list (?:my )?memor(?:y|ies))/i;

const REMEMBER =
  /^(?:remember|note down|keep in mind|don'?t forget|save this|make a note that)\b[:\s]*(?:that\s+)?(.+)$/i;

const FORGET_ALL =
  /\b(?:forget (?:everything|all(?: of)? (?:my )?memor(?:y|ies))|delete all memor(?:y|ies)|clear (?:my )?memor(?:y|ies))\b/i;

const NEW_CHAT =
  /\b(?:start|begin|open|create|new)\b[^.]*\b(?:new|fresh|another|conversation|chat)\b/i;

const CLEAR_CHAT =
  /\b(?:clear|reset|wipe|delete)\b[^.]*\b(?:this|the|current)?\s*(?:chat|conversation)\b/i;

const WHAT_TODAY =
  /^(?:what should i (?:do|focus on|work on)(?: today| now| first)?|what'?s on (?:today|my plate)|what do i have (?:today|on)|brief me|plan my day|give me (?:a )?briefing|what'?s my day)/i;

/** Returns the recognised command, or null for ordinary conversation. */
export function parseCommand(raw: string): ParsedCommand | null {
  const text = normalise(raw);
  if (!text) return null;

  /* ------------------------------------------------------- conversation */

  if (WHAT_TODAY.test(text)) return { kind: 'what-today' };
  if (RECALL.test(text)) return { kind: 'recall' };
  if (FORGET_ALL.test(text)) return { kind: 'forget-all' };

  const remember = REMEMBER.exec(text);
  if (remember) {
    const payload = cleanTitle(remember[1]).replace(/^["']|["']$/g, '').trim();
    return { kind: 'remember', payload };
  }

  if (CLEAR_CHAT.test(text) && !/\bnote\b/i.test(text)) return { kind: 'clear-chat' };
  if (NEW_CHAT.test(text)) return { kind: 'new-chat' };

  /* ---------------------------------------------- calls & contacts (S5) */

  const contactNoun = /\b(?:contacts?|address book)\b/i.test(text);

  if (/\bdialer\b/i.test(text) && /^(?:open|show|launch|bring up|start)\b/i.test(text)) {
    return { kind: 'open-dialer' };
  }

  if (contactNoun && /^(?:save|add|create|store|update|new)\b/i.test(text)) {
    const phrase = cleanTitle(text.replace(/^.*?\bcontacts?\b/i, ' '));
    const split = splitContactPhrase(phrase);
    return {
      kind: 'save-contact',
      name: split.name || undefined,
      phone: split.phone || undefined,
    };
  }

  if (contactNoun && /^(?:find|search(?: for)?|look up|look for)\b/i.test(text)) {
    const query = cleanTitle(
      text
        .replace(/^.*?\b(?:find|search(?: for)?|look up|look for)\b/i, ' ')
        .replace(/\b(?:in|from|among)\b.*$/i, ' ')
        .replace(/\b(?:my|the|contacts?|address book)\b/gi, ' '),
    );
    return { kind: 'show-contacts', query: query || undefined };
  }

  if (contactNoun) {
    const navigates =
      /^(?:open|show|display|view|list|see|go to|take me to|bring up)\b/i.test(text) ||
      /^(?:my\s+)?contacts?$/i.test(text);
    if (navigates) {
      return {
        kind: 'show-contacts',
        query: cleanTitle(text.replace(/\b(?:open|show|display|view|list|see|go to|take me to|bring up)\b/i, ' ').replace(/\b(?:my|the|contacts?|address book)\b/gi, ' ')) || undefined,
      };
    }
  }

  if (/^(?:open|show|view|display|go to)\b.*\b(?:calls?|calling)\b/i.test(text)) {
    return { kind: 'show-calls' };
  }

  const preparedCall =
    /^(?:prepare|start|make|begin|place)\b\s*(?:a|an|the)?\s*(?:phone\s+)?call\s*(?:to|with|for)?\s*(.*)$/i.exec(
      text,
    );
  const directCall = /^(?:call|dial|phone|ring)\b\s*(.*)$/i.exec(text);
  const callTarget = preparedCall ? preparedCall[1] : directCall ? directCall[1] : null;
  if (callTarget !== null) {
    const target = cleanTitle(callTarget)
      .replace(/^(?:up|a call to|call to|the number|number)\b\s*/i, '')
      .trim();

    if (/^(?:my\s+)?(?:phone\s+)?dialer$/i.test(target)) return { kind: 'open-dialer' };
    if (/^(?:my\s+)?contacts?$/i.test(target)) return { kind: 'show-contacts' };
    if (/^(?:number|numbers)$/i.test(target)) return null;
    if (!target || /^(?:me|myself|someone|somebody)$/i.test(target)) {
      return { kind: 'call-contact', target: '' };
    }

    const cleaned = cleanTitle(target.replace(/\b(?:contact|contacts|please|now|for me)\b/gi, ' '));
    if (looksLikePhoneNumber(cleaned)) return { kind: 'dial-number', number: cleaned };
    return { kind: 'call-contact', target: cleaned };
  }

  /* ------------------------------------------------------ note analysis */

  const noteNoun = /\bnotes?\b/i.test(text);

  if (noteNoun && /\b(summari[sz]e|summary|overview)\b/i.test(text)) {
    const target = cleanTitle(
      text
        .replace(/^.*?\b(summari[sz]e|summary of|overview of)\b/i, '')
        .replace(/\b(?:my|all|the)\b/gi, ' ')
        .replace(/\bnotes?\b/gi, ' ')
        .trim(),
    );
    return target ? { kind: 'summarise-note', target } : { kind: 'summarise-note' };
  }

  if (noteNoun && /\b(rewrite|rephrase|improve|polish|clarify|clean up|tidy)\b/i.test(text)) {
    const target = cleanTitle(
      text
        .replace(/^.*?\b(rewrite|rephrase|improve|polish|clarify|clean up|tidy)\b/i, '')
        .replace(/\b(?:my|the|this)\b/gi, ' ')
        .replace(/\bnotes?\b/gi, ' ')
        .trim(),
    );
    return { kind: 'rewrite-note', target: target || undefined };
  }

  const askNotes = /^(?:what do my notes (?:say|contain|mention) about|search my notes for|find in my notes|look in my notes for|do my notes mention)\s+(.+)$/i.exec(
    text,
  );
  if (askNotes) return { kind: 'ask-notes', query: cleanTitle(askNotes[1]) };

  /* ------------------------------------------------------------ reminder */

  const remind =
    /^(?:remind me|set (?:a|an|the)? ?reminder|add (?:a|an|the)? ?reminder|create (?:a|an|the)? ?reminder|new reminder|schedule (?:a|an|the)? ?reminder)\b(.*)$/i.exec(
      text,
    );
  if (remind) {
    const when = parseWhen(remind[1]);
    const title = cleanTitle(when.rest);
    return {
      kind: 'add-reminder',
      title,
      datetime: when.date ? toDateTimeLocalValue(when.date) : undefined,
    };
  }

  /* ---------------------------------------------------------------- task */

  if (/\bclear\b.*\bcompleted\b.*\btasks?\b/i.test(text) || /\bdelete\b.*\bcompleted\b.*\btasks?\b/i.test(text)) {
    return { kind: 'clear-completed-tasks' };
  }

  const markDone = /^(?:mark|set)\b(.*?)\bas\s+(?:completed?|done|finished)\b/i.exec(text);
  if (markDone && /\b(task|to-?do|reminder)\b/i.test(text)) {
    if (/\breminder\b/i.test(text)) {
      return { kind: 'complete-reminder', target: cleanTitle(markDone[1]) };
    }
    return { kind: 'complete-task', target: cleanTitle(markDone[1]) };
  }

  const reopen = /^(?:reopen|uncomplete|undo|restore|reactivate)\b(.*)$/i.exec(text);
  if (reopen && /\b(task|to-?do)\b/i.test(text)) {
    return { kind: 'reopen-task', target: cleanTitle(reopen[1]) };
  }

  const deleteTask = /^(?:delete|remove|erase|drop)\b(.*?)\b(?:task|to-?do)\b(.*)$/i.exec(text);
  if (deleteTask) {
    return { kind: 'delete-task', target: cleanTitle(`${deleteTask[1]} ${deleteTask[2]}`) };
  }

  const deleteReminder = /^(?:delete|remove|erase|cancel|forget)\b(.*?)\breminder\b(.*)$/i.exec(text);
  if (deleteReminder) {
    return { kind: 'delete-reminder', target: cleanTitle(`${deleteReminder[1]} ${deleteReminder[2]}`) };
  }

  const completeReminder = /^(?:complete|finish|tick off|check off|mark)\b(.*?)\breminder\b(.*)$/i.exec(text);
  if (completeReminder) {
    return { kind: 'complete-reminder', target: cleanTitle(`${completeReminder[1]} ${completeReminder[2]}`) };
  }

  const completeTask = /^(?:complete|finish|tick off|check off|done with|close)\b(.*)$/i.exec(text);
  if (completeTask && /\b(task|to-?do)\b/i.test(text)) {
    return { kind: 'complete-task', target: cleanTitle(completeTask[1]) };
  }

  const addTask = /^(?:add|create|make|set up|schedule|new)\b(.*?)\b(?:task|to-?do)\b(.*)$/i.exec(text);
  if (addTask) {
    const remainder = `${addTask[1]} ${addTask[2]}`;
    const when = parseWhen(remainder);
    const priority = detectPriority(remainder);
    const title = cleanTitle(stripPriority(when.rest));
    return {
      kind: 'add-task',
      title,
      due: when.hasDate && when.date ? toDateInput(when.date) : undefined,
      priority,
    };
  }

  /* ---------------------------------------------------------------- note */

  const deleteNote = /^(?:delete|remove|erase)\b(.*?)\bnote\b(.*)$/i.exec(text);
  if (deleteNote) {
    return { kind: 'delete-note', target: cleanTitle(`${deleteNote[1]} ${deleteNote[2]}`) };
  }

  const addNote =
    /^(?:create|add|make|write|save|new|take)\b(.*?)\bnote\b(.*)$/i.exec(text) ||
    /^(?:note|jot down|write down)\b(.*)$/i.exec(text);
  if (addNote) {
    const remainder = cleanTitle(`${addNote[1] ?? ''} ${addNote[2] ?? ''}`);
    const about = /^(?:about|on|saying|that|with|:)\s*(.+)$/i.exec(remainder);
    const body = about ? about[1].trim() : remainder;
    const category = /\b(?:in|under|category)\s+(?:the\s+)?["']?([a-z][a-z ]{1,20}?)["']?\s+category\b/i.exec(
      text,
    );
    return {
      kind: 'add-note',
      text: body,
      category: category ? titleCase(category[1]) : undefined,
    };
  }

  /* ----------------------------------------------------------- navigation */

  const navigate = /^(?:open|show|display|view|list|see|read|go to|take me to|switch to|bring up|find)\b/i.test(
    text,
  );

  const taskFilter = detectTaskFilter(text);
  if (/\b(tasks?|to-?dos?)\b/i.test(text) && (navigate || taskFilter !== 'all' || /\bwhat\b/i.test(text))) {
    return { kind: 'show-tasks', filter: taskFilter };
  }

  if (/\breminders?\b/i.test(text) && navigate) return { kind: 'show-reminders' };
  if (/\bmemor(?:y|ies)\b/i.test(text) && navigate) return { kind: 'show-memory' };

  if (/\bnotes?\b/i.test(text) && navigate) {
    const query = cleanTitle(
      text.replace(/^.*?\bnotes?\b/i, '').replace(/^(?:about|on|for|with)\b/i, ' '),
    );
    return { kind: 'show-notes', query: query || undefined };
  }

  if (/\b(?:voice mode|voice conversation)\b/i.test(text) && /\b(?:start|open|begin|enter)\b/i.test(text)) {
    return { kind: 'open-voice' };
  }

  if (/\b(?:assistant|chat|ai)\b/i.test(text) && /\b(?:open|show|go to|switch to)\b/i.test(text)) {
    return { kind: 'open-assistant' };
  }

  if (/^(?:home|dashboard|main screen)$/i.test(text)) return { kind: 'show-home' };

  return null;
}

function titleCase(value: string): string {
  return value
    .trim()
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

/** A number a phone can actually dial, rather than a contact name. */
function looksLikePhoneNumber(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  return digits.length >= 5 && /^[+\d][\d\s().-]*$/.test(value.trim());
}

function detectTaskFilter(text: string): TaskFilter {
  if (/\b(overdue|late|past due)\b/i.test(text)) return 'overdue';
  if (/\b(high[\s-]?priority|urgent|important)\b/i.test(text)) return 'high';
  if (/\b(today|tonight|due now)\b/i.test(text)) return 'today';
  if (/\b(completed|done|finished|closed)\b/i.test(text)) return 'done';
  if (/\b(unfinished|incomplete|pending|open|outstanding|remaining|left)\b/i.test(text)) return 'open';
  return 'all';
}

/** Local `datetime-local` value; kept here so the parser has no UI imports. */
function toDateTimeLocalValue(date: Date): string {
  const pad = (value: number) => value.toString().padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

/** Human-readable list of what JARVIS remembers (Stage 2 wording preserved). */
export function formatRecall(memories: Memory[]): string {
  if (memories.length === 0) {
    return 'I have no saved memories yet. Tell me something like "remember that my favourite colour is blue" and I will keep it on this device.';
  }
  const lines = memories.map((memory, index) => `${index + 1}. ${memory.text}`);
  return [
    `I remember ${memories.length === 1 ? 'one fact' : `${memories.length} facts`} you asked me to keep:`,
    ...lines,
    '',
    'You can edit or remove any of these in the Memory section.',
  ].join('\n');
}
