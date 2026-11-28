import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { AiStatus, ChatMessage, Note, Reminder, Screen, Task } from '../types';
import {
  AI_ENGINE,
  AiError,
  SUGGESTIONS,
  createWelcomeMessage,
  describeStatus,
  fetchAiStatus,
  generateReply,
} from '../lib/aiEngine';
import type { AssistantContext } from '../lib/aiEngine';
import { parseCommand } from '../lib/commands';
import { confirmAutomation, describeRun, routeMessage } from '../lib/brain';
import type { Automation, AutomationRun } from '../lib/automation';
import { applyClarification, applyConfirm, runCommand } from '../lib/commandRunner';
import type { CommandConfirm, PendingClarification } from '../lib/commandRunner';
import { clearMemories, loadMemories } from '../lib/memory';
import {
  loadConversations,
  removeConversation,
  saveConversations,
  upsertConversation,
} from '../lib/conversations';
import { KEYS, readJSON, uid, writeJSON } from '../lib/storage';
import { formatMessageTime } from '../lib/time';
import { useVoicePreferences } from '../lib/voiceSettings';
import { useSpeechRecognition } from '../hooks/useSpeechRecognition';
import { useSpeechSynthesis } from '../hooks/useSpeechSynthesis';
import { ConfirmDialog } from '../components/ConfirmDialog';
import {
  IconChat,
  IconChevronLeft,
  IconPlus,
  IconRefresh,
  IconSend,
  IconTrash,
} from '../components/Icons';
import {
  IconMic,
  IconPause,
  IconPlay,
  IconSpeaker,
  IconStop,
} from '../components/VoiceIcons';

interface AssistantScreenProps {
  onNavigate: (screen: Screen) => void;
}

type ConfirmKind = 'clear' | 'forget' | null;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export default function AssistantScreen({ onNavigate }: AssistantScreenProps) {
  // Resume the conversation the user last had open, if any.
  const [boot] = useState(() => {
    const activeId = readJSON<string | null>(KEYS.activeConversation, null);
    const active = activeId
      ? loadConversations().find((item) => item.id === activeId)
      : undefined;
    if (active && active.messages.length > 0) {
      return { id: active.id, createdAt: active.createdAt, messages: active.messages };
    }
    return { id: uid(), createdAt: Date.now(), messages: [createWelcomeMessage(uid())] };
  });

  const [messages, setMessages] = useState<ChatMessage[]>(boot.messages);
  const [conversationId, setConversationId] = useState(boot.id);
  const [createdAt, setCreatedAt] = useState(boot.createdAt);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmKind, setConfirmKind] = useState<ConfirmKind>(null);
  const [pendingConfirm, setPendingConfirm] = useState<CommandConfirm | null>(null);
  const [pendingClarify, setPendingClarify] = useState<PendingClarification | null>(null);
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [statusChecking, setStatusChecking] = useState(true);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const lastPrompt = useRef('');
  const copyTimer = useRef<number | null>(null);

  /* ------------------------------------------------------------- voice -- */

  const { prefs: voicePrefs } = useVoicePreferences();
  const tts = useSpeechSynthesis(voicePrefs);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const dictationBase = useRef('');

  // Speech-to-text: recognised words land in the composer so they stay editable.
  const recognition = useSpeechRecognition({
    onTranscript: (live) => {
      const base = dictationBase.current;
      setDraft(base ? `${base} ${live}`.trim() : live);
    },
    onFinal: (text) => {
      const base = dictationBase.current;
      setDraft(base ? `${base} ${text}`.trim() : text);
    },
  });

  // Leaving the assistant must never leave the voice playing.
  useEffect(() => () => tts.stop(), [tts.stop]);

  /* ------------------------------------------------------------ status -- */

  const refreshStatus = useCallback(async () => {
    setStatusChecking(true);
    const next = await fetchAiStatus();
    setStatus(next);
    setStatusChecking(false);
  }, []);

  useEffect(() => {
    void refreshStatus();
    return () => {
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    };
  }, [refreshStatus]);

  /* ------------------------------------------------------- persistence -- */

  useEffect(() => {
    writeJSON(KEYS.activeConversation, conversationId);
  }, [conversationId]);

  useEffect(() => {
    // A conversation holding only the welcome line is not worth listing.
    if (messages.length <= 1) return;
    const next = upsertConversation(loadConversations(), {
      id: conversationId,
      title: '',
      createdAt,
      updatedAt: Date.now(),
      messages,
    });
    saveConversations(next);
  }, [messages, conversationId, createdAt]);

  /* ---------------------------------------------------------- scrolling -- */

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    node.scrollTo({ top: node.scrollHeight, behavior: 'smooth' });
  }, [messages, loading]);

  /* ----------------------------------------------------------- helpers -- */

  const buildContext = useCallback((): AssistantContext => {
    const tasks = readJSON<Task[]>(KEYS.tasks, []);
    return {
      notes: readJSON<Note[]>(KEYS.notes, []).length,
      tasks: tasks.length,
      openTasks: tasks.filter((task) => !task.done).length,
      reminders: readJSON<Reminder[]>(KEYS.reminders, []).length,
      memories: loadMemories().length,
    };
  }, []);

  const pushMessage = useCallback((message: ChatMessage) => {
    setMessages((previous) => [...previous, message]);
  }, []);

  const startNewChat = useCallback(() => {
    setConversationId(uid());
    setCreatedAt(Date.now());
    setMessages([createWelcomeMessage(uid())]);
    setError('');
    setLoading(false);
    lastPrompt.current = '';
  }, []);

  /* -------------------------------------------------------------- send -- */

  const requestReply = useCallback(
    async (prompt: string, history: ChatMessage[]) => {
      setLoading(true);
      setError('');
      try {
        const reply = await generateReply({
          input: prompt,
          history,
          memories: loadMemories(),
          context: buildContext(),
          status: status ?? undefined,
        });
        const replyMessage: ChatMessage = {
          id: uid(),
          role: 'assistant',
          text: reply.text,
          at: Date.now(),
          source: reply.source,
        };
        pushMessage(replyMessage);
        if (voicePrefs.autoSpeak) {
          setSpeakingId(replyMessage.id);
          tts.speak(reply.text, { onEnd: () => setSpeakingId(null) });
        }
      } catch (caught) {
        const friendly =
          caught instanceof AiError
            ? caught.message
            : 'Something went wrong while generating that reply. Please try again.';
        setError(friendly);
        pushMessage({
          id: uid(),
          role: 'assistant',
          text: friendly,
          at: Date.now(),
          failed: true,
        });
      } finally {
        setLoading(false);
      }
    },
    [buildContext, pushMessage, status, tts, voicePrefs.autoSpeak],
  );

  const handleSend = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text || loading) return;

      const history = messages;
      lastPrompt.current = text;
      setDraft('');
      setError('');
      pushMessage({ id: uid(), role: 'user', text, at: Date.now() });

      // Answering a clarification question completes the original request.
      const command = pendingClarify
        ? applyClarification(pendingClarify, text)
        : parseCommand(text);
      if (pendingClarify) setPendingClarify(null);

      if (command) {
        setLoading(true);
        await wait(260);
        const outcome = runCommand(command, { source: 'chat' });
        setLoading(false);

        if (outcome.action === 'new-chat') {
          startNewChat();
          return;
        }

        pushMessage({
          id: uid(),
          role: 'assistant',
          text: outcome.reply,
          at: Date.now(),
          source: 'command',
        });

        if (outcome.clarify) setPendingClarify(outcome.clarify);
        if (outcome.confirm) setPendingConfirm(outcome.confirm);
        if (outcome.action === 'clear-chat') {
          setConfirmKind('clear');
          return;
        }
        if (outcome.action === 'forget-all') {
          setConfirmKind('forget');
          return;
        }
        if (outcome.navigate) {
          const target = outcome.navigate;
          window.setTimeout(() => onNavigate(target), 520);
        }
        return;
      }

      // Stage 6 — automations are matched before the AI engine sees the sentence.
      const routed = routeMessage(text, { source: 'chat', command: null });
      if (routed.run && routed.automation) {
        const { run, automation } = routed;
        pushMessage({
          id: uid(),
          role: 'assistant',
          text: describeRun(run),
          at: Date.now(),
          source: 'command',
        });
        if (run.status === 'waiting-confirmation') {
          setAutomationPending({ run, automation });
        }
        if (run.navigate) {
          const target = run.navigate;
          window.setTimeout(() => onNavigate(target), 520);
        }
        return;
      }

      await requestReply(text, history);
    },
    [loading, messages, onNavigate, pendingClarify, pushMessage, requestReply, startNewChat],
  );

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void handleSend(draft);
  }

  const retryLast = useCallback(async () => {
    const prompt = lastPrompt.current;
    if (!prompt || loading) return;
    const cleaned = messages.filter((message) => !message.failed);
    const history = cleaned.slice(0, -1);
    setMessages(cleaned);
    await requestReply(prompt, history);
  }, [loading, messages, requestReply]);

  /* ------------------------------------------------------------ actions -- */

  /* -------------------------------------------------- Stage 6 automation -- */

  const [automationPending, setAutomationPending] = useState<{
    run: AutomationRun;
    automation: Automation;
  } | null>(null);

  /** Continues or cancels a routine that paused for confirmation in chat. */
  function handleAutomationDecision(decision: 'confirm' | 'cancel') {
    const pending = automationPending;
    if (!pending) return;
    setAutomationPending(null);
    void confirmAutomation(pending.run, pending.automation, decision).then((run) => {
      pushMessage({
        id: uid(),
        role: 'assistant',
        text: describeRun(run),
        at: Date.now(),
        source: 'command',
      });
      if (run.navigate) {
        const target = run.navigate;
        window.setTimeout(() => onNavigate(target), 520);
      }
    });
  }

  function handleCommandConfirm() {
    const pending = pendingConfirm;
    if (!pending) return;
    setPendingConfirm(null);
    const outcome = applyConfirm(pending.action);
    pushMessage({
      id: uid(),
      role: 'assistant',
      text: outcome.reply,
      at: Date.now(),
      source: 'command',
    });
    if (outcome.navigate) {
      const target = outcome.navigate;
      window.setTimeout(() => onNavigate(target), 520);
    }
  }

  function handleClearConfirmed() {
    const next = removeConversation(loadConversations(), conversationId);
    saveConversations(next);
    setConfirmKind(null);
    startNewChat();
  }

  function handleForgetConfirmed() {
    clearMemories();
    setConfirmKind(null);
    pushMessage({
      id: uid(),
      role: 'assistant',
      text: 'All saved memories have been deleted from this device.',
      at: Date.now(),
      source: 'command',
    });
  }

  async function copyMessage(message: ChatMessage) {
    try {
      await navigator.clipboard.writeText(message.text);
      setCopiedId(message.id);
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      setError('Copying is not available in this browser. Press and hold the message instead.');
    }
  }

  const connected = Boolean(status?.connected);
  const statusLabel = describeStatus(status);
  const demoMode = status !== null && !connected;

  function speakMessage(message: ChatMessage) {
    if (speakingId === message.id && (tts.speaking || tts.paused)) {
      tts.stop();
      setSpeakingId(null);
      return;
    }
    setSpeakingId(message.id);
    tts.speak(message.text, { onEnd: () => setSpeakingId(null) });
  }

  function toggleMic() {
    if (recognition.listening || recognition.starting) {
      recognition.stop();
      return;
    }
    dictationBase.current = draft.trim();
    recognition.start();
  }

  return (
    <section className="screen screen--chat" aria-label="AI Assistant">
      <header className="chat-head">
        <button
          type="button"
          className="icon-btn"
          aria-label="Back to home"
          onClick={() => onNavigate('home')}
        >
          <IconChevronLeft width={18} height={18} />
        </button>
        <div className="chat-head-text">
          <h1 className="chat-title">Assistant</h1>
          <p className="chat-sub">{AI_ENGINE.name}</p>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="Chat history"
          onClick={() => onNavigate('history')}
        >
          <IconChat width={18} height={18} />
        </button>
      </header>

      <div className="chat-toolbar">
        <span className={`ai-chip ${connected ? 'ai-chip--on' : 'ai-chip--off'}`}>
          <span className="ai-dot" aria-hidden="true" />
          {statusLabel}
        </span>
        <button
          type="button"
          className="chat-tool"
          aria-label="Check AI connection"
          onClick={() => void refreshStatus()}
          disabled={statusChecking}
        >
          <IconRefresh width={15} height={15} />
        </button>
      </div>

      <div className="chat-actions">
        <button type="button" className="chat-action" onClick={startNewChat}>
          <IconPlus width={15} height={15} />
          New chat
        </button>
        <button
          type="button"
          className="chat-action"
          onClick={() => onNavigate('history')}
        >
          <IconChat width={15} height={15} />
          History
        </button>
        <button
          type="button"
          className="chat-action"
          onClick={() => onNavigate('voice')}
        >
          <IconMic width={15} height={15} />
          Voice mode
        </button>
        <button
          type="button"
          className="chat-action chat-action--danger"
          onClick={() => setConfirmKind('clear')}
        >
          <IconTrash width={15} height={15} />
          Clear chat
        </button>
        {(tts.speaking || tts.paused) && (
          <>
            <button
              type="button"
              className="chat-action"
              onClick={tts.paused ? tts.resume : tts.pause}
            >
              {tts.paused ? (
                <IconPlay width={15} height={15} />
              ) : (
                <IconPause width={15} height={15} />
              )}
              {tts.paused ? 'Resume' : 'Pause'}
            </button>
            <button
              type="button"
              className="chat-action chat-action--danger"
              onClick={() => {
                tts.stop();
                setSpeakingId(null);
              }}
            >
              <IconStop width={15} height={15} />
              Stop speaking
            </button>
          </>
        )}
      </div>

      {demoMode && (
        <p className="demo-note">
          Demo mode: replies come from a local rule engine, not a real AI model.
          Add an AI provider key in the app settings to enable real answers.
        </p>
      )}

      {tts.error && (
        <div className="notice notice--error" role="alert">
          <span>{tts.error}</span>
          <button type="button" className="link-btn" onClick={tts.clearError}>
            Dismiss
          </button>
        </div>
      )}

      {recognition.error && recognition.error.kind !== 'aborted' && (
        <div className="notice notice--error" role="alert">
          <span>{recognition.error.message}</span>
          <button type="button" className="link-btn" onClick={recognition.clearError}>
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="notice notice--error" role="alert">
          <span>{error}</span>
          <button type="button" className="link-btn" onClick={() => void retryLast()}>
            Retry
          </button>
        </div>
      )}

      <div className="chat-scroll" ref={scrollRef}>
        {messages.map((message) => (
          <div
            key={message.id}
            className={`bubble-row bubble-row--${message.role}${
              message.failed ? ' bubble-row--failed' : ''
            }`}
          >
            <span className="bubble-author">
              {message.role === 'user' ? 'You' : 'JARVIS'}
            </span>
            <div className="bubble">{message.text}</div>
            <div className="bubble-meta">
              <time className="bubble-time" dateTime={new Date(message.at).toISOString()}>
                {formatMessageTime(message.at)}
              </time>
              {message.source === 'demo' && <span className="bubble-tag">demo</span>}
              {message.source === 'command' && (
                <span className="bubble-tag">on-device</span>
              )}
              {message.role === 'assistant' && !message.failed && (
                <button
                  type="button"
                  className="bubble-copy"
                  onClick={() => void copyMessage(message)}
                  aria-label={`Copy message: ${message.text.slice(0, 40)}`}
                >
                  {copiedId === message.id ? 'Copied' : 'Copy'}
                </button>
              )}
              {message.role === 'assistant' && !message.failed && tts.supported && (
                <button
                  type="button"
                  className={`bubble-copy bubble-speak${
                    speakingId === message.id && tts.speaking ? ' bubble-speak--active' : ''
                  }`}
                  onClick={() => speakMessage(message)}
                  aria-label={
                    speakingId === message.id && tts.speaking
                      ? 'Stop speaking this response'
                      : 'Speak this response aloud'
                  }
                >
                  {speakingId === message.id && tts.speaking ? (
                    <IconStop width={13} height={13} />
                  ) : (
                    <IconSpeaker width={13} height={13} />
                  )}
                  {speakingId === message.id && tts.speaking ? 'Stop' : 'Speak'}
                </button>
              )}
              {message.failed && (
                <button type="button" className="bubble-copy" onClick={() => void retryLast()}>
                  Retry
                </button>
              )}
            </div>
          </div>
        ))}

        {loading && (
          <>
            <div className="bubble-row bubble-row--assistant">
              <span className="bubble-author">JARVIS</span>
              <div className="bubble bubble--typing" aria-hidden="true">
                <span className="typing">
                  <span />
                  <span />
                  <span />
                </span>
              </div>
            </div>
            <p className="chat-status-line" role="status" aria-live="polite">
              Generating response…
            </p>
          </>
        )}
      </div>

      {messages.length <= 2 && !loading && (
        <div className="chips" role="group" aria-label="Suggested prompts">
          {SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              className="chip"
              onClick={() => void handleSend(suggestion)}
            >
              {suggestion}
            </button>
          ))}
        </div>
      )}

      {recognition.status !== 'idle' && (
        <div className="listen-bar" role="status" aria-live="polite">
          <span className="listen-waves" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
            <i />
          </span>
          <span className="listen-text">
            {recognition.starting ? 'Requesting microphone…' : 'Listening — speak now'}
          </span>
          <button type="button" className="listen-stop" onClick={recognition.stop}>
            Stop listening
          </button>
        </div>
      )}

      {!recognition.supported && (
        <p className="listen-hint">
          Voice input is not available in this browser. Typing works exactly as before.
        </p>
      )}

      <form className="composer" onSubmit={handleSubmit}>
        <div className="composer-field">
          <button
            type="button"
            className={`mic-btn${recognition.listening ? ' mic-btn--live' : ''}`}
            onClick={toggleMic}
            aria-pressed={recognition.listening}
            aria-label={recognition.listening ? 'Stop listening' : 'Start voice input'}
            title={
              recognition.supported
                ? 'Speak instead of typing'
                : 'Voice input is not supported in this browser'
            }
            disabled={!recognition.supported}
          >
            <IconMic width={18} height={18} />
          </button>
          <textarea
            id="chat-input"
            ref={inputRef}
            className="composer-input"
            placeholder="Ask JARVIS anything…"
            rows={1}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                void handleSend(draft);
              }
            }}
          />
        </div>
        <button
          type="submit"
          className="btn btn-primary composer-send"
          aria-label="Send message"
          disabled={loading || draft.trim().length === 0}
        >
          <IconSend width={18} height={18} />
        </button>
      </form>

      <ConfirmDialog
        open={automationPending !== null}
        title={automationPending ? automationPending.automation.name : ''}
        message={
          automationPending?.run.summary ||
          'JARVIS will continue this automation using your saved data.'
        }
        confirmLabel="Continue"
        destructive={false}
        onConfirm={() => handleAutomationDecision('confirm')}
        onCancel={() => handleAutomationDecision('cancel')}
      />

      <ConfirmDialog
        open={pendingConfirm !== null}
        title={pendingConfirm?.title ?? ''}
        message={pendingConfirm?.message ?? ''}
        confirmLabel={pendingConfirm?.confirmLabel}
        destructive={pendingConfirm?.danger !== false}
        onConfirm={handleCommandConfirm}
        onCancel={() => setPendingConfirm(null)}
      />

      <ConfirmDialog
        open={confirmKind === 'clear'}
        title="Clear this conversation?"
        message="Every message in the current conversation will be removed from this device and the conversation will be deleted from your history."
        confirmLabel="Clear conversation"
        destructive
        onConfirm={handleClearConfirmed}
        onCancel={() => setConfirmKind(null)}
      />

      <ConfirmDialog
        open={confirmKind === 'forget'}
        title="Forget all memories?"
        message="JARVIS will delete every saved fact from this device. This cannot be undone."
        confirmLabel="Forget everything"
        destructive
        onConfirm={handleForgetConfirmed}
        onCancel={() => setConfirmKind(null)}
      />
    </section>
  );
}
