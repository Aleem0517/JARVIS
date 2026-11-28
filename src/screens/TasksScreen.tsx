import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type { Priority, Task } from '../types';
import { PRIORITIES, PRIORITY_LABEL } from '../types';
import { uid } from '../lib/storage';
import {
  filterTasks,
  formatDueLabel,
  isOverdue,
  sortTasks,
  taskStats,
  useTasks,
} from '../lib/records';
import type { TaskFilter, TaskSort } from '../lib/records';
import { ScreenHead } from '../components/ScreenHead';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { IconCheck, IconPlus, IconTrash } from '../components/Icons';

const FILTERS: { id: TaskFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'open', label: 'Pending' },
  { id: 'done', label: 'Completed' },
  { id: 'today', label: 'Today' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'high', label: 'High priority' },
];

const SORTS: { id: TaskSort; label: string }[] = [
  { id: 'created', label: 'Newest' },
  { id: 'due', label: 'Due date' },
  { id: 'priority', label: 'Priority' },
  { id: 'title', label: 'A–Z' },
];

export default function TasksScreen() {
  const [tasks, setTasks] = useTasks();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [priority, setPriority] = useState<Priority>('medium');
  const [editingId, setEditingId] = useState<string | null>(null);

  const [filter, setFilter] = useState<TaskFilter>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<TaskSort>('created');

  const [pendingDelete, setPendingDelete] = useState<Task | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [status, setStatus] = useState('');

  const stats = useMemo(() => taskStats(tasks), [tasks]);

  const visible = useMemo(
    () => sortTasks(filterTasks(tasks, filter, query), sort),
    [tasks, filter, query, sort],
  );
  const pending = visible.filter((task) => !task.done);
  const completed = visible.filter((task) => task.done);

  function resetForm() {
    setTitle('');
    setDescription('');
    setDueDate('');
    setPriority('medium');
    setEditingId(null);
  }

  function saveTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setStatus('Give the task a title first.');
      return;
    }

    if (editingId) {
      setTasks((previous) =>
        previous.map((task) =>
          task.id === editingId
            ? { ...task, title: cleanTitle, description: description.trim(), dueDate, priority }
            : task,
        ),
      );
      setStatus('Task updated.');
    } else {
      setTasks((previous) => [
        {
          id: uid(),
          title: cleanTitle,
          description: description.trim(),
          dueDate,
          priority,
          done: false,
          createdAt: Date.now(),
          completedAt: null,
        },
        ...previous,
      ]);
      setStatus('Task added.');
    }
    resetForm();
  }

  function beginEdit(task: Task) {
    setEditingId(task.id);
    setTitle(task.title);
    setDescription(task.description);
    setDueDate(task.dueDate);
    setPriority(task.priority);
    setStatus(`Editing “${task.title}”.`);
  }

  function toggleTask(task: Task) {
    const done = !task.done;
    setTasks((previous) =>
      previous.map((item) =>
        item.id === task.id
          ? { ...item, done, completedAt: done ? Date.now() : null }
          : item,
      ),
    );
    setStatus(done ? `Completed “${task.title}”.` : `Reopened “${task.title}”.`);
  }

  function confirmDelete() {
    if (!pendingDelete) return;
    const label = pendingDelete.title;
    setTasks((previous) => previous.filter((task) => task.id !== pendingDelete.id));
    if (editingId === pendingDelete.id) resetForm();
    setPendingDelete(null);
    setStatus(`Deleted “${label}”.`);
  }

  function clearCompleted() {
    const count = stats.done;
    setTasks((previous) => previous.filter((task) => !task.done));
    setConfirmClear(false);
    setStatus(`Cleared ${count} completed ${count === 1 ? 'task' : 'tasks'}.`);
  }

  function renderTask(task: Task) {
    const overdue = isOverdue(task);
    return (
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
          onClick={() => toggleTask(task)}
        >
          <IconCheck width={15} height={15} />
        </button>
        <div className="task-body">
          <p className="task-title">{task.title}</p>
          {task.description !== '' && (
            <p className="task-desc">{task.description}</p>
          )}
          <p className="task-meta">
            <span className={`pill pill--${task.priority}`}>
              {PRIORITY_LABEL[task.priority]}
            </span>
            <span className={overdue ? 'pill pill--overdue' : 'pill'}>
              {overdue ? `Overdue · ${formatDueLabel(task)}` : formatDueLabel(task)}
            </span>
            <span className="item-time">
              Added {new Date(task.createdAt).toLocaleDateString()}
            </span>
          </p>
          <div className="task-actions">
            <button
              type="button"
              className="tool-btn"
              aria-label={`Edit task: ${task.title}`}
              onClick={() => beginEdit(task)}
            >
              Edit
            </button>
            <button
              type="button"
              className="tool-btn"
              aria-label={`${task.done ? 'Reopen' : 'Complete'} task: ${task.title}`}
              onClick={() => toggleTask(task)}
            >
              {task.done ? 'Reopen' : 'Complete'}
            </button>
          </div>
        </div>
        <button
          type="button"
          className="icon-btn icon-btn--danger"
          aria-label={`Delete task: ${task.title}`}
          onClick={() => setPendingDelete(task)}
        >
          <IconTrash width={17} height={17} />
        </button>
      </article>
    );
  }

  return (
    <section className="screen" aria-label="Tasks">
      <ScreenHead
        title="Tasks"
        subtitle="Mission list · stored on this device"
        badge={<span className="count-badge">{stats.pending} pending</span>}
      />

      <form className="form-stack" onSubmit={saveTask}>
        <div className="field">
          <label className="field-label" htmlFor="task-draft">
            {editingId ? 'Edit task' : 'New task'}
          </label>
          <input
            id="task-draft"
            className="input"
            type="text"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Add something to your mission list…"
            maxLength={160}
            enterKeyHint="done"
          />
        </div>

        <div className="field">
          <label className="field-label" htmlFor="task-description">
            Description
          </label>
          <textarea
            id="task-description"
            className="textarea textarea--short"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Optional detail"
            maxLength={400}
            rows={2}
          />
        </div>

        <div className="field-row">
          <div className="field">
            <label className="field-label" htmlFor="task-due">
              Due date
            </label>
            <input
              id="task-due"
              className="input"
              type="date"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="task-priority">
              Priority
            </label>
            <select
              id="task-priority"
              className="input"
              value={priority}
              onChange={(event) => setPriority(event.target.value as Priority)}
            >
              {PRIORITIES.map((item) => (
                <option key={item} value={item}>
                  {PRIORITY_LABEL[item]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="form-actions">
          <span className="char-count">
            {stats.done}/{stats.total} complete
          </span>
          <div className="form-actions-right">
            {editingId && (
              <button type="button" className="btn btn-ghost" onClick={resetForm}>
                Cancel
              </button>
            )}
            <button type="submit" className="btn btn-primary" disabled={!title.trim()}>
              <IconPlus width={18} height={18} />
              {editingId ? 'Save changes' : 'Add Task'}
            </button>
          </div>
        </div>
      </form>

      {tasks.length > 0 && (
        <div className="progress-block">
          <div
            className="progress"
            role="progressbar"
            aria-valuenow={stats.percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Today's task progress"
          >
            <div className="progress-bar" style={{ width: `${stats.percent}%` }} />
          </div>
          <div className="progress-meta">
            <span>
              Today {stats.doneToday} done · {stats.pending} pending
              {stats.overdue > 0 ? ` · ${stats.overdue} overdue` : ''}
            </span>
            {stats.done > 0 && (
              <button
                type="button"
                className="link-btn"
                onClick={() => setConfirmClear(true)}
              >
                Clear completed
              </button>
            )}
          </div>
        </div>
      )}

      <div className="field">
        <label className="field-label" htmlFor="task-search">
          Search tasks
        </label>
        <input
          id="task-search"
          className="input"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search titles and descriptions…"
        />
      </div>

      <div className="chip-row" role="group" aria-label="Filter tasks">
        {FILTERS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            className="chip"
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="tool-row" role="group" aria-label="Sort tasks">
        <span className="tool-label">Sort</span>
        {SORTS.map((option) => (
          <button
            key={option.id}
            type="button"
            className="chip"
            aria-pressed={sort === option.id}
            onClick={() => setSort(option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {status}
      </p>

      {visible.length === 0 ? (
        <div className="empty">
          {tasks.length === 0
            ? 'No tasks yet. Add one above to start your mission list.'
            : 'Nothing matches this filter.'}
        </div>
      ) : (
        <>
          {pending.length > 0 && (
            <section className="block" aria-labelledby="pending-title">
              <div className="block-head">
                <h2 className="block-title" id="pending-title">
                  Pending
                </h2>
                <span className="block-note">{pending.length}</span>
              </div>
              <div className="card-list">{pending.map(renderTask)}</div>
            </section>
          )}
          {completed.length > 0 && (
            <section className="block" aria-labelledby="completed-title">
              <div className="block-head">
                <h2 className="block-title" id="completed-title">
                  Completed
                </h2>
                <span className="block-note">{completed.length}</span>
              </div>
              <div className="card-list">{completed.map(renderTask)}</div>
            </section>
          )}
        </>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete this task?"
        message={`“${pendingDelete?.title ?? ''}” will be removed from this device. This cannot be undone.`}
        confirmLabel="Delete task"
        destructive
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />

      <ConfirmDialog
        open={confirmClear}
        title="Clear completed tasks?"
        message={`${stats.done} completed ${stats.done === 1 ? 'task' : 'tasks'} will be deleted. Pending tasks are kept.`}
        confirmLabel="Clear completed"
        destructive
        onConfirm={clearCompleted}
        onCancel={() => setConfirmClear(false)}
      />
    </section>
  );
}
