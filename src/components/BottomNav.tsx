import type { ComponentType, SVGProps } from 'react';
import type { Screen } from '../types';
import {
  IconChat,
  IconHome,
  IconNotes,
  IconSettings,
  IconTasks,
} from './Icons';

interface NavTab {
  id: Screen;
  label: string;
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
}

const TABS: NavTab[] = [
  { id: 'home', label: 'Home', Icon: IconHome },
  { id: 'assistant', label: 'Assistant', Icon: IconChat },
  { id: 'notes', label: 'Notes', Icon: IconNotes },
  { id: 'tasks', label: 'Tasks', Icon: IconTasks },
  { id: 'settings', label: 'Settings', Icon: IconSettings },
];

interface BottomNavProps {
  active: Screen;
  onChange: (screen: Screen) => void;
}

/** Fixed, one-hand reachable bottom navigation for the five primary screens. */
export function BottomNav({ active, onChange }: BottomNavProps) {
  return (
    <nav className="bottom-nav" aria-label="Primary">
      {TABS.map(({ id, label, Icon }) => {
        const isActive = active === id;
        return (
          <button
            key={id}
            type="button"
            className="nav-item"
            aria-current={isActive ? 'page' : undefined}
            onClick={() => onChange(id)}
          >
            <span className="nav-icon">
              <Icon width={21} height={21} />
            </span>
            <span className="nav-label">{label}</span>
          </button>
        );
      })}
    </nav>
  );
}
