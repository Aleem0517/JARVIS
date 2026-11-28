import { useEffect, useMemo, useRef, useState } from 'react';
import type { Screen } from '../types';
import { formatPhone, isValidPhone, loadContacts, sortContacts } from '../lib/contacts';
import {
  clearHandoffs,
  dialerSupport,
  loadHandoffs,
  openDialer,
  takePendingCall,
} from '../lib/dialer';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ScreenHead } from '../components/ScreenHead';
import { IconDialer, IconPhone } from '../components/Stage5Icons';
import { IconTrash } from '../components/Icons';

interface CallsScreenProps {
  onNavigate: (screen: Screen) => void;
}

interface Prepared {
  name: string;
  phone: string;
  source: string;
}

/**
 * CALLS — dialer handoff.
 * A browser cannot place a call, so this screen only prepares a number, asks for
 * confirmation, and then hands it to the phone's own dialer. Every message
 * reflects what actually happened.
 */
export default function CallsScreen({ onNavigate }: CallsScreenProps) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [handoffs, setHandoffs] = useState(() => loadHandoffs());
  const [clearOpen, setClearOpen] = useState(false);
  const claimed = useRef(false);

  const support = useMemo(() => dialerSupport(), []);
  const contacts = useMemo(() => sortContacts(loadContacts()), []);

  // A voice or chat command may have prepared a call before arriving here.
  useEffect(() => {
    if (claimed.current) return;
    claimed.current = true;
    const pending = takePendingCall();
    if (!pending) return;
    setName(pending.name);
    setPhone(pending.phone);
    if (pending.phone && isValidPhone(pending.phone)) {
      setPrepared(pending);
    } else {
      setNotice(
        pending.name
          ? `Choose a number for ${pending.name}, then prepare the call.`
          : 'Add a number, then prepare the call.',
      );
    }
  }, []);

  function requestCall() {
    setError('');
    setNotice('');
    const trimmedName = name.trim();
    const trimmedPhone = phone.trim();

    if (!trimmedPhone) {
      setError('Enter a phone number to prepare the call.');
      return;
    }
    if (!isValidPhone(trimmedPhone)) {
      setError('That number does not look dialable. Use at least 5 digits, with an optional leading +.');
      return;
    }

    setPrepared({ name: trimmedName, phone: trimmedPhone, source: 'manual' });
  }

  function cancelCall() {
    setPrepared(null);
    setNotice('Call cancelled. Nothing was dialled.');
  }

  function confirmCall() {
    const target = prepared;
    setPrepared(null);
    if (!target) return;
    const result = openDialer(target.phone, target.name);
    setNotice(result.message);
    if (result.ok) {
      setHandoffs(loadHandoffs());
      setName('');
      setPhone('');
    }
  }

  function openPlainDialer() {
    const result = openDialer('');
    setNotice(result.message);
    if (result.ok) setHandoffs(loadHandoffs());
  }

  function prepareContact(contactName: string, contactPhone: string) {
    setName(contactName);
    setPhone(formatPhone(contactPhone));
    setPrepared({ name: contactName, phone: contactPhone, source: 'contact' });
  }

  function clearLog() {
    clearHandoffs();
    setHandoffs([]);
    setClearOpen(false);
    setNotice('Dialer handoff log cleared. Your phone’s own call history was never touched.');
  }

  const targetLabel = prepared
    ? `${prepared.name ? `${prepared.name} — ` : ''}${formatPhone(prepared.phone)}`
    : '';

  return (
    <section className="screen" aria-label="Calls">
      <ScreenHead
        title="Calls"
        subtitle="Prepare a call, then hand it to your phone"
        badge={
          <span className={`count-badge${support.supported ? '' : ' count-badge--muted'}`}>
            {support.supported ? 'Dialer ready' : 'No dialer'}
          </span>
        }
      />

      {!support.supported && (
        <p className="banner banner--warn" role="status">
          {support.reason} Nothing is dialled from the browser.
        </p>
      )}

      <section className="block" aria-labelledby="call-form-title">
        <div className="block-head">
          <h2 className="block-title" id="call-form-title">
            New call
          </h2>
          <span className="block-note">Confirmation required</span>
        </div>

        <form
          className="panel call-form"
          onSubmit={(event) => {
            event.preventDefault();
            requestCall();
          }}
        >
          <label className="field-label" htmlFor="call-name">
            Contact name <span className="field-optional">optional</span>
          </label>
          <input
            id="call-name"
            className="input"
            type="text"
            value={name}
            autoComplete="off"
            placeholder="e.g. Alex Morgan"
            onChange={(event) => setName(event.target.value)}
          />

          <label className="field-label" htmlFor="call-number">
            Phone number
          </label>
          <input
            id="call-number"
            className="input"
            type="tel"
            inputMode="tel"
            value={phone}
            autoComplete="off"
            placeholder="e.g. +44 7700 900123"
            onChange={(event) => setPhone(event.target.value)}
          />

          <div className="call-actions">
            <button type="submit" className="btn btn-primary btn-block">
              <IconPhone width={18} height={18} />
              Call
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-block"
              onClick={() => {
                setName('');
                setPhone('');
                setError('');
                setNotice('');
              }}
            >
              Cancel
            </button>
          </div>

          <button type="button" className="btn btn-ghost btn-block" onClick={openPlainDialer}>
            <IconDialer width={18} height={18} />
            Open phone dialer
          </button>

          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
          {notice && (
            <p className="call-notice" role="status">
              {notice}
            </p>
          )}

          <p className="call-fineprint">
            JARVIS cannot place, answer or end calls. The number is handed to your phone’s
            dialer through a <code>tel:</code> link and you complete the call there. Emergency
            numbers are never dialled automatically.
          </p>
        </form>
      </section>

      {contacts.length > 0 && (
        <section className="block" aria-labelledby="call-contacts-title">
          <div className="block-head">
            <h2 className="block-title" id="call-contacts-title">
              Saved contacts
            </h2>
            <button
              type="button"
              className="block-link"
              onClick={() => onNavigate('contacts')}
            >
              Manage
            </button>
          </div>
          <div className="chip-row">
            {contacts.slice(0, 8).map((contact) => (
              <button
                key={contact.id}
                type="button"
                className="chip chip--action"
                onClick={() => prepareContact(contact.name, contact.phone)}
              >
                <IconPhone width={14} height={14} />
                {contact.name}
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="block" aria-labelledby="call-log-title">
        <div className="block-head">
          <h2 className="block-title" id="call-log-title">
            Dialer handoffs
          </h2>
          <span className="block-note">{handoffs.length} logged</span>
        </div>

        {handoffs.length === 0 ? (
          <p className="empty-note">
            No numbers handed to the dialer yet. This log only records handoffs JARVIS
            started — your phone’s real call history stays private.
          </p>
        ) : (
          <>
            <ul className="call-log">
              {handoffs.map((entry) => (
                <li key={entry.id} className="call-log-item">
                  <div className="call-log-copy">
                    <span className="call-log-name">
                      {entry.name || 'Unsaved number'}
                    </span>
                    <span className="call-log-number">{formatPhone(entry.phone)}</span>
                    <span className="call-log-time">
                      {new Date(entry.at).toLocaleString()}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => prepareContact(entry.name, entry.phone)}
                  >
                    <IconPhone width={15} height={15} />
                    Redial
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="btn btn-ghost btn-block"
              onClick={() => setClearOpen(true)}
            >
              <IconTrash width={17} height={17} />
              Clear handoff log
            </button>
          </>
        )}
      </section>

      <ConfirmDialog
        open={prepared !== null}
        title="Prepare this call?"
        message={`${targetLabel}. Your phone’s dialer will open next and you decide whether to place the call.`}
        confirmLabel="Open dialer"
        cancelLabel="Cancel call"
        onConfirm={confirmCall}
        onCancel={cancelCall}
      />

      <ConfirmDialog
        open={clearOpen}
        title="Clear the handoff log?"
        message={`${handoffs.length} ${handoffs.length === 1 ? 'entry' : 'entries'} will be removed from JARVIS. Your phone’s call history is not affected.`}
        confirmLabel="Clear log"
        destructive
        onConfirm={clearLog}
        onCancel={() => setClearOpen(false)}
      />
    </section>
  );
}
