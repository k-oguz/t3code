import { type MouseEvent as ReactMouseEvent, type RefObject } from "react";
import { useGT } from "gt-react";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import { useStableCallback } from "../hooks/useStableCallback";
import { readLocalApi } from "../localApi";
import {
  activeDateMarker,
  classifyActiveDateBucket,
  resolveActiveThreadActivityMs,
  type ActiveDateMarker,
} from "./activeDateGroups";
import {
  buildMoveToSectionContextMenuItem,
  buildSectionHeaderContextMenuItems,
  CUSTOM_SECTION_ACTION_MOVE_PREFIX,
  CUSTOM_SECTION_ACTION_NEW,
  CUSTOM_SECTION_ACTION_REMOVE,
  customSectionMarker,
  type CustomSectionMarker,
  type CustomSectionsState,
} from "./customSectionsStore";
import { requestCustomSectionName } from "./CustomSectionNameDialog";
import type { ActiveCustomSectionGroup } from "./useCustomSidebarShelves";

export function resolveDraggedActiveDropBucket(input: {
  readonly enabled: boolean;
  readonly dragActiveKey: string | null;
  readonly dragOccurredAt: string | null;
  readonly draggedThread: EnvironmentThreadShell | undefined;
  readonly customSectionsState: CustomSectionsState;
  readonly customNowMs: number;
  readonly projectThreadActive: (
    thread: EnvironmentThreadShell,
    occurredAt: string,
  ) => EnvironmentThreadShell;
  readonly observedReturnAt?: ((thread: EnvironmentThreadShell) => number | undefined) | undefined;
}): ActiveDateMarker | CustomSectionMarker | null {
  if (!input.enabled || input.dragActiveKey === null || input.dragOccurredAt === null) return null;
  const assignedSectionId = input.customSectionsState.threadSectionByKey[input.dragActiveKey];
  if (
    assignedSectionId !== undefined &&
    input.customSectionsState.sections.some((section) => section.id === assignedSectionId)
  ) {
    return customSectionMarker(assignedSectionId);
  }
  if (input.draggedThread === undefined) return null;
  const projected = input.projectThreadActive(input.draggedThread, input.dragOccurredAt);
  return activeDateMarker(
    classifyActiveDateBucket(
      input.customNowMs,
      resolveActiveThreadActivityMs(projected, input.observedReturnAt),
    ),
  );
}

export function useCustomSectionMenus(input: {
  readonly customSectionsState: CustomSectionsState;
  readonly customSectionActions: {
    readonly createAndAssign: (name: string, threadKeys: readonly string[]) => void;
    readonly assignThreads: (sectionId: string, threadKeys: readonly string[]) => void;
    readonly removeThreads: (threadKeys: readonly string[]) => void;
    readonly renameSection: (sectionId: string, name: string) => void;
    readonly deleteSection: (sectionId: string) => void;
    readonly moveSectionNextTo: (
      sectionId: string,
      targetSectionId: string,
      place: "before" | "after",
    ) => void;
  };
  readonly sectionAutoSettleHolds: {
    readonly releaseThreads: (threadKeys: readonly string[]) => void;
    readonly releaseSection: (sectionId: string) => void;
  };
  readonly threadKeyOf: (thread: EnvironmentThreadShell) => string;
  readonly settledThreadKeysRef: RefObject<ReadonlySet<string>>;
  readonly snoozedThreadKeysRef: RefObject<ReadonlySet<string>>;
  readonly checkThreadOperations: (
    threads: readonly EnvironmentThreadShell[],
    triage?: boolean,
  ) => boolean;
  readonly confirmAndUnpinThread: (
    threadRef: ScopedThreadRef,
  ) => Promise<{ readonly _tag: string }>;
  readonly attemptUnsettle: (threadRef: ScopedThreadRef) => void;
  readonly attemptUnsnooze: (threadRef: ScopedThreadRef) => void;
}) {
  const gt = useGT();
  const {
    customSectionsState,
    customSectionActions,
    sectionAutoSettleHolds,
    threadKeyOf,
    settledThreadKeysRef,
    snoozedThreadKeysRef,
    checkThreadOperations,
    confirmAndUnpinThread,
    attemptUnsettle,
    attemptUnsnooze,
  } = input;

  const buildMoveToSectionMenuItemForKeys = (targetThreadKeys: readonly string[]) => {
    const validIds = new Set(customSectionsState.sections.map((section) => section.id));
    const currentSectionIds = new Set<string>();
    let allInSameSectionId: string | null = null;
    let sameChecked = false;
    for (const key of targetThreadKeys) {
      const assigned = customSectionsState.threadSectionByKey[key];
      const normalized = assigned !== undefined && validIds.has(assigned) ? assigned : null;
      if (normalized !== null) currentSectionIds.add(normalized);
      if (!sameChecked) {
        allInSameSectionId = normalized;
        sameChecked = true;
      } else if (allInSameSectionId !== normalized) {
        allInSameSectionId = null;
      }
    }
    return buildMoveToSectionContextMenuItem({
      sections: customSectionsState.sections,
      currentSectionIds,
      allInSameSectionId,
      labels: {
        moveToSection: gt`Move to section`,
        newSection: gt`New section`,
        removeFromSection: gt`Remove from section`,
      },
    });
  };

  const applyCustomSectionAction = async (
    actionId: string,
    targetThreads: readonly EnvironmentThreadShell[],
  ) => {
    const targetKeys = targetThreads.map(threadKeyOf);
    if (targetKeys.length === 0) return;
    if (actionId === CUSTOM_SECTION_ACTION_REMOVE) {
      sectionAutoSettleHolds.releaseThreads(targetKeys);
      customSectionActions.removeThreads(targetKeys);
      return;
    }

    const isCreate = actionId === CUSTOM_SECTION_ACTION_NEW;
    const targetSectionId = actionId.startsWith(CUSTOM_SECTION_ACTION_MOVE_PREFIX)
      ? actionId.slice(CUSTOM_SECTION_ACTION_MOVE_PREFIX.length)
      : null;
    if (!isCreate && targetSectionId === null) return;

    const parkedThreads = targetThreads.filter((thread) => {
      const key = threadKeyOf(thread);
      return (
        thread.pinnedAt != null ||
        settledThreadKeysRef.current.has(key) ||
        snoozedThreadKeysRef.current.has(key)
      );
    });
    if (parkedThreads.length > 0 && !checkThreadOperations(parkedThreads, true)) {
      return;
    }

    let createdName: string | null = null;
    if (isCreate) {
      createdName = await requestCustomSectionName({ mode: "create" });
      if (!createdName) return;
    }

    // Confirm unpins before assigning so cancelling an unpin confirmation never leaves a hidden assignment.
    const eligibleKeys: string[] = [];
    for (const thread of targetThreads) {
      const ref = scopeThreadRef(thread.environmentId, thread.id);
      const key = threadKeyOf(thread);
      if (thread.pinnedAt != null) {
        const result = await confirmAndUnpinThread(ref);
        if (result._tag !== "Success") continue;
      }
      if (settledThreadKeysRef.current.has(key)) attemptUnsettle(ref);
      if (snoozedThreadKeysRef.current.has(key)) attemptUnsnooze(ref);
      eligibleKeys.push(key);
    }
    if (eligibleKeys.length === 0) return;

    if (createdName !== null) {
      customSectionActions.createAndAssign(createdName, eligibleKeys);
    } else if (targetSectionId !== null) {
      customSectionActions.assignThreads(targetSectionId, eligibleKeys);
    }
  };

  const handleCustomSectionHeaderContextMenu = useStableCallback(
    (section: ActiveCustomSectionGroup, event: ReactMouseEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.stopPropagation();
      const position = { x: event.clientX, y: event.clientY };
      const source =
        event.button === 0 && event.clientX === 0 && event.clientY === 0 ? "keyboard" : "mouse";
      void (async () => {
        const api = readLocalApi();
        if (!api) return;
        const clicked = await settlePromise(() =>
          api.contextMenu.show(
            buildSectionHeaderContextMenuItems({
              index: section.visibleIndex,
              total: section.visibleTotal,
              labels: {
                rename: gt`Rename section`,
                moveUp: gt`Move up`,
                moveDown: gt`Move down`,
                deleteSection: gt`Delete section`,
              },
            }),
            position,
            source,
          ),
        );
        if (clicked._tag === "Failure" || clicked.value === null) return;
        switch (clicked.value) {
          case "rename": {
            const nextName = await requestCustomSectionName({
              mode: "rename",
              initialName: section.name,
            });
            if (nextName) customSectionActions.renameSection(section.id, nextName);
            return;
          }
          case "move-up":
            if (section.prevVisibleId !== null) {
              customSectionActions.moveSectionNextTo(section.id, section.prevVisibleId, "before");
            }
            return;
          case "move-down":
            if (section.nextVisibleId !== null) {
              customSectionActions.moveSectionNextTo(section.id, section.nextVisibleId, "after");
            }
            return;
          case "delete":
            sectionAutoSettleHolds.releaseSection(section.id);
            customSectionActions.deleteSection(section.id);
            return;
        }
      })();
    },
  );

  return {
    buildMoveToSectionMenuItemForKeys,
    applyCustomSectionAction,
    handleCustomSectionHeaderContextMenu,
  };
}
