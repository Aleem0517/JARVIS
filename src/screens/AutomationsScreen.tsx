import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Screen } from '../types';
import {
  BUILDABLE_STEPS,
  cancelRun,
  clearRunHistory,
  loadAutomations,
  loadRuns,
  removeAutomation,
  resumeAutomation,
  startAutomation,
  upsertAutomation,
  type Automation,
  type AutomationRun,
  type AutomationStep,
  type AutomationStepKind,
  type RunStatus,
  type StepStatus,
} from '../lib/automation';
import { uid } from '../lib/storage';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ScreenHead } from '../components/ScreenHead';
import { IconBolt, IconCheck6, IconPlay6, IconTrash6, IconWarn6 } from '../components/Stage6Icons';

interface AutomationsScreenProps {
  onNavigate: (screen: Screen) => void;
}

const RUN_LABEL: Record<RunStatus, string> = {
  running: 'Running',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
  'waiting-confirmation': 'Awaiting confirmation',
};

const RUN_TONE: Record<RunStatus, string> = {
  running: 'warn',
  completed: 'ok',
  failed: 'bad',
  cancelled: 'muted',
  'waiting-confirmation': 'warn',
};

const STEP_TONE: Record<StepStatus, string> = {
  pending: 'muted',
  running: 'warn',
  done: 'ok',
  failed: 'bad',
  skipped: 'muted',
  blocked: 'warn',
};

const PAGE_TARGETS: { id: Screen; label: string }[] = [
  { id: 'notes', label: 'Notes' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'reminders', label: 'Reminders' },
  { id: 'memory', label: 'Memory' },
  { id: 'assistant', label: 'Assistant' },
  { id: 'home', label: 'Home' },
];

export default function AutomationsScreen({ onNavigate }: AutomationsScreenProps) {
  const [automations, setAutomations] = useState<Automation[]>([]);
  const [runs, setRuns] = useState<AutomationRun[]>([]);
  const [run, setRun] = useState<AutomationRun | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<Automation | null>(null);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);

  const [draftName, setDraftName] = useState('');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftSteps, setDraftSteps] = useState<AutomationStep[]>([]);
  const [builderOpen, setBuilderOpen] = useState(false);

  const refresh = useCallback(() => {
    setAutomations(loadAutomations());
    setRuns(loadRuns());
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const activeAutomation = useMemo(
    () => automations.find((item) => item.id === run?.automationId),
    [automations, run],
  );

  const begin = async (automation: Automation) => {
    if (busy || (run && run.status === 'waiting-confirmation')) return;
    setBusy(true);
    setError('');
    try {
      const started = await startAutomation(automation);
      setRun(started);
      refresh();
    } catch {
      setError('That automation could not start. Your saved data was not changed.');
    } finally {
      setBusy(false);
    }
  };

  const decide = async (decision: 'confirm' | 'cancel') => {
    if (!run || !activeAutomation) return;
    setBusy(true);
    try {
      const next =
        decision === 'confirm'
          ? await resumeAutomation(run, activeAutomation, 'confirm')
          : cancelRun(run);
      setRun(next);
      refresh();
    } catch {
      setError('That step could not finish. Nothing further was executed.');
    } finally {
      setBusy(false);
    }
  };

  const addStep = (kind: AutomationStepKind) => {
    const meta = BUILDABLE_STEPS.find((entry) => entry.kind === kind);
    if (!meta) return;
    setDraftSteps((list) => [
      ...list,
      {
        id: `${kind}-${uid().slice(0, 6)}`,
        kind,
        label: meta.label,
        params:
          kind === 'notes-search'
            ? { query: '' }
            : kind === 'open-page'
              ? { screen: 'home' }
              : kind === 'prepare-call'
                ? { contact: '' }
                : undefined,
        requiresConfirmation: kind === 'prepare-call',
      },
    ]);
  };

  const patchStep = (id: string, params: AutomationStep['params']) => {
    setDraftSteps((list) =>
      list.map((entry) => (entry.id === id ? { ...entry, params: { ...entry.params, ...params } } : entry)),
    );
  };

  const saveDraft = () => {
    if (!draftName.trim()) {
      setError('Give the automation a name first.');
      return;
    }
    if (draftSteps.length === 0) {
      setError('Add at least one step.');
      return;
    }
    upsertAutomation({
      name: draftName.trim(),
      description: draftDescription.trim() || 'Custom JARVIS routine.',
      steps: draftSteps,
    });
    setDraftName('');
    setDraftDescription('');
    setDraftSteps([]);
    setBuilderOpen(false);
    setError('');
    refresh();
  };

  return (
    <div className="screen">
      <ScreenHead
        title="Automations"
        subtitle="Multi-step routines built on JARVIS features"
        badge={<span className="pill">{automations.length} routines</span>}
      />

      {error && <p className="notice bad">{error}</p>}

      {run && (
        <section className="card auto-run">
          <div className="card-head">
            <span className="card-title">
              <IconBolt /> {run.name}
            </span>
            <span className={`status-dot ${RUN_TONE[run.status]}`}>{RUN_LABEL[run.status]}</span>
          </div>

          <ul className="run-steps">
            {run.steps.map((step) => (
              <li key={step.stepId} className="step-row">
                <span className={`step-mark ${STEP_TONE[step.status]}`}>
                  {step.status === 'done' ? (
                    <IconCheck6 />
                  ) : step.status === 'failed' || step.status === 'blocked' ? (
                    <IconWarn6 />
                  ) : (
                    <span className="dot" />
                  )}
                </span>
                <div>
                  <span className="cap-label">{step.label}</span>
                  <span className="cap-detail">{step.detail || 'Waiting…'}</span>
                </div>
              </li>
            ))}
          </ul>

          {run.summary && <p className="notice ok">{run.summary}</p>}

          {run.status === 'waiting-confirmation' && (
            <div className="btn-row wrap">
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void decide('confirm')}>
                Confirm step
              </button>
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void decide('cancel')}>
                Cancel run
              </button>
            </div>
          )}

          {run.navigate && run.status !== 'waiting-confirmation' && (
            <button type="button" className="btn btn-ghost" onClick={() => onNavigate(run.navigate as Screen)}>
              Open {run.navigate}
            </button>
          )}

          {run.status !== 'waiting-confirmation' && run.status !== 'running' && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRun(null)}>
              Close result
            </button>
          )}
        </section>
      )}

      <section className="card">
        <div className="card-head">
          <span className="card-title">Routines</span>
        </div>
        <ul className="auto-list">
          {automations.map((automation) => (
            <li key={automation.id} className="auto-row">
              <div className="auto-main">
                <span className="cap-label">{automation.name}</span>
                <span className="cap-detail">{automation.description}</span>
                <span className="auto-meta">
                  {automation.steps.length} step{automation.steps.length === 1 ? '' : 's'} ·{' '}
                  {automation.builtIn ? 'Built in' : 'Custom'}
                </span>
              </div>
              <div className="auto-controls">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={busy}
                  onClick={() => void begin(automation)}
                >
                  <IconPlay6 /> Run
                </button>
                {!automation.builtIn && (
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={`Delete ${automation.name}`}
                    onClick={() => setConfirmDelete(automation)}
                  >
                    <IconTrash6 />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
        <p className="hint">
          Steps read your real notes, tasks, reminders and memories. A call handoff always pauses for
          your confirmation, and nothing is deleted without asking.
        </p>
      </section>

      <section className="card">
        <div className="card-head">
          <span className="card-title">Builder</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setBuilderOpen((open) => !open)}>
            {builderOpen ? 'Hide' : 'New routine'}
          </button>
        </div>

        {builderOpen && (
          <>
            <label className="field">
              <span>Name</span>
              <input
                className="input"
                value={draftName}
                maxLength={60}
                onChange={(event) => setDraftName(event.target.value)}
                placeholder="Morning study plan"
              />
            </label>
            <label className="field">
              <span>Description</span>
              <input
                className="input"
                value={draftDescription}
                maxLength={140}
                onChange={(event) => setDraftDescription(event.target.value)}
                placeholder="What this routine is for"
              />
            </label>

            <div className="field">
              <span>Steps ({draftSteps.length})</span>
              {draftSteps.length === 0 && <p className="hint">No steps yet — add one below.</p>}
              <ol className="draft-steps">
                {draftSteps.map((entry, index) => (
                  <li key={entry.id} className="draft-step">
                    <div className="draft-head">
                      <strong>{index + 1}. {entry.label}</strong>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`Remove step ${index + 1}`}
                        onClick={() => setDraftSteps((list) => list.filter((item) => item.id !== entry.id))}
                      >
                        <IconTrash6 />
                      </button>
                    </div>
                    {entry.kind === 'notes-search' && (
                      <input
                        className="input"
                        value={entry.params?.query ?? ''}
                        placeholder="Word to find in notes"
                        onChange={(event) => patchStep(entry.id, { query: event.target.value })}
                      />
                    )}
                    {entry.kind === 'prepare-call' && (
                      <input
                        className="input"
                        value={entry.params?.contact ?? ''}
                        placeholder="Saved contact name"
                        onChange={(event) => patchStep(entry.id, { contact: event.target.value })}
                      />
                    )}
                    {entry.kind === 'open-page' && (
                      <select
                        className="input"
                        value={entry.params?.screen ?? 'home'}
                        onChange={(event) => patchStep(entry.id, { screen: event.target.value as Screen })}
                      >
                        {PAGE_TARGETS.map((page) => (
                          <option key={page.id} value={page.id}>
                            {page.label}
                          </option>
                        ))}
                      </select>
                    )}
                  </li>
                ))}
              </ol>
            </div>

            <details className="details">
              <summary>Add a step</summary>
              <div className="chip-row">
                {BUILDABLE_STEPS.map((meta) => (
                  <button key={meta.kind} type="button" className="chip" onClick={() => addStep(meta.kind)}>
                    + {meta.label}
                  </button>
                ))}
              </div>
            </details>

            <button type="button" className="btn btn-primary" onClick={saveDraft}>
              Save routine
            </button>
          </>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <span className="card-title">History</span>
          {runs.length > 0 && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmClearHistory(true)}>
              Clear
            </button>
          )}
        </div>
        {runs.length === 0 ? (
          <p className="hint">No runs yet. Executions appear here with each step's result.</p>
        ) : (
          <ul className="history-list">
            {runs.map((entry) => (
              <li key={entry.id} className="history-row">
                <div>
                  <span className="cap-label">{entry.name}</span>
                  <span className="cap-detail">
                    {new Date(entry.startedAt).toLocaleString()} ·{' '}
                    {entry.steps.filter((step) => step.status === 'done').length}/{entry.steps.length} steps
                    done
                    {entry.steps.some((step) => step.status === 'failed') ? ' · a step failed' : ''}
                  </span>
                </div>
                <span className={`status-dot ${RUN_TONE[entry.status]}`}>{RUN_LABEL[entry.status]}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title="Delete automation?"
        message={`“${confirmDelete?.name ?? ''}” will be removed. Built-in routines stay available.`}
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          if (confirmDelete) removeAutomation(confirmDelete.id);
          setConfirmDelete(null);
          refresh();
        }}
        onCancel={() => setConfirmDelete(null)}
      />

      <ConfirmDialog
        open={confirmClearHistory}
        title="Clear automation history?"
        message="The run log will be erased. Your notes, tasks, reminders and memories are untouched."
        confirmLabel="Clear history"
        destructive
        onConfirm={() => {
          clearRunHistory();
          setConfirmClearHistory(false);
          refresh();
        }}
        onCancel={() => setConfirmClearHistory(false)}
      />
    </div>
  );
}
