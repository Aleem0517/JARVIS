/**
 * JARVIS PHONE DIALER HANDOFF (Stage 5)
 * =====================================
 * A web page cannot place a phone call. This module only hands a number to the
 * device's native dialer through a `tel:` link, after the user confirmed.
 *
 * Honesty rules:
 *  - `openDialer` reports whether a handoff was actually started. It never says
 *    a call was placed, connected, or completed.
 *  - Unsupported devices get an explicit message instead of a fake success.
 *  - The local log records handoffs JARVIS initiated; it is not the device call
 *    history, which the browser cannot read.
 */
import type { CallHandoff } from '../types';
import { KEYS, readJSON, uid, writeJSON } from './storage';
import { formatPhone, isValidPhone, normalizePhone } from './contacts';

export interface DialerSupport {
  supported: boolean;
  reason: string;
}

/**
 * Detects a phone-like browser. `tel:` links exist everywhere, but on a desktop
 * they usually open a chat app or nothing at all, so we do not promise a dialer.
 */
export function dialerSupport(): DialerSupport {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { supported: false, reason: 'The phone dialer is only available on a device browser.' };
  }
  const nav = navigator as Navigator & { userAgentData?: { mobile?: boolean } };
  const mobileUa = /Android|iPhone|iPad|iPod|Mobile|Windows Phone|Opera Mini/i.test(nav.userAgent || '');
  const mobileFlag = Boolean(nav.userAgentData?.mobile);
  if (mobileUa || mobileFlag) {
    return {
      supported: true,
      reason: 'JARVIS hands the number to your phone’s dialer. The call itself is completed there.',
    };
  }
  return {
    supported: false,
    reason:
      'This browser does not advertise a phone dialer. The number stays on screen so you can copy it or continue on your phone.',
  };
}

export function telHref(phone: string): string {
  const normalized = normalizePhone(phone);
  return normalized ? `tel:${normalized}` : 'tel:';
}

function recordHandoff(name: string, phone: string): CallHandoff {
  const handoff: CallHandoff = {
    id: uid(),
    name: name.trim(),
    phone: normalizePhone(phone),
    at: Date.now(),
  };
  const existing = loadHandoffs();
  writeJSON(KEYS.callLog, [handoff, ...existing].slice(0, 25));
  return handoff;
}

export function loadHandoffs(): CallHandoff[] {
  const raw = readJSON<CallHandoff[]>(KEYS.callLog, []);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item) => item && typeof item.phone === 'string')
    .map((item) => ({
      id: typeof item.id === 'string' && item.id ? item.id : uid(),
      name: typeof item.name === 'string' ? item.name : '',
      phone: normalizePhone(item.phone),
      at: typeof item.at === 'number' && Number.isFinite(item.at) ? item.at : Date.now(),
    }));
}

export function clearHandoffs(): void {
  writeJSON(KEYS.callLog, []);
}

export interface DialerResult {
  ok: boolean;
  message: string;
  handoff?: CallHandoff;
}

/**
 * Hands a confirmed number to the native dialer.
 * Pass an empty number only for the explicit "open the dialer" action.
 */
export function openDialer(phone: string, name = ''): DialerResult {
  const trimmedPhone = phone.trim();
  if (trimmedPhone && !isValidPhone(trimmedPhone)) {
    return {
      ok: false,
      message: 'That number does not look valid. Use at least 5 digits, with an optional leading +.',
    };
  }

  const support = dialerSupport();
  if (!support.supported) {
    return { ok: false, message: support.reason };
  }

  const label = name.trim() ? `${name.trim()} (${formatPhone(trimmedPhone) || 'dialer'})` : formatPhone(trimmedPhone) || 'your phone dialer';

  try {
    const link = document.createElement('a');
    link.href = telHref(trimmedPhone);
    link.rel = 'noopener noreferrer';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
  } catch {
    return {
      ok: false,
      message: `This browser blocked the dialer handoff for ${label}. Open your phone app and dial the number manually.`,
    };
  }

  const handoff = recordHandoff(name, trimmedPhone);
  return {
    ok: true,
    message: trimmedPhone
      ? `Handed ${label} to your phone’s dialer. JARVIS cannot tell whether the call connected — finish or cancel it in the phone app.`
      : 'Asked your phone to open its dialer. JARVIS cannot see or place calls from the browser.',
    handoff,
  };
}

/* ------------------------------------------------ prepared call hand-over */

/** Queues a call that still needs confirmation on the Calls screen. */
export function setPendingCall(input: { name: string; phone: string; source: 'voice' | 'command' | 'contact' }): void {
  writeJSON(KEYS.pendingCall, { ...input, requestedAt: Date.now() });
}

/** Reads and clears the queued call, so a confirmation is never replayed. */
export function takePendingCall(): { name: string; phone: string; source: string } | null {
  const raw = readJSON<{ name?: string; phone?: string; source?: string } | null>(KEYS.pendingCall, null);
  if (!raw) return null;
  writeJSON(KEYS.pendingCall, null);
  const phone = typeof raw.phone === 'string' ? raw.phone : '';
  const name = typeof raw.name === 'string' ? raw.name : '';
  if (!phone && !name) return null;
  return { name, phone, source: typeof raw.source === 'string' ? raw.source : 'command' };
}
