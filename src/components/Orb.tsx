/**
 * Animated JARVIS core visual. Pure CSS/SVG — no canvas, no dependencies,
 * and it respects prefers-reduced-motion through the global stylesheet.
 */
interface OrbProps {
  /** Optional explicit diameter; CSS controls the default size. */
  size?: number;
  /** Speeds up the sweep while the assistant is composing a reply. */
  active?: boolean;
  className?: string;
}

export function Orb({ size, active = false, className }: OrbProps) {
  return (
    <div
      className={`orb${className ? ` ${className}` : ''}`}
      data-active={active}
      style={size ? { width: size, height: size } : undefined}
      role="img"
      aria-label="JARVIS core visual"
    >
      <div className="orb-halo" aria-hidden="true" />
      <div className="orb-shell" aria-hidden="true">
        <div className="orb-grid" />
        <div className="orb-sweep" />
        <div className="orb-ring orb-ring-a" />
        <div className="orb-ring orb-ring-b" />
        <div className="orb-ring orb-ring-c" />
        <span className="orb-node orb-node-a" />
        <span className="orb-node orb-node-b" />
        <div className="orb-core">
          <span className="orb-glyph">J</span>
        </div>
      </div>
    </div>
  );
}
