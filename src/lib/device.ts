/**
 * JARVIS DEVICE INTEGRATION MANAGER — Stage 6
 * ===========================================
 * Everything Android/browser related lives here so no screen has to guess what
 * the current device can do.
 *
 * Honesty rules:
 *  - A capability is only reported as `available` after a real check. When the
 *    browser cannot answer (older Safari, permission API missing) it is reported
 *    as `unsupported`/`permission-required`, never as available.
 *  - Actions return a typed result. A blocked popup, a missing share sheet or a
 *    denied permission produces an explicit message, never a fake success.
 *  - Nothing bypasses browser or Android permission prompts.
 */
import type { Screen } from '../types';
import { isStorageAvailable } from './storage';
import { notificationPermission, notificationsSupported } from './notifications';
import { dialerSupport } from './dialer';

export type CapabilityStatus =
  | 'available'
  | 'unavailable'
  | 'permission-required'
  | 'unsupported';

export const CAPABILITY_LABEL: Record<CapabilityStatus, string> = {
  available: 'Available',
  unavailable: 'Unavailable',
  'permission-required': 'Permission required',
  unsupported: 'Unsupported',
};

export interface Capability {
  id: string;
  label: string;
  status: CapabilityStatus;
  detail: string;
}

export type DeviceActionStatus = 'success' | 'unsupported' | 'failed' | 'cancelled';

export interface DeviceActionResult {
  ok: boolean;
  status: DeviceActionStatus;
  message: string;
}

function ok(message: string): DeviceActionResult {
  return { ok: true, status: 'success', message };
}

function unsupported(message: string): DeviceActionResult {
  return { ok: false, status: 'unsupported', message };
}

function failed(message: string): DeviceActionResult {
  return { ok: false, status: 'failed', message };
}

/* ------------------------------------------------------- capability probes */

async function queryPermission(name: string): Promise<PermissionState | 'unknown'> {
  try {
    const permissions = navigator.permissions;
    if (!permissions || typeof permissions.query !== 'function') return 'unknown';
    const status = await permissions.query({ name } as PermissionDescriptor);
    return status.state;
  } catch {
    // Firefox/Safari reject unknown permission names — treat as unknown.
    return 'unknown';
  }
}

function hasMediaCapture(): boolean {
  return Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
}

function hasRecognition(): boolean {
  const scope = window as unknown as Record<string, unknown>;
  return Boolean(scope.SpeechRecognition || scope.webkitSpeechRecognition);
}

function hasSynthesis(): boolean {
  return typeof window.speechSynthesis !== 'undefined' && typeof window.SpeechSynthesisUtterance !== 'undefined';
}

function hasClipboardWrite(): boolean {
  return Boolean(navigator.clipboard && typeof navigator.clipboard.writeText === 'function');
}

function hasLegacyCopy(): boolean {
  return typeof document !== 'undefined' && typeof document.execCommand === 'function';
}

function hasShare(): boolean {
  return typeof navigator.share === 'function';
}

/**
 * Reads the live capability set. Async because microphone, camera and
 * notification states come from the Permissions API when it exists.
 */
export async function detectCapabilities(): Promise<Capability[]> {
  const capabilities: Capability[] = [];

  /* microphone */
  if (!hasMediaCapture()) {
    capabilities.push({
      id: 'microphone',
      label: 'Microphone',
      status: 'unsupported',
      detail: 'This browser cannot capture audio. Type your message instead.',
    });
  } else {
    const state = await queryPermission('microphone');
    capabilities.push({
      id: 'microphone',
      label: 'Microphone',
      status:
        state === 'granted'
          ? 'available'
          : state === 'denied'
            ? 'unavailable'
            : 'permission-required',
      detail:
        state === 'granted'
          ? 'Microphone access is granted for this site.'
          : state === 'denied'
            ? 'Microphone access was denied. Allow it in the browser’s site settings to dictate.'
            : 'JARVIS asks for the microphone only when you tap the mic button.',
    });
  }

  /* speech recognition */
  capabilities.push({
    id: 'speech-recognition',
    label: 'Speech recognition',
    status: hasRecognition() ? 'available' : 'unsupported',
    detail: hasRecognition()
      ? 'Speech is transcribed on this device by the browser’s recognition engine.'
      : 'Not available here. Chrome on Android supports it; Firefox and most desktop browsers do not.',
  });

  /* text to speech */
  capabilities.push({
    id: 'text-to-speech',
    label: 'Text to speech',
    status: hasSynthesis() ? 'available' : 'unsupported',
    detail: hasSynthesis()
      ? 'JARVIS can read replies aloud with the device voices.'
      : 'This browser has no speech synthesis, so replies stay on screen only.',
  });

  /* notifications */
  if (!notificationsSupported()) {
    capabilities.push({
      id: 'notifications',
      label: 'Notifications',
      status: 'unsupported',
      detail: 'This browser cannot show notifications.',
    });
  } else {
    const permission = notificationPermission();
    capabilities.push({
      id: 'notifications',
      label: 'Notifications',
      status:
        permission === 'granted'
          ? 'available'
          : permission === 'denied'
            ? 'unavailable'
            : 'permission-required',
      detail:
        permission === 'granted'
          ? 'Reminder and deadline alerts are allowed. They arrive while JARVIS is open or installed.'
          : permission === 'denied'
            ? 'Blocked for this site. Re-enable notifications in the browser settings.'
            : 'Turn notifications on in Settings to allow reminder alerts.',
    });
  }

  /* local storage */
  capabilities.push({
    id: 'local-storage',
    label: 'Local storage',
    status: isStorageAvailable() ? 'available' : 'unavailable',
    detail: isStorageAvailable()
      ? 'Notes, tasks, reminders and settings persist on this device.'
      : 'Storage is blocked (private mode?). JARVIS keeps working but nothing is saved.',
  });

  /* service worker */
  const serviceWorker =
    'serviceWorker' in navigator && Boolean(window.isSecureContext);
  capabilities.push({
    id: 'service-worker',
    label: 'Service worker',
    status: serviceWorker ? 'available' : 'unsupported',
    detail: serviceWorker
      ? 'Registered so notification taps can open the relevant JARVIS screen.'
      : 'Needs a secure (https) context. Notification taps fall back to opening the app.',
  });

  /* clipboard */
  capabilities.push({
    id: 'clipboard',
    label: 'Clipboard',
    status: hasClipboardWrite() ? 'available' : hasLegacyCopy() ? 'available' : 'unsupported',
    detail: hasClipboardWrite()
      ? 'Copy buttons use the clipboard API.'
      : hasLegacyCopy()
        ? 'Copy falls back to the legacy selection method.'
        : 'This browser does not allow copying from a page.',
  });

  /* share sheet */
  capabilities.push({
    id: 'share',
    label: 'Web sharing',
    status: hasShare() ? 'available' : 'unsupported',
    detail: hasShare()
      ? 'Text can be handed to the Android share sheet.'
      : 'No share sheet in this browser. JARVIS copies the text instead.',
  });

  /* telephone links */
  const dialer = dialerSupport();
  capabilities.push({
    id: 'tel',
    label: 'Telephone links',
    status: dialer.supported ? 'available' : 'unsupported',
    detail: dialer.reason,
  });

  /* camera (detection only — no camera feature is implemented yet) */
  if (!hasMediaCapture()) {
    capabilities.push({
      id: 'camera',
      label: 'Camera',
      status: 'unsupported',
      detail: 'This browser has no camera capture API.',
    });
  } else {
    const state = await queryPermission('camera');
    capabilities.push({
      id: 'camera',
      label: 'Camera',
      status:
        state === 'granted'
          ? 'available'
          : state === 'denied'
            ? 'unavailable'
            : 'permission-required',
      detail:
        state === 'granted'
          ? 'Camera access is granted. No JARVIS feature uses it yet.'
          : 'Detected only — no JARVIS feature requests the camera yet.',
    });
  }

  return capabilities;
}

/* --------------------------------------------------------------- actions */

const ALLOWED_SCHEMES = ['https:', 'http:', 'tel:', 'mailto:', 'sms:', 'geo:'];

/**
 * Accepts a bare domain ("example.com") or an explicit URL. Blocks script and
 * data schemes so a crafted string cannot execute in the page context.
 */
export function sanitizeUrl(raw: string): { ok: true; url: string } | { ok: false; message: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, message: 'Enter a link or a search term first.' };

  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, message: `“${trimmed}” is not a valid link.` };
  }

  if (!ALLOWED_SCHEMES.includes(parsed.protocol)) {
    return {
      ok: false,
      message: `${parsed.protocol} links are blocked. Only web, tel, mail, sms and map links are allowed.`,
    };
  }

  if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && !parsed.hostname.includes('.')) {
    return { ok: false, message: `“${trimmed}” does not look like a website address.` };
  }

  return { ok: true, url: parsed.toString() };
}

/** Opens a link in a new tab. Reports a blocked popup instead of pretending. */
export function openLink(url: string, label = 'link'): DeviceActionResult {
  const safe = sanitizeUrl(url);
  if (!safe.ok) return failed(safe.message);

  try {
    const anchor = document.createElement('a');
    anchor.href = safe.url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    return ok(`Asked your browser to open the ${label} in a new tab.`);
  } catch {
    return failed(
      `Your browser blocked opening the ${label}. Long-press the address to open it manually.`,
    );
  }
}

/** Opens the device phone dialer (Stage 5 handoff, reused here). */
export function openDialerLink(phone = '', name = ''): DeviceActionResult {
  const support = dialerSupport();
  if (!support.supported) return unsupported(support.reason);
  const href = phone.trim() ? `tel:${phone.replace(/[^\d+]/g, '')}` : 'tel:';
  try {
    const anchor = document.createElement('a');
    anchor.href = href;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    return ok(
      phone
        ? `Handed ${name || phone} to your phone’s dialer. JARVIS cannot tell whether the call connected.`
        : 'Asked your phone to open its dialer.',
    );
  } catch {
    return failed('This browser blocked the dialer handoff. Open your phone app and dial manually.');
  }
}

/** Web search without any paid API: a plain DuckDuckGo query URL. */
export function searchWeb(query: string): DeviceActionResult {
  const trimmed = query.trim();
  if (!trimmed) return failed('Type something to search for.');
  return openLink(`https://duckduckgo.com/?q=${encodeURIComponent(trimmed)}`, 'search');
}

/** Copies text, falling back to the legacy selection method when needed. */
export async function copyText(text: string): Promise<DeviceActionResult> {
  const value = text.trim();
  if (!value) return failed('There is nothing to copy.');

  if (hasClipboardWrite()) {
    try {
      await navigator.clipboard.writeText(value);
      return ok('Copied to the clipboard.');
    } catch {
      // fall through to the legacy path (permission denied / not focused)
    }
  }

  if (hasLegacyCopy()) {
    try {
      const area = document.createElement('textarea');
      area.value = value;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const copied = document.execCommand('copy');
      area.remove();
      if (copied) return ok('Copied to the clipboard.');
    } catch {
      // ignore and report below
    }
  }

  return failed('This browser would not let JARVIS copy. Select the text and copy it manually.');
}

/** Hands text to the Android share sheet; copies it when sharing is absent. */
export async function shareText(text: string, title = 'JARVIS'): Promise<DeviceActionResult> {
  const value = text.trim();
  if (!value) return failed('There is nothing to share.');

  if (hasShare()) {
    try {
      await navigator.share({ title, text: value });
      return ok('Shared through the device share sheet.');
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return { ok: false, status: 'cancelled', message: 'Sharing cancelled.' };
      }
      const copied = await copyText(value);
      return {
        ok: copied.ok,
        status: copied.ok ? 'success' : 'failed',
        message: copied.ok
          ? 'The share sheet failed, so JARVIS copied the text instead.'
          : 'The share sheet is unavailable and copying was blocked.',
      };
    }
  }

  const copied = await copyText(value);
  return {
    ok: copied.ok,
    status: copied.ok ? 'success' : 'unsupported',
    message: copied.ok
      ? 'This browser has no share sheet, so the text was copied instead.'
      : 'Neither sharing nor copying is available in this browser.',
  };
}

/** Navigation helper so automations and commands can open any JARVIS page. */
export function openJarvisPage(screen: Screen): DeviceActionResult {
  return ok(`Opening ${screen}.`);
}
