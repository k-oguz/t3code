import type { ReactNode } from "react";

export function HighlighterLabel({ children }: { children: ReactNode }) {
  return (
    <span className="relative isolate px-0.5">
      <svg
        aria-hidden
        viewBox="0 0 100 10"
        preserveAspectRatio="none"
        className="absolute inset-x-0 bottom-0.5 -z-10 h-2 w-full text-primary/35 dark:text-primary/55"
      >
        <path
          fill="currentColor"
          d="M2 3.2C25 1.8 60 2.6 98 1.6c1.5 2.4 1 5.4-.5 7C65 9.2 30 8.4 1.5 9.3.4 7 .6 5 2 3.2Z"
        />
      </svg>
      {children}
    </span>
  );
}
