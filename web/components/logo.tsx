"use client";

/**
 * Header logo — leaf glyph + brand text.
 *
 * Brand and tagline are configurable so the same component serves both the
 * personal AI OS (Agent-Fig / AI OS) and the public Nanodwarf SaaS
 * (Nanodwarf / UX Research). SaaS pages pass brand="Nanodwarf" explicitly.
 */

type LogoProps = {
  brand?: string;
  tagline?: string;
};

export function Logo({ brand = "Agent-Fig", tagline = "AI OS" }: LogoProps = {}) {
  return (
    <div className="flex items-center gap-3">
      <div className="relative w-8 h-8 flex-shrink-0">
        <div
          className="absolute inset-[-5px] rounded-xl border animate-spin-slow"
          style={{
            borderColor: "var(--accent)",
            borderStyle: "dashed",
            opacity: 0.3,
          }}
        />
        <div
          className="absolute inset-0 rounded-lg overflow-hidden"
          style={{ boxShadow: "0 0 14px var(--glow)" }}
        >
          <div className="absolute inset-0 bg-gradient-to-br from-sky-400 to-indigo-600" />
        </div>
        <span className="absolute inset-0 flex items-center justify-center text-sm leading-none z-10 select-none">
          🌿
        </span>
      </div>
      <div className="flex flex-col leading-none">
        <span
          className="text-sm font-bold tracking-tight"
          style={{ color: "var(--text-primary)" }}
        >
          {brand}
        </span>
        <span
          className="text-[9px] tracking-[0.2em] uppercase mt-0.5 font-medium"
          style={{ color: "var(--text-tertiary)", opacity: 0.7 }}
        >
          {tagline}
        </span>
      </div>
    </div>
  );
}
