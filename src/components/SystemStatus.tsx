import { useEffect, useState } from 'react';
import type { AiStatus } from '../types';
import { describeStatus, fetchAiStatus } from '../lib/aiEngine';
import { isStorageAvailable } from '../lib/storage';
import { dialerSupport } from '../lib/dialer';
import {
  notificationPermission,
  notificationsSupported,
  permissionLabel,
} from '../lib/notifications';
import { speechRecognitionSupported } from '../lib/speechRecognition';
import { speechSynthesisSupported } from '../lib/speechSynthesis';
import { IconBell, IconPhone, IconWifi } from './Stage5Icons';

type Tone = 'ok' | 'warn' | 'off';

interface StatusRowProps {
  label: string;
  value: string;
  tone: Tone;
  Icon?: typeof IconBell;
}

function StatusRow({ label, value, tone, Icon }: StatusRowProps) {
  return (
    <div className="status-tile">
      <span className={`status-tile-icon status-tile-icon--${tone}`}>
        {Icon ? <Icon width={16} height={16} /> : <span className="dot" aria-hidden="true" />}
      </span>
      <span className="status-tile-copy">
        <span className="status-key">{label}</span>
        <span className="status-tile-value">{value}</span>
      </span>
      <span className={`status-led status-led--${tone}`} aria-hidden="true" />
    </div>
  );
}

/**
 * SYSTEM STATUS (Stage 5)
 * =======================
 * Every row is read from the live browser and server, never hardcoded:
 * AI provider reachability, speech recognition, speech synthesis, notification
 * permission, dialer support, local storage and network state.
 */
export function SystemStatus() {
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);
  const [aiLoading, setAiLoading] = useState(true);
  const [online, setOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  const [permission, setPermission] = useState(() => notificationPermission());

  const recognition = speechRecognitionSupported();
  const synthesis = speechSynthesisSupported();
  const dialer = dialerSupport();
  const storage = isStorageAvailable();
  const notifications = notificationsSupported();

  useEffect(() => {
    let cancelled = false;
    void fetchAiStatus().then((next) => {
      if (cancelled) return;
      setAiStatus(next);
      setAiLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    const refreshPermission = () => setPermission(notificationPermission());
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    window.addEventListener('focus', refreshPermission);
    document.addEventListener('visibilitychange', refreshPermission);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('focus', refreshPermission);
      document.removeEventListener('visibilitychange', refreshPermission);
    };
  }, []);

  const connected = Boolean(aiStatus?.connected);
  const aiValue = aiLoading ? 'Checking provider…' : describeStatus(aiStatus);
  const aiTone: Tone = aiLoading ? 'warn' : connected ? 'ok' : 'warn';

  const permissionTone: Tone = !notifications
    ? 'off'
    : permission === 'granted'
      ? 'ok'
      : permission === 'denied'
        ? 'off'
        : 'warn';

  return (
    <section className="block" aria-labelledby="system-status-title">
      <div className="block-head">
        <h2 className="block-title" id="system-status-title">
          System status
        </h2>
        <span className="block-note">Live</span>
      </div>

      <div className="status-grid">
        <StatusRow
          label="AI engine"
          value={aiValue}
          tone={aiTone}
        />
        <StatusRow
          label="Voice recognition"
          value={recognition ? 'Supported by this browser' : 'Not supported here'}
          tone={recognition ? 'ok' : 'off'}
        />
        <StatusRow
          label="Text to speech"
          value={synthesis ? 'Ready' : 'Not supported here'}
          tone={synthesis ? 'ok' : 'off'}
        />
        <StatusRow
          label="Notifications"
          value={notifications ? permissionLabel(permission) : 'Not supported here'}
          tone={permissionTone}
          Icon={IconBell}
        />
        <StatusRow
          label="Phone dialer"
          value={dialer.supported ? 'Handoff available' : 'No dialer on this browser'}
          tone={dialer.supported ? 'ok' : 'off'}
          Icon={IconPhone}
        />
        <StatusRow
          label="Local storage"
          value={storage ? 'Active on this device' : 'Unavailable — session only'}
          tone={storage ? 'ok' : 'off'}
        />
        <StatusRow
          label="Network"
          value={online ? 'Connected' : 'Offline'}
          tone={online ? 'ok' : 'off'}
          Icon={IconWifi}
        />
      </div>

      <p className="status-caption">
        Notifications are delivered by this browser while JARVIS is open or installed. There is
        no push server, so closed-tab alerts are not guaranteed.
      </p>
    </section>
  );
}
