import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type { Task } from '../types';
import { KEYS, uid, usePersistentState } from '../lib/storage';
import { formatShortStamp } from '../lib/time';
import { ScreenHead } from '../components/ScreenHead';
import { IconCheck, IconPlus, IconTrash } from '../components/Icons';

type Filter = 'all' | 'open' | 'done';

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'open', label: 'Open' },
  { id: 'done', label: 'Done' },
];

export default function TasksScreen() {
  const [tasks, setTasks] = usePersistentState<Task[]>(KEYS.tasks, []);
  const [draft, setDraft] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [status, setStatus] = useState('');

  const doneCount = useMemo(
    () => tasks.filter((task) => task.done).length,
    [tasks],
  );
  const openCount = tasks.length - doneCount;
  const completion = tasks.length === 0 ? 0 : Math.round((doneCount / tasks.length) * 100);

  const visibleTasks = useMemo(() => {
    if (filter === 'open') return tasks.filter((task) => !task.done);
    if (filter === 'done') return tasks.filter((task) => task.done);
    return tasks;
  }, [tasks, filter]);

  function addTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = draft.trim();
    if (!title) return;

    setTasks((previous) => [
      { id: uid(), title, done: false, createdAt: Date.now() },
      ...previous,
    ]);
    setDraft('');
    setStatus('Task added.');
  }

  function toggleTask(id: string) {
    setTasks((previous) =>
      previous.map((task) =>
        task.id === id ? { ...task, done: !task.done } : task,
      ),
    );
  }

  function deleteTask(id: string) {
    setTasks((previous) => previous.filter((task) => task.id !== id));
    setStatus('Task deleted.');
  }

  function clearCompleted() {
    setTasks((previous) => previous.filter((task) => !task.done));
    setStatus('Completed tasks cleared.');
  }

  return (
    <section className="screen" aria-label="Tasks">
      <ScreenHead
        title="Tasks"
        subtitle="Mission list · stored on this device"
        badge={
          <span className="count-badge">
            {openCount} open
          </span>
        }
      />

      <form className="form-stack" onSubmit={addTask}>
        <div className="field">
          <label className="field-label" htmlFor="task-draft">
            New task
          </label>
          <input
            id="task-draft"
            className="input"
            type="text"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Add something to your mission list…"
            maxLength={160}
            enterKeyHint="done"
          />
        </div>
        <div className="form-actions">
          <span className="char-count">
            {doneCount}/{tasks.length} complete
          </span>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={!draft.trim()}
          >
            <IconPlus width={18} height={18} />
            Add Task
          </button>
        </div>
      </form>

      {tasks.length > 0 && (
        <div className="progress-block">
          <div
            className="progress"
            role="progressbar"
            aria-valuenow={completion}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Task completion"
          >
            <div className="progress-bar" style={{ width: `${completion}%` }} />
          </div>
          <div className="progress-meta">
            <span>{completion}% complete</span>
            {doneCount > 0 && (
              <button
                type="button"
                className="link-btn"
                onClick={clearCompleted}
              >
                Clear completed
              </button>
            )}
          </div>
        </div>
      )}

      <div className="filters" role="group" aria-label="Filter tasks">
        {FILTERS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            className="filter-btn"
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {status}
      </p>

      {visibleTasks.length === 0 ? (
        <div className="empty">
          {tasks.length === 0
            ? 'No tasks yet. Add one above to start your mission list.'
            : 'Nothing matches this filter.'}
        </div>
      ) : (
        <div className="card-list">
          {visibleTasks.map((task) => (
            <article
              className={`task-item${task.done ? ' task-item--done' : ''}`}
              key={task.id}
            >
              <button
                type="button"
                className="task-check"
                role="checkbox"
                aria-checked={task.done}
                aria-label={`Mark "${task.title}" as ${task.done ? 'incomplete' : 'complete'}`}
                onClick={() => toggleTask(task.id)}
              >
                <IconCheck width={15} height={15} />
              </button>
              <div className="task-body">
                <p className="task-title">{task.title}</p>
                <p className="task-meta">
                  {task.done ? 'Completed' : 'Open'} · {formatShortStamp(task.createdAt)}
                </p>
              </div>
              <button
                type="button"
                className="icon-btn icon-btn--danger"
                aria-label={`Delete task: ${task.title}`}
                onClick={() => deleteTask(task.id)}
              >
                <IconTrash width={17} height={17} />
              </button>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
