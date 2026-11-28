/** Voice-specific inline icons — keeps the icon set dependency-free. */
import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement>;

const base = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  focusable: 'false' as const,
};

export function IconMic(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0" />
      <path d="M12 18v3" />
      <path d="M9 21h6" />
    </svg>
  );
}

export function IconMicOff(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M9 9.5V6a3 3 0 0 1 5.6-1.5" />
      <path d="M15 12v-2" />
      <path d="M15 13.5a3 3 0 0 1-4.6 2.6" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 9.9 5.6" />
      <path d="M12 18v3" />
      <path d="M9 21h6" />
      <path d="M4 3l16 18" />
    </svg>
  );
}

export function IconSpeaker(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M4 9.5h3l4.5-3.6v12.2L7 14.5H4z" />
      <path d="M15.5 9a4.5 4.5 0 0 1 0 6" />
      <path d="M18 6.5a8 8 0 0 1 0 11" />
    </svg>
  );
}

export function IconSpeakerOff(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M4 9.5h3l4.5-3.6v12.2L7 14.5H4z" />
      <path d="M15.5 9.5a4 4 0 0 1 0 5" />
      <path d="M4 3l16 18" />
    </svg>
  );
}

export function IconStop(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <rect x="6.5" y="6.5" width="11" height="11" rx="2.5" />
    </svg>
  );
}

export function IconPause(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M9.5 6v12" />
      <path d="M14.5 6v12" />
    </svg>
  );
}

export function IconPlay(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M8 5.5 18 12 8 18.5z" />
    </svg>
  );
}
