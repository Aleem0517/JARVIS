import { useEffect, useState } from 'react';
import type { Screen } from '../types';
import {
  ACCENTS,
  MAX_CUSTOM_INSTRUCTIONS,
  PERSONALITIES,
  QUICK_ACTION_CATALOGUE,
  usePreferences,
  type QuickActionId,
} from '../lib/preferences';
import { speechSynthesisSupported } from '../lib/speechSynthesis';
import { ScreenHead } from '../components/ScreenHead';
import { IconDown6, IconPlay6, IconSliders, IconUp6 } from '../components/Stage6Icons';

interface PersonalisationScreenProps {
  onNavigate: (screen: Screen) => void;
}

export default function PersonalisationScreen({ onNavigate }: PersonalisationScreenProps) {
  const { prefs, update } = usePreferences();
  const [spoken, setSpoken] = useState('');

  useEffect(() => {
    if (!spoken) return;
    const timer = window.setTimeout(() => setSpoken(''), 2600);
    return () => window.clearTimeout(timer);
  }, [spoken]);

  const testVoice = () => {
    if (!speechSynthesisSupported()) {
      setSpoken('This browser has no speech synthesis.');
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(
      'JARVIS personalisation applied. This is how I will sound.',
    );
    utterance.onend = () => setSpoken('Test voice finished.');
    utterance.onerror = () => setSpoken('The device voice could not play that test.');
    window.speechSynthesis.speak(utterance);
    setSpoken('Speaking a short test line…');
  };

  const toggleAction = (id: QuickActionId) => {
    const active = prefs.quickActions.includes(id);
    if (active && prefs.quickActions.length === 1) {
      setSpoken('Keep at least one shortcut on the dashboard.');
      return;
    }
    update({
      quickActions: active
        ? prefs.quickActions.filter((entry) => entry !== id)
        : [...prefs.quickActions, id],
    });
  };

  const move = (id: QuickActionId, direction: -1 | 1) => {
    const list = [...prefs.quickActions];
    const index = list.indexOf(id);
    const next = index + direction;
    if (index < 0 || next < 0 || next >= list.length) return;
    [list[index], list[next]] = [list[next], list[index]];
    update({ quickActions: list });
  };

  return (
    <div className="screen">
      <ScreenHead
        title="Personalisation"
        subtitle="How JARVIS behaves, sounds and looks"
        badge={<span className="pill">Saved locally</span>}
      />

      <section className="card">
        <div className="card-head">
          <span className="card-title">
            <IconSliders /> Assistant personality
          </span>
        </div>
        <div className="option-grid">
          {PERSONALITIES.map((option) => (
            <button
              key={option.id}
              type="button"
              className={`option-card ${prefs.personality === option.id ? 'active' : ''}`}
              onClick={() => update({ personality: option.id })}
              aria-pressed={prefs.personality === option.id}
            >
              <span className="option-title">{option.label}</span>
              <span className="option-desc">{option.description}</span>
            </button>
          ))}
        </div>

        <label className="field">
          <span>
            Custom instructions{' '}
            <span className="muted">
              ({prefs.customInstructions.length}/{MAX_CUSTOM_INSTRUCTIONS})
            </span>
          </span>
          <textarea
            className="input textarea"
            rows={3}
            maxLength={MAX_CUSTOM_INSTRUCTIONS}
            value={prefs.customInstructions}
            onChange={(event) => update({ customInstructions: event.target.value })}
            placeholder="e.g. Call me Aleem. Keep answers under three sentences."
          />
        </label>
        <p className="hint">
          These instructions are sent with your messages when a real AI provider is connected. The
          demo engine is fixed and ignores them, so demo replies will not change.
        </p>
      </section>

      <section className="card">
        <div className="card-head">
          <span className="card-title">Voice</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={testVoice}>
            <IconPlay6 /> Test voice
          </button>
        </div>
        <p className="hint">
          Voice choice, speed, volume, automatic spoken replies and the Voice Mode switch live in
          Settings, where the live device voice list is read. Open them from here:
        </p>
        <div className="btn-row wrap">
          <button type="button" className="btn btn-ghost" onClick={() => onNavigate('settings')}>
            Open voice settings
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => onNavigate('voice')}>
            Voice Mode
          </button>
        </div>
        {spoken && <p className="notice ok">{spoken}</p>}
      </section>

      <section className="card">
        <div className="card-head">
          <span className="card-title">Visuals</span>
        </div>
        <div className="accent-row">
          {ACCENTS.map((accent) => (
            <button
              key={accent.id}
              type="button"
              className={`accent-swatch ${prefs.accent === accent.id ? 'active' : ''}`}
              onClick={() => update({ accent: accent.id })}
              aria-pressed={prefs.accent === accent.id}
              title={accent.label}
            >
              <span style={{ background: accent.swatch[0] }} />
              <span style={{ background: accent.swatch[1] }} />
              <em>{accent.label}</em>
            </button>
          ))}
        </div>

        <div className="toggle-row">
          <div>
            <span className="toggle-title">Animations</span>
            <span className="toggle-hint">Turn off to reduce motion and save battery.</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={prefs.animations}
            className={`switch ${prefs.animations ? 'on' : ''}`}
            onClick={() => update({ animations: !prefs.animations })}
          >
            <span />
          </button>
        </div>

        <div className="toggle-row">
          <div>
            <span className="toggle-title">Dashboard layout</span>
            <span className="toggle-hint">
              {prefs.dashboardLayout === 'compact'
                ? 'Compact: shortcuts and status only.'
                : 'Full: orb, shortcuts, brief and status.'}
            </span>
          </div>
          <div className="seg">
            {(['full', 'compact'] as const).map((layout) => (
              <button
                key={layout}
                type="button"
                className={`seg-btn ${prefs.dashboardLayout === layout ? 'active' : ''}`}
                onClick={() => update({ dashboardLayout: layout })}
              >
                {layout === 'full' ? 'Full' : 'Compact'}
              </button>
            ))}
          </div>
        </div>

        <p className="hint">The dark theme stays the default; extra themes are in Settings.</p>
      </section>

      <section className="card">
        <div className="card-head">
          <span className="card-title">Dashboard shortcuts</span>
          <span className="pill">{prefs.quickActions.length} on</span>
        </div>
        <p className="hint">
          Add, remove and reorder the quick actions on the Home dashboard. Changes apply
          immediately.
        </p>

        <ul className="shortcut-list">
          {prefs.quickActions.map((id, index) => {
            const meta = QUICK_ACTION_CATALOGUE.find((entry) => entry.id === id);
            if (!meta) return null;
            return (
              <li key={id} className="shortcut-row">
                <div>
                  <span className="cap-label">{meta.label}</span>
                  <span className="cap-detail">{meta.description}</span>
                </div>
                <div className="shortcut-controls">
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={`Move ${meta.label} up`}
                    disabled={index === 0}
                    onClick={() => move(id, -1)}
                  >
                    <IconUp6 />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={`Move ${meta.label} down`}
                    disabled={index === prefs.quickActions.length - 1}
                    onClick={() => move(id, 1)}
                  >
                    <IconDown6 />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => toggleAction(id)}
                  >
                    Remove
                  </button>
                </div>
              </li>
            );
          })}
        </ul>

        <details className="details">
          <summary>Add a shortcut</summary>
          <div className="chip-row">
            {QUICK_ACTION_CATALOGUE.filter((entry) => !prefs.quickActions.includes(entry.id)).map(
              (entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className="chip"
                  onClick={() => toggleAction(entry.id)}
                >
                  + {entry.label}
                </button>
              ),
            )}
          </div>
        </details>
      </section>
    </div>
  );
}
