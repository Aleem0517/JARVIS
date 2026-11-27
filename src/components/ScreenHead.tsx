import type { ReactNode } from 'react';

interface ScreenHeadProps {
  title: string;
  subtitle: string;
  badge?: ReactNode;
  action?: ReactNode;
}

/** Shared screen title block for the Notes, Tasks, Reminders and Settings tabs. */
export function ScreenHead({ title, subtitle, badge, action }: ScreenHeadProps) {
  return (
    <header className="screen-head">
      <div>
        <h1 className="screen-title">{title}</h1>
        <p className="screen-sub">{subtitle}</p>
      </div>
      {badge ?? action ?? null}
    </header>
  );
}
