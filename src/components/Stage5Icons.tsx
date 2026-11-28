import type { SVGProps } from 'react';

/**
 * Stage 5 icons — calling, contacts, notifications and search.
 * Same visual contract as `components/Icons.tsx`: 24px grid, currentColor
 * stroke, size overridable through props.
 */
type IconProps = SVGProps<SVGSVGElement>;

function base(props: IconProps) {
  return {
    viewBox: '0 0 24 24',
    width: 18,
    height: 18,
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    ...props,
  };
}

export function IconPhone(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M6.6 3.5h2.2l1.5 3.7-1.8 1.3a11 11 0 0 0 5 5l1.3-1.8 3.7 1.5v2.2a2 2 0 0 1-2.2 2A15.5 15.5 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2Z" />
    </svg>
  );
}

export function IconPhoneOff(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M6.6 3.5h2.2l1.5 3.7-1.8 1.3a11 11 0 0 0 5 5l1.3-1.8 3.7 1.5v2.2a2 2 0 0 1-2.2 2 15.5 15.5 0 0 1-6.5-2.3" />
      <path d="M4.5 4.5 19.5 19.5" />
    </svg>
  );
}

export function IconDialer(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="7" cy="6" r="1.6" />
      <circle cx="12" cy="6" r="1.6" />
      <circle cx="17" cy="6" r="1.6" />
      <circle cx="7" cy="11" r="1.6" />
      <circle cx="12" cy="11" r="1.6" />
      <circle cx="17" cy="11" r="1.6" />
      <circle cx="7" cy="16" r="1.6" />
      <circle cx="12" cy="16" r="1.6" />
      <circle cx="17" cy="16" r="1.6" />
      <circle cx="12" cy="20.5" r="1.6" />
    </svg>
  );
}

export function IconContact(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="8.5" r="3.4" />
      <path d="M5 20c.8-3.4 3.6-5.3 7-5.3s6.2 1.9 7 5.3" />
    </svg>
  );
}

export function IconBell(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M6.5 9.5a5.5 5.5 0 0 1 11 0c0 4 1.3 5.4 1.9 6.1.3.4 0 1-.5 1H5.1c-.5 0-.8-.6-.5-1 .6-.7 1.9-2.1 1.9-6.1Z" />
      <path d="M10 19.5a2.2 2.2 0 0 0 4 0" />
    </svg>
  );
}

export function IconBellOff(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M6.5 9.5a5.5 5.5 0 0 1 8.3-4.8" />
      <path d="M17.4 12.3c.2 1.9.9 2.9 1.5 3.5.3.4 0 1-.5 1H8" />
      <path d="M10 19.5a2.2 2.2 0 0 0 4 0" />
      <path d="M4.5 4.5 19.5 19.5" />
    </svg>
  );
}

export function IconSearch(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="10.8" cy="10.8" r="6.3" />
      <path d="m15.4 15.4 4.1 4.1" />
    </svg>
  );
}

export function IconPencil(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M4.5 19.5h3.2l9.6-9.6a2.3 2.3 0 0 0-3.2-3.2l-9.6 9.6v3.2Z" />
      <path d="m13.4 7.4 3.2 3.2" />
    </svg>
  );
}

export function IconWifi(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M3.5 8.6a13 13 0 0 1 17 0" />
      <path d="M6.4 12a9 9 0 0 1 11.2 0" />
      <path d="M9.3 15.4a4.6 4.6 0 0 1 5.4 0" />
      <circle cx="12" cy="19" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}
