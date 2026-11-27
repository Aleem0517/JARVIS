import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { ChatMessage, Note, Reminder, Screen, Task } from '../types';
import {
  AI_ENGINE,
  SUGGESTIONS,
  createWelcomeMessage,
  generateReply,
} from '../lib/aiEngine';
import type { AssistantContext } from '../lib/aiEngine';
import { KEYS, readJSON, uid, usePersistentState } from '../lib/storage';
import { formatMessageTime } from '../lib/time';
import { Orb } from '../components/Orb';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { IconChevronLeft, IconRefresh, IconSend } from '../components/Icons';

interface AssistantScreenProps {
  onNavigate: (screen: Screen) => void;
}

export default function AssistantScreen({ onNavigate }: AssistantScreenProps) {
  const [messages, setMessages] = usePersistentState<ChatMessage[]>(KEYS.chat, () => [
    createWelcomeMessage(uid()),
  ]);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, thinking]);

  function buildContext(): AssistantContext {
    const tasks = readJSON<Task[]>(KEYS.tasks, []);
    return {
      notes: readJSON<Note[]>(KEYS.notes, []).length,
      tasks: tasks.length,
      openTasks: tasks.filter((task) => !task.done).length,
      reminders: readJSON<Reminder[]>(KEYS.reminders, []).length,
    };
  }

  async function submit(raw: string) {
    const text = raw.trim();
    if (!text || busyRef.current) return;

    busyRef.current = true;
    setThinking(true);
    setInput('');
    setMessages((previous) => [
      ...previous,
      { id: uid(), role: 'user', text, at: Date.now() },
    ]);

    try {
      const reply = await generateReply(text, buildContext());
      if (!mountedRef.current) return;
      setMessages((previous) => [
        ...previous,
        {
          id: uid(),
          role: 'assistant',
          text: reply.text,
          at: Date.now(),
        },
      ]);
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setThinking(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit(input);
  }

  function handleReset() {
    setMessages([createWelcomeMessage(uid())]);
    setResetOpen(false);
  }

  const showSuggestions = messages.length <= 1 && !thinking;

  return (
    <section className="screen screen--chat" aria-label="AI assistant">
      <header className="chat-head">
        <button
          type="button"
          className="icon-btn"
          aria-label="Back to home"
          onClick={() => onNavigate('home')}
        >
          <IconChevronLeft width={20} height={20} />
        </button>
        <Orb className="orb--mini" active={thinking} />
        <div className="chat-head-text">
          <h1 className="chat-title">JARVIS</h1>
          <p className="chat-sub">{AI_ENGINE.name} · Stage {AI_ENGINE.stage}</p>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="Clear conversation"
          onClick={() => setResetOpen(true)}
        >
          <IconRefresh width={18} height={18} />
        </button>
      </header>

      <div className="chat-scroll" ref={scrollRef} role="log" aria-live="polite">
        {messages.map((message) => (
          <div
            key={message.id}
            className={`bubble-row bubble-row--${message.role === 'user' ? 'user' : 'assistant'}`}
          >
            <span className="bubble-author">
              {message.role === 'user' ? 'You' : 'JARVIS'}
            </span>
            <div className="bubble">{message.text}</div>
            <span className="bubble-time">{formatMessageTime(message.at)}</span>
          </div>
        ))}

        {thinking && (
          <div className="bubble-row bubble-row--assistant">
            <span className="bubble-author">JARVIS</span>
            <div className="bubble bubble--typing" aria-label="JARVIS is composing">
              <span className="typing" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
            </div>
          </div>
        )}
      </div>

      {showSuggestions && (
        <div className="chips" aria-label="Suggested questions">
          {SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              className="chip"
              onClick={() => void submit(suggestion)}
            >
              {suggestion}
            </button>
          ))}
        </div>
      )}

      <form className="composer" onSubmit={handleSubmit}>
        <div className="composer-field">
          <label className="sr-only" htmlFor="jarvis-input">
            Message JARVIS
          </label>
          <input
            id="jarvis-input"
            className="composer-input"
            type="text"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Ask JARVIS anything…"
            autoComplete="off"
            maxLength={500}
            enterKeyHint="send"
          />
        </div>
        <button
          type="submit"
          className="send-btn"
          aria-label="Send message"
          disabled={!input.trim() || thinking}
        >
          <IconSend width={20} height={20} />
        </button>
      </form>

      <ConfirmDialog
        open={resetOpen}
        title="Clear conversation?"
        message="This removes the chat history stored on this device. Notes, tasks and reminders are not affected."
        confirmLabel="Clear chat"
        destructive
        onConfirm={handleReset}
        onCancel={() => setResetOpen(false)}
      />
    </section>
  );
}
