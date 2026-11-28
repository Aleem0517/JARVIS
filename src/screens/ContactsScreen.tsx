import { useMemo, useState } from 'react';
import type { Contact, Screen } from '../types';
import {
  formatPhone,
  isValidPhone,
  loadContacts,
  removeContact,
  saveContacts,
  searchContacts,
  sortContacts,
  upsertContact,
} from '../lib/contacts';
import { setPendingCall } from '../lib/dialer';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ScreenHead } from '../components/ScreenHead';
import { IconPencil, IconPhone, IconSearch } from '../components/Stage5Icons';
import { IconTrash } from '../components/Icons';

interface ContactsScreenProps {
  onNavigate: (screen: Screen) => void;
}

/**
 * CONTACTS — manually saved names and numbers.
 * The device address book is never read: browsers cannot expose it, and doing so
 * silently would break the privacy promise. Calling a saved contact queues the
 * number for the Calls screen, which asks for confirmation before any handoff.
 */
export default function ContactsScreen({ onNavigate }: ContactsScreenProps) {
  const [contacts, setContacts] = useState<Contact[]>(() => sortContacts(loadContacts()));
  const [query, setQuery] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Contact | null>(null);

  const visible = useMemo(
    () => (query.trim() ? searchContacts(contacts, query) : contacts),
    [contacts, query],
  );

  function resetForm() {
    setName('');
    setPhone('');
    setEditingId(null);
    setError('');
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setNotice('');

    const trimmedName = name.trim();
    const trimmedPhone = phone.trim();

    if (!trimmedName) {
      setError('A contact needs a name.');
      return;
    }
    if (!trimmedPhone) {
      setError('A contact needs a phone number.');
      return;
    }
    if (!isValidPhone(trimmedPhone)) {
      setError('That number does not look dialable. Use at least 5 digits, with an optional leading +.');
      return;
    }

    const next = upsertContact(contacts, {
      id: editingId ?? undefined,
      name: trimmedName,
      phone: trimmedPhone,
    });
    saveContacts(next);
    setContacts(next);
    setNotice(
      editingId
        ? `Updated ${trimmedName}.`
        : `Saved ${trimmedName} — ${formatPhone(trimmedPhone)} on this device.`,
    );
    resetForm();
  }

  function startEdit(contact: Contact) {
    setEditingId(contact.id);
    setName(contact.name);
    setPhone(formatPhone(contact.phone));
    setError('');
    setNotice(`Editing ${contact.name}.`);
  }

  function confirmDelete() {
    const target = deleteTarget;
    setDeleteTarget(null);
    if (!target) return;
    const next = removeContact(contacts, target.id);
    saveContacts(next);
    setContacts(next);
    if (editingId === target.id) resetForm();
    setNotice(`Deleted ${target.name}.`);
  }

  function callContact(contact: Contact) {
    setPendingCall({ name: contact.name, phone: contact.phone, source: 'contact' });
    onNavigate('calls');
  }

  return (
    <section className="screen" aria-label="Contacts">
      <ScreenHead
        title="Contacts"
        subtitle="Saved by you, stored on this device"
        badge={<span className="count-badge">{contacts.length}</span>}
      />

      <section className="block" aria-labelledby="contact-form-title">
        <div className="block-head">
          <h2 className="block-title" id="contact-form-title">
            {editingId ? 'Edit contact' : 'Add contact'}
          </h2>
          {editingId && (
            <button type="button" className="block-link" onClick={resetForm}>
              Cancel edit
            </button>
          )}
        </div>

        <form className="panel call-form" onSubmit={handleSubmit}>
          <label className="field-label" htmlFor="contact-name">
            Name
          </label>
          <input
            id="contact-name"
            className="input"
            type="text"
            value={name}
            autoComplete="off"
            placeholder="e.g. Alex Morgan"
            onChange={(event) => setName(event.target.value)}
          />

          <label className="field-label" htmlFor="contact-phone">
            Phone number
          </label>
          <input
            id="contact-phone"
            className="input"
            type="tel"
            inputMode="tel"
            value={phone}
            autoComplete="off"
            placeholder="e.g. +44 7700 900123"
            onChange={(event) => setPhone(event.target.value)}
          />

          <button type="submit" className="btn btn-primary btn-block">
            {editingId ? 'Save changes' : 'Save contact'}
          </button>

          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
          {notice && !error && (
            <p className="call-notice" role="status">
              {notice}
            </p>
          )}

          <p className="call-fineprint">
            JARVIS never reads your device address book and never calls anyone without your
            confirmation. Saved numbers stay in this browser’s local storage.
          </p>
        </form>
      </section>

      <section className="block" aria-labelledby="contact-list-title">
        <div className="block-head">
          <h2 className="block-title" id="contact-list-title">
            Saved contacts
          </h2>
          <span className="block-note">
            {query.trim() ? `${visible.length} matching` : `${contacts.length} total`}
          </span>
        </div>

        <div className="search-field">
          <IconSearch width={16} height={16} />
          <input
            type="search"
            className="search-input"
            value={query}
            placeholder="Search contacts"
            aria-label="Search contacts"
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>

        {visible.length === 0 ? (
          <p className="empty-note">
            {contacts.length === 0
              ? 'No contacts yet. Add a name and number above, then you can say “Jarvis, call Alex”.'
              : 'No saved contact matches that search.'}
          </p>
        ) : (
          <ul className="contact-list">
            {visible.map((contact) => (
              <li key={contact.id} className="contact-card">
                <div className="contact-avatar" aria-hidden="true">
                  {contact.name.slice(0, 1).toUpperCase()}
                </div>
                <div className="contact-copy">
                  <span className="contact-name">{contact.name}</span>
                  <span className="contact-number">{formatPhone(contact.phone)}</span>
                </div>
                <div className="contact-actions">
                  <button
                    type="button"
                    className="icon-btn icon-btn--accent"
                    aria-label={`Call ${contact.name}`}
                    onClick={() => callContact(contact)}
                  >
                    <IconPhone width={17} height={17} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={`Edit ${contact.name}`}
                    onClick={() => startEdit(contact)}
                  >
                    <IconPencil width={17} height={17} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn icon-btn--danger"
                    aria-label={`Delete ${contact.name}`}
                    onClick={() => setDeleteTarget(contact)}
                  >
                    <IconTrash width={17} height={17} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="footnote">
        <IconPhone width={12} height={12} /> Calls open your phone’s dialer — never the browser
      </p>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete this contact?"
        message={`${deleteTarget?.name ?? 'This contact'} (${deleteTarget ? formatPhone(deleteTarget.phone) : ''}) will be removed from JARVIS on this device.`}
        confirmLabel="Delete contact"
        destructive
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
