import * as Schema from "effect/Schema";
import { useEffect, useRef } from "react";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { parseScopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { useLocalStorage } from "../hooks/useLocalStorage";
import type { CustomSectionsState } from "./customSectionsStore";

const SECTION_AUTO_SETTLE_HOLDS_STORAGE_KEY = "t3code:custom-sidebar-section-auto-settle-holds:v1";
const HeldKeysSchema = Schema.Array(Schema.String);
const NO_HELD_KEYS: readonly string[] = [];

/** Threads in a section that still auto-settle and that this hook has not already turned off. */
export function threadsNeedingAutoSettleHold<
  T extends Pick<EnvironmentThreadShell, "archivedAt" | "autoSettleDisabledAt">,
>(input: {
  readonly state: CustomSectionsState;
  readonly heldKeys: ReadonlySet<string>;
  readonly threadByKey: ReadonlyMap<string, T>;
}): Array<readonly [key: string, thread: T]> {
  const sectionIds = new Set(input.state.sections.map((section) => section.id));
  const result: Array<readonly [string, T]> = [];
  for (const [key, sectionId] of Object.entries(input.state.threadSectionByKey)) {
    if (!sectionIds.has(sectionId) || input.heldKeys.has(key)) continue;
    const thread = input.threadByKey.get(key);
    if (thread && thread.archivedAt === null && thread.autoSettleDisabledAt == null) {
      result.push([key, thread]);
    }
  }
  return result;
}

/**
 * Sections live only in this browser, so the server cannot exempt them from auto-settle the way it
 * exempts pins. Instead, threads placed in a section get the server's per-thread "Never auto-settle",
 * and leaving the section turns it back on, but only for threads this hook turned off.
 */
export function useSectionAutoSettleHolds(input: {
  readonly customSectionsState: CustomSectionsState;
  readonly threadByKey: ReadonlyMap<string, EnvironmentThreadShell>;
  readonly setThreadAutoSettle: (
    threadRef: ScopedThreadRef,
    enabled: boolean,
  ) => Promise<{ readonly _tag: string }>;
}) {
  const { customSectionsState, threadByKey, setThreadAutoSettle } = input;
  const [heldKeys, setHeldKeys] = useLocalStorage(
    SECTION_AUTO_SETTLE_HOLDS_STORAGE_KEY,
    NO_HELD_KEYS,
    HeldKeysSchema,
  );
  // One attempt per thread per session, so an unsupported or offline environment is not retried on every render.
  const attemptedKeysRef = useRef(new Set<string>());

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mirrors local section membership onto the server's auto-settle flag
  useEffect(() => {
    const pending = threadsNeedingAutoSettleHold({
      state: customSectionsState,
      heldKeys: new Set(heldKeys),
      threadByKey,
    }).filter(([key]) => !attemptedKeysRef.current.has(key));
    for (const [key, thread] of pending) {
      attemptedKeysRef.current.add(key);
      void setThreadAutoSettle(scopeThreadRef(thread.environmentId, thread.id), false).then(
        (result) => {
          if (result._tag !== "Success") return;
          setHeldKeys((current) => (current.includes(key) ? current : [...current, key]));
        },
      );
    }
  }, [customSectionsState, heldKeys, threadByKey, setThreadAutoSettle, setHeldKeys]);

  const releaseThreads = (threadKeys: readonly string[]) => {
    const held = new Set(heldKeys);
    const released = threadKeys.filter((key) => held.has(key));
    if (released.length === 0) return;
    const releasedSet = new Set(released);
    setHeldKeys((current) => current.filter((key) => !releasedSet.has(key)));
    for (const key of released) {
      attemptedKeysRef.current.delete(key);
      const thread = threadByKey.get(key);
      if (thread && thread.autoSettleDisabledAt == null) continue;
      const ref = parseScopedThreadKey(key);
      if (ref) void setThreadAutoSettle(ref, true);
    }
  };

  const releaseSection = (sectionId: string) =>
    releaseThreads(
      Object.entries(customSectionsState.threadSectionByKey)
        .filter(([, assigned]) => assigned === sectionId)
        .map(([key]) => key),
    );

  return { releaseThreads, releaseSection };
}
