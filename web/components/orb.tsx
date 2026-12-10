"use client";

/**
 * Shared planetary visuals — used on the AI-OS home page and the SaaS landing.
 *
 *   BackgroundLayer  — three blurred radial-gradient orbs (atmospheric depth)
 *   HeroOrb          — the 148×148 layered planet (atmosphere → ring → sphere
 *                      → clouds → terminator → specular → centered icon)
 *
 * Both rely on CSS custom properties from `globals.css` (`--orb-a`, `--glow`,
 * `--accent`, etc.) — they automatically re-tint with the active theme.
 */

type HeroOrbProps = {
  /** Center icon character. Defaults to the leaf emoji. */
  icon?: string;
  /** Outer size in pixels. */
  size?: number;
};

export function BackgroundLayer() {
  return (
    <div
      className="fixed inset-0 -z-10 overflow-hidden pointer-events-none"
      aria-hidden="true"
    >
      <div
        className="absolute inset-0 transition-colors duration-500"
        style={{ background: "var(--bg-base)" }}
      />
      {/* Primary orb — top left */}
      <div
        className="absolute rounded-full"
        style={{
          top: "-35%",
          left: "-5%",
          width: "75vw",
          height: "75vw",
          background: "radial-gradient(circle, var(--orb-a) 0%, transparent 65%)",
          filter: "blur(55px)",
        }}
      />
      {/* Secondary orb — bottom right */}
      <div
        className="absolute rounded-full"
        style={{
          bottom: "-30%",
          right: "-10%",
          width: "60vw",
          height: "60vw",
          background: "radial-gradient(circle, var(--orb-b) 0%, transparent 65%)",
          filter: "blur(65px)",
        }}
      />
      {/* Tertiary orb — mid left */}
      <div
        className="absolute rounded-full"
        style={{
          top: "30%",
          left: "-20%",
          width: "40vw",
          height: "40vw",
          background: "radial-gradient(circle, var(--orb-c) 0%, transparent 65%)",
          filter: "blur(50px)",
        }}
      />
    </div>
  );
}

export function HeroOrb({ icon = "🌿", size = 148 }: HeroOrbProps = {}) {
  return (
    <div
      className="relative mx-auto mb-8 animate-float"
      style={{ width: size, height: size }}
    >
      {/* Outer atmospheric halo */}
      <div
        className="absolute rounded-full animate-orb-breathe"
        style={{
          inset: "-60%",
          background: "radial-gradient(circle, var(--orb-a) 0%, transparent 58%)",
        }}
      />

      {/* Orbital ring — slow clockwise */}
      <div
        className="absolute inset-[-8%] rounded-full border animate-spin-slow"
        style={{
          borderColor: "var(--accent)",
          borderStyle: "dashed",
          opacity: 0.25,
        }}
      />
      {/* Inner orbital ring — counter-clockwise */}
      <div
        className="absolute inset-[8%] rounded-full border animate-spin-slow-r"
        style={{
          borderColor: "var(--accent-2)",
          opacity: 0.18,
        }}
      />

      {/* Planet sphere */}
      <div
        className="absolute inset-0 rounded-full overflow-hidden"
        style={{
          boxShadow: [
            "0 0 80px var(--glow)",
            "0 20px 60px -20px rgba(0, 0, 0, 0.5)",
            "inset -10px -10px 25px rgba(0, 0, 20, 0.55)",
            "inset 4px 4px 18px rgba(147, 197, 253, 0.35)",
          ].join(", "),
        }}
      >
        {/* Surface gradient — blue/cyan planet */}
        <div className="absolute inset-0 bg-gradient-to-br from-sky-300 via-blue-500 to-indigo-700" />
        {/* Atmosphere shimmer overlay */}
        <div className="absolute inset-0 bg-gradient-to-tl from-transparent via-white/5 to-white/18" />
        {/* Cloud wisps */}
        <div
          className="absolute rounded-full bg-white/10"
          style={{
            top: "22%",
            left: "8%",
            width: "55%",
            height: "18%",
            filter: "blur(10px)",
          }}
        />
        <div
          className="absolute rounded-full bg-white/8"
          style={{
            top: "55%",
            right: "5%",
            width: "35%",
            height: "12%",
            filter: "blur(8px)",
          }}
        />
        {/* Terminator (day/night boundary) */}
        <div className="absolute inset-0 bg-gradient-to-br from-transparent via-transparent to-black/45" />
      </div>

      {/* Specular highlight — upper-left catch light */}
      <div
        className="absolute rounded-full bg-white/55"
        style={{
          top: "13%",
          left: "16%",
          width: "28%",
          height: "20%",
          filter: "blur(6px)",
        }}
      />

      {/* Centered icon */}
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="text-[26px] drop-shadow-[0_2px_10px_rgba(0,0,0,0.65)] select-none">
          {icon}
        </span>
      </div>
    </div>
  );
}
