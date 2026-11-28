/**
 * VOICE MODE — spoken conversation with JARVIS
 * ============================================
 * Flow: Start Voice Mode → listen → send the recognised speech to the existing
 * Stage 2 AI engine → speak the reply → listen again. Ending the session aborts
 * the microphone immediately and cancels any speech.
 *
 * The screen owns only conversation flow. Recognition and speech live in
 * `lib/speechRecognition` and `lib/speechSynthesis`, and replies come from
 * `lib/aiEngine`, so nothing here duplicates Stage 2 logic.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AiStatus, ChatMessage, Note, Reminder, Screen, Task } from '../types';
import { KEYS, readJSON, uid } from '../lib/storage';
import { loadMemories } from '../lib/memory';
import { parseCommand } from '../lib/commands';
import { runCommand } from '../lib/commandRunner';
import { setPendingCall } from '../lib/dialer';
import {
  loadConversations,
  saveConversations,
  upsertConversation,
} from '../lib/conversations';
import { AiError, describeStatus, fetchAiStatus, generateReply } from '../lib/aiEngine';
import { formatMessageTime } from '../lib/time';
import { useVoicePreferences } from '../lib/voiceSettings';
import { useSpeechRecognition } from '../hooks/useSpeechRecognition';
import { useSpeechSynthesis } from '../hooks/useSpeechSynthesis';
import { Orb } from '../components/Orb';
import { IconChat, IconChevronLeft, IconTrash } from '../components/Icons';
import {
  IconMic,
  IconMicOff,
  IconPause,
  IconPlay,
  IconSpeaker,
  IconSpeakerOff,
  IconStop,
} from '../components/VoiceIcons';

interface VoiceScreenProps {
  onNavigate: (screen: Screen) => void;
}

/** `idle` is honest: it is shown whenever nothing is actually happening. */
type Phase = 'idle' | 'listening' | 'thinking' | 'speaking';

export default function VoiceScreen({ onNavigate }: VoiceScreenProps) {
  const { prefs } = useVoicePreferences();
  const tts = useSpeechSynthesis(prefs);

  const [active, setActive] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [muted, setMuted] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [conversationId, setConversationId] = useState(() => uid());
  const [createdAt, setCreatedAt] = useState(() => Date.now());

  const activeRef = useRef(false);
  const mutedRef = useRef(false);
  const statusRef = useRef<AiStatus | null>(null);
  const messagesRef = useRef<ChatMessage[]>([]);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const beginListeningRef = useRef<() => void>(() => undefined);
  const utteranceRef = useRef<(text: string) => void>(() => undefined);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  useEffect(() => {
    let cancelled = false;
    void fetchAiStatus().then((next) => {
      if (!cancelled) setStatus(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const recognition = useSpeechRecognition({
    onFinal: (text) => utteranceRef.current(text),
  });

  // Restarting the microphone after each spoken reply keeps the conversation
  // hands-free; the ref avoids a circular dependency with `handleUtterance`.
  useEffect(() => {
    beginListeningRef.current = () => recognition.start();
  }, [recognition.start]);

  // Only report listening once the browser has actually opened the microphone.
  useEffect(() => {
    if (!recognition.listening) return;
    setPhase((current) =>
      current === 'thinking' || current === 'speaking' ? current : 'listening',
    );
  }, [recognition.listening]);

  useEffect(() => {
    const node = transcriptRef.current;
    if (!node) return;
    node.scrollTo({ top: node.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  // Leaving the screen must never leave the microphone or the voice running.
  useEffect(
    () => () => {
      tts.stop();
    },
    [tts.stop],
  );

  const buildContext = useCallback(() => {
    const tasks = readJSON<Task[]>(KEYS.tasks, []);
    const memories = loadMemories();
    return {
      notes: readJSON<Note[]>(KEYS.notes, []).length,
      tasks: tasks.length,
      openTasks: tasks.filter((task) => !task.done).length,
      reminders: readJSON<Reminder[]>(KEYS.reminders, []).length,
      memories: memories.length,
    };
  }, []);

  const handleUtterance = useCallback(
    async (spoken: string) => {
      const text = spoken.trim();
      if (!text) return;

      setError('');
      const history = messagesRef.current;
      setMessages((previous) => [
        ...previous,
        { id: uid(), role: 'user', text, at: Date.now() },
      ]);
      setPhase('thinking');

      // Spoken commands execute against the real stores before the AI engine.
      const command = parseCommand(text);
      if (command) {
        const outcome = runCommand(command, { source: 'voice' });
        const callAction =
          outcome.confirm && outcome.confirm.action.kind === 'confirm-call'
            ? outcome.confirm.action
            : null;

        // A call needs the user's confirmation on the Calls screen, so the
        // prepared number is handed over instead of dialling from here.
        if (callAction) {
          setPendingCall({ name: callAction.name, phone: callAction.phone, source: 'voice' });
        }

        setMessages((previous) => [
          ...previous,
          {
            id: uid(),
            role: 'assistant',
            text: outcome.reply,
            at: Date.now(),
            source: 'command',
          },
        ]);

        if (mutedRef.current) {
          setPhase('idle');
          if (callAction) {
            onNavigate('calls');
            return;
          }
          if (activeRef.current) beginListeningRef.current();
          return;
        }

        setPhase('speaking');
        tts.speak(outcome.reply, {
          onEnd: () => {
            setPhase('idle');
            if (callAction) {
              onNavigate('calls');
              return;
            }
            if (activeRef.current) beginListeningRef.current();
          },
        });
        return;
      }

      try {
        const reply = await generateReply({
          input: text,
          history,
          memories: loadMemories(),
          context: buildContext(),
          status: statusRef.current ?? undefined,
        });

        setMessages((previous) => [
          ...previous,
          {
            id: uid(),
            role: 'assistant',
            text: reply.text,
            at: Date.now(),
            source: reply.source,
          },
        ]);

        if (mutedRef.current) {
          setPhase('idle');
          if (activeRef.current) beginListeningRef.current();
          return;
        }

        setPhase('speaking');
        tts.speak(reply.text, {
          onEnd: () => {
            setPhase('idle');
            if (activeRef.current) beginListeningRef.current();
          },
        });
      } catch (caught) {
        const friendly =
          caught instanceof AiError
            ? caught.message
            : 'JARVIS could not reach the AI engine. Please try again.';
        setError(friendly);
        setMessages((previous) => [
          ...previous,
          {
            id: uid(),
            role: 'assistant',
            text: friendly,
            at: Date.now(),
            failed: true,
          },
        ]);
        setPhase('idle');
        if (activeRef.current) beginListeningRef.current();
      }
    },
    [buildContext, tts],
  );

  useEffect(() => {
    utteranceRef.current = (text: string) => {
      void handleUtterance(text);
    };
  }, [handleUtterance]);

  // Keep the spoken conversation in the same local history as typed chats.
  useEffect(() => {
    if (messages.length < 2) return;
    const next = upsertConversation(loadConversations(), {
      id: conversationId,
      title: '',
      createdAt,
      updatedAt: Date.now(),
      messages,
    });
    saveConversations(next);
  }, [messages, conversationId, createdAt]);

  const startVoice = useCallback(() => {
    setError('');
    if (!prefs.voiceModeEnabled) {
      setError(
        'Voice Mode is switched off in Settings. Turn it on there to start a spoken conversation.',
      );
      return;
    }
    if (!recognition.supported) {
      setError(
        'Speech recognition is not supported in this browser. You can still type to JARVIS in the Assistant screen.',
      );
      return;
    }
    if (tts.speaking || tts.paused) tts.stop();
    activeRef.current = true;
    setActive(true);
    setPhase('idle');
    recognition.start();
  }, [prefs.voiceModeEnabled, recognition, tts]);

  const endVoice = useCallback(() => {
    activeRef.current = false;
    setActive(false);
    setPhase('idle');
    recognition.abort();
    tts.stop();
  }, [recognition, tts]);

  const toggleMute = useCallback(() => {
    setMuted((current) => {
      const next = !current;
      mutedRef.current = next;
      if (next) tts.stop();
      return next;
    });
  }, [tts]);

  const clearTranscript = useCallback(() => {
    tts.stop();
    setMessages([]);
    setError('');
    setConversationId(uid());
    setCreatedAt(Date.now());
  }, [tts]);

  const stageState: Phase =
    phase === 'speaking'
      ? 'speaking'
      : phase === 'thinking'
        ? 'thinking'
        : recognition.listening
          ? 'listening'
          : 'idle';

  const phaseLabel = (() => {
    if (phase === 'thinking') return 'Thinking…';
    if (phase === 'speaking') return 'JARVIS is speaking';
    if (recognition.starting) return 'Requesting microphone…';
    if (recognition.listening) return 'Listening…';
    if (active) return 'Microphone idle — tap Start to speak again';
    return 'Voice Mode is off';
  })();

  const hint = (() => {
    if (!recognition.supported) {
      return 'Voice input needs a browser with speech recognition, such as Chrome on Android.';
    }
    if (phase === 'thinking') return 'Processing your request.';
    if (phase === 'speaking') return 'Tap End Voice Mode to stop the microphone and the voice.';
    if (recognition.listening) return 'Speak clearly — your words are sent when you pause.';
    if (active) return 'Tap Start Voice Mode to listen again.';
    return 'Start a spoken conversation. JARVIS listens, answers, and speaks the reply.';
  })();

  return (
    <section className="screen screen--voice" aria-label="Voice mode">
      <header className="chat-head">
        <button
          type="button"
          className="icon-btn"
          aria-label="Back to home"
          onClick={() => {
            endVoice();
            onNavigate('home');
          }}
        >
          <IconChevronLeft width={18} height={18} />
        </button>
        <div className="chat-head-text">
          <h1 className="chat-title">Voice Mode</h1>
          <p className="chat-sub">{describeStatus(status)}</p>
        </div>
        <button
          type="button"
          className={`icon-btn${muted ? ' icon-btn--muted' : ''}`}
          aria-label={muted ? 'Unmute JARVIS' : 'Mute JARVIS'}
          aria-pressed={muted}
          onClick={toggleMute}
        >
          {muted ? (
            <IconSpeakerOff width={18} height={18} />
          ) : (
            <IconSpeaker width={18} height={18} />
          )}
        </button>
      </header>

      <div className={`voice-stage voice-stage--${stageState}`}>
        <div className="voice-orb">
          <Orb active={stageState !== 'idle'} />
          <span className="voice-ring voice-ring--a" aria-hidden="true" />
          <span className="voice-ring voice-ring--b" aria-hidden="true" />
          <div className="voice-waves" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
            <i />
          </div>
        </div>
        <p className="voice-phase" role="status" aria-live="polite">
          {phaseLabel}
        </p>
        <p className="voice-hint">{hint}</p>
        {muted && <p className="voice-muted-tag">Muted — replies are shown as text only</p>}
      </div>

      {!recognition.supported && (
        <p className="notice notice--warn">
          <span>
            This browser cannot record speech. Typing still works — open the
            Assistant chat to continue.
          </span>
        </p>
      )}

      {recognition.error && recognition.error.kind !== 'aborted' && (
        <div className="notice notice--error" role="alert">
          <span>{recognition.error.message}</span>
          <button type="button" className="link-btn" onClick={recognition.clearError}>
            Dismiss
          </button>
        </div>
      )}

      {tts.error && (
        <div className="notice notice--error" role="alert">
          <span>{tts.error}</span>
          <button type="button" className="link-btn" onClick={tts.clearError}>
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="notice notice--error" role="alert">
          <span>{error}</span>
          <button type="button" className="link-btn" onClick={() => setError('')}>
            Dismiss
          </button>
        </div>
      )}

      <div className="voice-controls">
        {!active ? (
          <button
            type="button"
            className="btn btn-primary btn-block voice-start"
            onClick={startVoice}
            disabled={!recognition.supported}
          >
            <IconMic width={19} height={19} />
            Start Voice Mode
          </button>
        ) : (
          <div className="voice-controls-row">
            <button type="button" className="btn btn-danger" onClick={endVoice}>
              <IconMicOff width={18} height={18} />
              End Voice Mode
            </button>
            {(tts.speaking || tts.paused) && (
              <>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={tts.paused ? tts.resume : tts.pause}
                >
                  {tts.paused ? (
                    <IconPlay width={18} height={18} />
                  ) : (
                    <IconPause width={18} height={18} />
                  )}
                  {tts.paused ? 'Resume' : 'Pause'}
                </button>
                <button type="button" className="btn btn-ghost" onClick={tts.stop}>
                  <IconStop width={18} height={18} />
                  Stop
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {messages.length > 0 && (
        <div className="chat-actions">
          <button
            type="button"
            className="chat-action"
            onClick={() => {
              endVoice();
              onNavigate('assistant');
            }}
          >
            <IconChat width={15} height={15} />
            Assistant chat
          </button>
          <button
            type="button"
            className="chat-action chat-action--danger"
            onClick={clearTranscript}
          >
            <IconTrash width={15} height={15} />
            Clear transcript
          </button>
        </div>
      )}

      <div className="voice-transcript" ref={transcriptRef}>
        {messages.length === 0 ? (
          <p className="voice-empty">
            Your spoken conversation will appear here, together with any AI
            responses JARVIS gives.
          </p>
        ) : (
          messages.map((message) => (
            <div
              key={message.id}
              className={`voice-line voice-line--${message.role}${
                message.failed ? ' voice-line--failed' : ''
              }`}
            >
              <span className="voice-line-author">
                {message.role === 'user' ? 'You' : 'JARVIS'}
              </span>
              <p className="voice-line-text">{message.text}</p>
              <span className="voice-line-meta">
                <time dateTime={new Date(message.at).toISOString()}>
                  {formatMessageTime(message.at)}
                </time>
                {message.source === 'demo' && <span className="bubble-tag">demo</span>}
                {message.source === 'command' && (
                  <span className="bubble-tag">on-device</span>
                )}
              </span>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
