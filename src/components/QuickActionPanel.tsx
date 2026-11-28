import { useState } from 'react';
import type { ComponentType, SVGProps } from 'react';
import type { Screen } from '../types';
import { openDialer } from '../lib/dialer';
import { usePreferences } from '../lib/preferences';
import { IconChat, IconNotes, IconReminder, IconTasks } from './Icons';
import { IconContact, IconDialer, IconPhone } from './Stage5Icons';
import { IconMic } from './VoiceIcons';

interface QuickActionPanelProps {
  onNavigate: (screen: Screen) => void;
}

interface Action {
  key: string;
  label: string;
  hint: string;
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
  run: () => void;
}

/**
 * MOBILE QUICK ACTIONS (Stage 5)
 * ==============================
 * One-thumb shortcuts. Every button performs a real action: navigation opens the
 * existing screens, and "Open dialer" hands control to the phone's own dialer.
 */
export function QuickActionPanel({ onNavigate }: QuickActionPanelProps) {
  const [notice, setNotice] = useState('');
  // The user's own shortcut list and order (Stage 6 personalisation).
  const { prefs } = usePreferences();

  function openPlainDialer() {
    const result = openDialer('');
    setNotice(result.message);
  }

  const actions: Action[] = [
    {
      key: 'call',
      label: 'Call contact',
      hint: 'Prepare a call',
      Icon: IconPhone,
      run: () => onNavigate('calls'),
    },
    {
      key: 'dialer',
      label: 'Open dialer',
      hint: 'Phone keypad',
      Icon: IconDialer,
      run: openPlainDialer,
    },
    {
      key: 'note',
      label: 'Create note',
      hint: 'Capture a thought',
      Icon: IconNotes,
      run: () => onNavigate('notes'),
    },
    {
      key: 'task',
      label: 'Add task',
      hint: 'Plan the work',
      Icon: IconTasks,
      run: () => onNavigate('tasks'),
    },
    {
      key: 'reminder',
      label: 'Set reminder',
      hint: 'Date and time',
      Icon: IconReminder,
      run: () => onNavigate('reminders'),
    },
    {
      key: 'voice',
      label: 'Voice Mode',
      hint: 'Speak hands-free',
      Icon: IconMic,
      run: () => onNavigate('voice'),
    },
    {
      key: 'assistant',
      label: 'AI Assistant',
      hint: 'Type a command',
      Icon: IconChat,
      run: () => onNavigate('assistant'),
    },
    {
      key: 'contacts',
      label: 'Contacts',
      hint: 'Saved numbers',
      Icon: IconContact,
      run: () => onNavigate('contacts'),
    },
  ];

  const ordered = prefs.quickActions
    .map((id) => actions.find((action) => action.key === id))
    .filter((action): action is Action => Boolean(action));

  return (
    <section className="block" aria-labelledby="quick-panel-title">
      <div className="block-head">
        <h2 className="block-title" id="quick-panel-title">
          Quick actions
        </h2>
        <span className="block-note">One hand</span>
      </div>

      <div className="qa-grid" role="group" aria-label="Mobile quick actions">
        {ordered.map(({ key, label, hint, Icon, run }) => (
          <button
            key={key}
            type="button"
            className="qa-btn"
            onClick={() => {
              setNotice('');
              run();
            }}
          >
            <span className="qa-icon">
              <Icon width={18} height={18} />
            </span>
            <span className="qa-label">{label}</span>
            <span className="qa-hint">{hint}</span>
          </button>
        ))}
      </div>

      {notice && (
        <p className="call-notice" role="status">
          {notice}
        </p>
      )}
    </section>
  );
}
