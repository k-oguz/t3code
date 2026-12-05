import type { ReactNode } from "react";

const STROKE =
  "M2 3.2C25 1.8 60 2.6 98 1.6c1.5 2.4 1 5.4-.5 7C65 9.2 30 8.4 1.5 9.3.4 7 .6 5 2 3.2Z";

export function HighlighterLabel({ children }: { children: ReactNode }) {
  return (
    <span className="relative isolate px-0.5">
      <svg
        aria-hidden
        viewBox="0 0 100 10"
        preserveAspectRatio="none"
        className="absolute inset-x-0 bottom-0.5 -z-10 h-2 w-full"
      >
        {/* Dark themes tint their sidebars (Ocean, Ember, Iris…); a near-opaque deeper amber keeps one honey tone on all of them under white text. */}
        <path className="dark:hidden" fill="var(--color-amber-300)" fillOpacity={0.7} d={STROKE} />
        <path
          className="hidden dark:block"
          fill="var(--color-amber-600)"
          fillOpacity={0.8}
          d={STROKE}
        />
      </svg>
      {children}
    </span>
  );
}
