/** Date, time and reminder formatting helpers. */

const pad = (value: number) => value.toString().padStart(2, '0');

export function formatClock(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function formatDateLine(date: Date): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(date);
}

export function formatShortStamp(timestamp: number): string {
  const date = new Date(timestamp);
  return new Intl.DateTimeFormat(undefined, {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatMessageTime(timestamp: number): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(timestamp));
}

export function formatReminderWhen(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unreadable date';
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/** Human relative label such as "in 3 hours" or "2 days overdue". */
export function relativeReminder(value: string): {
  label: string;
  state: 'past' | 'soon' | 'future';
} {
  const target = new Date(value);
  if (Number.isNaN(target.getTime())) {
    return { label: 'Invalid date', state: 'past' };
  }

  const diffMs = target.getTime() - Date.now();
  const absMinutes = Math.round(Math.abs(diffMs) / 60000);
  const isPast = diffMs < 0;

  let label: string;
  if (absMinutes < 1) {
    label = 'now';
  } else if (absMinutes < 60) {
    label = `${absMinutes} min`;
  } else if (absMinutes < 60 * 24) {
    const hours = Math.round(absMinutes / 60);
    label = `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  } else {
    const days = Math.round(absMinutes / (60 * 24));
    label = `${days} ${days === 1 ? 'day' : 'days'}`;
  }

  return {
    label: absMinutes < 1 ? 'now' : isPast ? `${label} overdue` : `in ${label}`,
    state: isPast ? 'past' : absMinutes <= 120 ? 'soon' : 'future',
  };
}

/** Current local datetime in the format `<input type="datetime-local">` expects. */
export function localDateTimeInputValue(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

/** Default reminder suggestion: one hour from now, rounded to 5 minutes. */
export function defaultReminderValue(): string {
  const date = new Date(Date.now() + 60 * 60 * 1000);
  date.setMinutes(Math.ceil(date.getMinutes() / 5) * 5, 0, 0);
  return localDateTimeInputValue(date);
}

export function formatUptime(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}h ${pad(minutes)}m`;
  if (minutes > 0) return `${minutes}m ${pad(seconds)}s`;
  return `${seconds}s`;
}
