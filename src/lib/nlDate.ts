/**
 * NATURAL-LANGUAGE DATE & TIME PARSING (Stage 4)
 * =============================================
 * Turns phrases people actually say into real dates:
 *
 *   "tomorrow at 5pm", "next Monday", "in 2 hours", "on 12 May",
 *   "this evening", "2026-05-12 18:30", "12/05"
 *
 * The parser reports whether a date and/or a time were actually present, so
 * callers can ask for clarification instead of inventing a time. `rest` returns
 * the words left over, which become the task or reminder title.
 */

export interface WhenResult {
  date: Date | null;
  /** True when the text contained a calendar reference (day, month, relative). */
  hasDate: boolean;
  /** True when the text contained a clock time. */
  hasTime: boolean;
  /** Human label for the resolved moment, or '' when nothing was found. */
  label: string;
  /** The input with the date/time words removed. */
  rest: string;
}

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];

const WEEKDAYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

const pad2 = (value: number) => value.toString().padStart(2, '0');

function withTime(base: Date, hours: number, minutes: number): Date {
  const next = new Date(base);
  next.setHours(hours, minutes, 0, 0);
  return next;
}

function addDays(base: Date, days: number): Date {
  const next = new Date(base);
  next.setDate(next.getDate() + days);
  return next;
}

function startOfDay(base: Date): Date {
  const next = new Date(base);
  next.setHours(0, 0, 0, 0);
  return next;
}

export function formatWhen(date: Date): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/** `YYYY-MM-DD` for `<input type="date">`. */
export function toDateInput(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** `YYYY-MM-DDTHH:mm` for `<input type="datetime-local">`. */
export function toDateTimeLocal(date: Date): string {
  return `${toDateInput(date)}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function fromDateInput(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function fromDateTimeLocal(value: string): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Splits "tomorrow at 5pm" into a real moment plus the remaining title words. */
export function parseWhen(raw: string, now: Date = new Date()): WhenResult {
  const text = raw.toLowerCase();
  const spans: Array<[number, number]> = [];

  const mark = (match: RegExpExecArray | null): RegExpExecArray | null => {
    if (match && typeof match.index === 'number') {
      spans.push([match.index, match.index + match[0].length]);
    }
    return match;
  };

  let hours: number | null = null;
  let minutes = 0;
  let hasTime = false;

  /* ---------------------------------------------------------------- time */

  const meridiem = mark(
    /\b(?:at|by|for)?\s*(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/.exec(text),
  );
  if (meridiem) {
    const isPm = meridiem[3].startsWith('p');
    hours = (Number(meridiem[1]) % 12) + (isPm ? 12 : 0);
    minutes = Number(meridiem[2] ?? '0');
    hasTime = true;
  } else {
    const clock = mark(/\b(?:at|by)\s+(\d{1,2}):(\d{2})\b/.exec(text));
    if (clock) {
      hours = Number(clock[1]);
      minutes = Number(clock[2]);
      hasTime = true;
    } else {
      const bareHour = mark(/\b(?:at|by)\s+(\d{1,2})\b(?!\s*(?:st|nd|rd|th)\b)/.exec(text));
      if (bareHour) {
        hours = Number(bareHour[1]);
        minutes = 0;
        hasTime = true;
      }
    }
  }

  if (hasTime && (hours === null || hours > 23 || minutes > 59)) {
    hours = null;
    hasTime = false;
  }

  /* ---------------------------------------------------------------- date */

  let date: Date | null = null;
  let hasDate = false;

  const iso = mark(/\b(\d{4})-(\d{2})-(\d{2})\b/.exec(text));
  if (iso) {
    const candidate = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    if (!Number.isNaN(candidate.getTime())) {
      date = candidate;
      hasDate = true;
    }
  }

  if (!date) {
    const relative = mark(
      /\bin\s+(\d{1,3})\s*(minutes?|mins?|hours?|hrs?|days?|weeks?|months?)\b/.exec(text),
    );
    if (relative) {
      const amount = Number(relative[1]);
      const unit = relative[2];
      if (unit.startsWith('min')) {
        date = new Date(now.getTime() + amount * 60000);
        hours = date.getHours();
        minutes = date.getMinutes();
        hasTime = true;
      } else if (unit.startsWith('hour') || unit.startsWith('hr')) {
        date = new Date(now.getTime() + amount * 3600000);
        hours = date.getHours();
        minutes = date.getMinutes();
        hasTime = true;
      } else if (unit.startsWith('week')) {
        date = addDays(now, amount * 7);
      } else if (unit.startsWith('month')) {
        const shifted = new Date(now);
        shifted.setMonth(shifted.getMonth() + amount);
        date = shifted;
      } else {
        date = addDays(now, amount);
      }
      hasDate = true;
    }
  }

  if (!date && mark(/\bin\s+(?:half\s+an?\s+hour|an?\s+hour)\b/.exec(text))) {
    date = new Date(now.getTime() + 3600000);
    hours = date.getHours();
    minutes = date.getMinutes();
    hasTime = true;
    hasDate = true;
  }

  if (!date) {
    const named = mark(/\b(day after tomorrow|tomorrow|today|tonight|this morning|this afternoon|this evening|next week|next month)\b/.exec(text));
    if (named) {
      const word = named[1];
      if (word === 'day after tomorrow') date = addDays(now, 2);
      else if (word === 'tomorrow') date = addDays(now, 1);
      else if (word === 'next week') date = addDays(now, 7);
      else if (word === 'next month') {
        const shifted = new Date(now);
        shifted.setMonth(shifted.getMonth() + 1);
        date = shifted;
      } else date = startOfDay(now);

      if (!hasTime) {
        if (word === 'tonight' || word === 'this evening') {
          hours = 20;
          minutes = 0;
          hasTime = true;
        } else if (word === 'this afternoon') {
          hours = 14;
          minutes = 0;
          hasTime = true;
        } else if (word === 'this morning') {
          hours = 9;
          minutes = 0;
          hasTime = true;
        }
      }
      hasDate = true;
    }
  }

  if (!date) {
    const weekday = mark(
      /\b(?:on\s+|next\s+|this\s+|coming\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/.exec(
        text,
      ),
    );
    if (weekday) {
      const target = WEEKDAYS.indexOf(weekday[1]);
      const forceNext = /\b(?:next|coming)\s+$/.test(text.slice(0, weekday.index));
      let delta = (target - now.getDay() + 7) % 7;
      if (delta === 0 || forceNext) delta += 7;
      date = addDays(now, delta);
      hasDate = true;
    }
  }

  if (!date) {
    const dayMonth = mark(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]{3,9})\b/.exec(text));
    if (dayMonth) {
      const monthIndex = MONTHS.findIndex((month) => month.startsWith(dayMonth[2].slice(0, 3)));
      if (monthIndex >= 0) {
        const year =
          monthIndex < now.getMonth() ||
          (monthIndex === now.getMonth() && Number(dayMonth[1]) < now.getDate())
            ? now.getFullYear() + 1
            : now.getFullYear();
        date = new Date(year, monthIndex, Number(dayMonth[1]));
        hasDate = true;
      }
    }
  }

  if (!date) {
    const monthDay = mark(/\b([a-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?\b/.exec(text));
    if (monthDay) {
      const monthIndex = MONTHS.findIndex((month) => month.startsWith(monthDay[1].slice(0, 3)));
      if (monthIndex >= 0) {
        const year =
          monthIndex < now.getMonth() ||
          (monthIndex === now.getMonth() && Number(monthDay[2]) < now.getDate())
            ? now.getFullYear() + 1
            : now.getFullYear();
        date = new Date(year, monthIndex, Number(monthDay[2]));
        hasDate = true;
      }
    }
  }

  if (!date) {
    const numeric = mark(/\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?\b/.exec(text));
    if (numeric) {
      let day = Number(numeric[1]);
      let month = Number(numeric[2]);
      // 05/12 could be either order; a value above 12 decides it.
      if (day > 12 && month <= 12) {
        // keep as day/month
      } else if (month > 12 && day <= 12) {
        const swap = day;
        day = month;
        month = swap;
      }
      const rawYear = numeric[3];
      const year = rawYear
        ? rawYear.length === 2
          ? 2000 + Number(rawYear)
          : Number(rawYear)
        : now.getFullYear();
      const candidate = new Date(year, month - 1, day);
      if (
        !Number.isNaN(candidate.getTime()) &&
        candidate.getDate() === day &&
        candidate.getMonth() === month - 1
      ) {
        date = candidate;
        hasDate = true;
      }
    }
  }

  /* -------------------------------------------------------------- combine */

  let resolved: Date | null = null;

  if (date && hasTime && hours !== null) {
    resolved = withTime(date, hours, minutes);
  } else if (date) {
    // Date only: 09:00 is the documented default, and the reply always states it.
    resolved = withTime(date, 9, 0);
  } else if (hasTime && hours !== null) {
    const todayAt = withTime(now, hours, minutes);
    resolved = todayAt.getTime() <= now.getTime() ? addDays(todayAt, 1) : todayAt;
  }

  const rest = removeSpans(raw, spans);

  return {
    date: resolved,
    hasDate,
    hasTime,
    label: resolved ? formatWhen(resolved) : '',
    rest,
  };
}

function removeSpans(raw: string, spans: Array<[number, number]>): string {
  if (spans.length === 0) return raw.trim();
  const ordered = [...spans].sort((a, b) => a[0] - b[0]);
  let out = '';
  let cursor = 0;
  for (const [start, end] of ordered) {
    if (start > cursor) out += raw.slice(cursor, start);
    cursor = Math.max(cursor, end);
  }
  out += raw.slice(cursor);
  return out
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;:.\-–—]+/, '')
    .replace(/[\s,;:.\-–—]+$/, '')
    .trim();
}
