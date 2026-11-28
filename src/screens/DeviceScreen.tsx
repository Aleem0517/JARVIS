import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Screen } from '../types';
import {
  CAPABILITY_LABEL,
  copyText,
  detectCapabilities,
  openDialerLink,
  openLink,
  sanitizeUrl,
  searchWeb,
  shareText,
  type Capability,
  type DeviceActionResult,
} from '../lib/device';
import { ScreenHead } from '../components/ScreenHead';
import { IconChip, IconCopy6, IconGlobe, IconShare6 } from '../components/Stage6Icons';

interface DeviceScreenProps {
  onNavigate: (screen: Screen) => void;
}

const TONE: Record<Capability['status'], string> = {
  available: 'ok',
  'permission-required': 'warn',
  unavailable: 'bad',
  unsupported: 'muted',
};

export default function DeviceScreen({ onNavigate }: DeviceScreenProps) {
  const [capabilities, setCapabilities] = useState<Capability[] | null>(null);
  const [scanning, setScanning] = useState(true);
  const [target, setTarget] = useState('');
  const [shareBody, setShareBody] = useState('');
  const [result, setResult] = useState<{ tone: 'ok' | 'bad' | 'warn'; text: string } | null>(null);

  const scan = useCallback(async () => {
    setScanning(true);
    try {
      const found = await detectCapabilities();
      setCapabilities(found);
    } finally {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    void scan();
  }, [scan]);

  const report = useCallback((action: DeviceActionResult) => {
    setResult({
      tone: action.ok ? 'ok' : action.status === 'cancelled' ? 'warn' : 'bad',
      text: action.message,
    });
  }, []);

  const available = useMemo(
    () => (capabilities ?? []).filter((entry) => entry.status === 'available').length,
    [capabilities],
  );

  return (
    <div className="screen">
      <ScreenHead
        title="Device"
        subtitle="What this browser can actually do"
        badge={
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void scan()}>
            {scanning ? 'Scanning…' : 'Rescan'}
          </button>
        }
      />

      <section className="card">
        <div className="card-head">
          <span className="card-title">
            <IconChip /> Capability check
          </span>
          <span className="pill">
            {capabilities ? `${available}/${capabilities.length} available` : 'checking'}
          </span>
        </div>
        <p className="hint">
          Every row below was probed just now. JARVIS never shows a feature as available unless the
          browser confirmed it.
        </p>

        {scanning && !capabilities ? (
          <div className="skeleton-row">Checking this device…</div>
        ) : (
          <ul className="cap-list">
            {(capabilities ?? []).map((capability) => (
              <li key={capability.id} className="cap-row">
                <div className="cap-main">
                  <span className="cap-label">{capability.label}</span>
                  <span className="cap-detail">{capability.detail}</span>
                </div>
                <span className={`status-dot ${TONE[capability.status]}`}>
                  {CAPABILITY_LABEL[capability.status]}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <span className="card-title">
            <IconGlobe /> Android actions
          </span>
        </div>

        <label className="field">
          <span>Website or search</span>
          <input
            className="input"
            value={target}
            onChange={(event) => setTarget(event.target.value)}
            placeholder="example.com or “weather today”"
            autoComplete="off"
            spellCheck={false}
          />
        </label>

        <div className="btn-row wrap">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              const safe = sanitizeUrl(target);
              report(
                safe.ok ? openLink(safe.url, 'website') : { ok: false, status: 'failed', message: safe.message },
              );
            }}
          >
            Open website
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => report(searchWeb(target))}>
            Web search
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => report(openDialerLink())}
          >
            Open dialer
          </button>
        </div>

        <label className="field">
          <span>Text to copy or share</span>
          <textarea
            className="input textarea"
            rows={2}
            value={shareBody}
            onChange={(event) => setShareBody(event.target.value)}
            placeholder="Anything you want to hand to another app"
          />
        </label>

        <div className="btn-row wrap">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => void copyText(shareBody).then(report)}
          >
            <IconCopy6 /> Copy
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => void shareText(shareBody).then(report)}
          >
            <IconShare6 /> Share
          </button>
        </div>

        {result && <p className={`notice ${result.tone}`}>{result.text}</p>}
      </section>

      <section className="card">
        <div className="card-head">
          <span className="card-title">JARVIS pages</span>
        </div>
        <div className="chip-row">
          {(
            [
              ['settings', 'Settings'],
              ['personalisation', 'Personalisation'],
              ['automations', 'Automations'],
              ['data', 'Data'],
              ['voice', 'Voice Mode'],
            ] as [Screen, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className="chip"
              onClick={() => onNavigate(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="hint">
          Browser and Android limits are respected: JARVIS hands work to the native app and reports
          the result instead of pretending the action happened.
        </p>
      </section>
    </div>
  );
}
