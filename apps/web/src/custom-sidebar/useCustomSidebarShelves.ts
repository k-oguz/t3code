import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { useLocalStorage } from "../hooks/useLocalStorage";
import {
  ACTIVE_DATE_BUCKET_IDS,
  DEFAULT_CUSTOM_SIDEBAR_SHELF_EXPANDED,
  groupActiveThreadsByDate,
  parseNowMinuteMs,
  resolveActiveThreadActivityMs,
  type ActiveDateBucketId,
  type ActiveDateGroup,
  type CustomSidebarShelfId,
} from "./activeDateGroups";
import {
  customSectionMarker,
  useCustomSectionsStore,
  type CustomSectionMarker,
} from "./customSectionsStore";

const CUSTOM_SIDEBAR_SHELVES_STORAGE_KEY = "t3code:custom-sidebar-shelves:v1";
const CustomSidebarShelvesSchema = Schema.Record(Schema.String, Schema.Boolean);
const EMPTY_SHELF_OVERRIDES: Readonly<Record<string, boolean>> = {};

const ALL_SHELF_IDS: readonly CustomSidebarShelfId[] = ["pinned", ...ACTIVE_DATE_BUCKET_IDS];

export interface ActiveDateShelfGroup extends ActiveDateGroup<EnvironmentThreadShell> {
  readonly expanded: boolean;
  readonly visibleThreads: readonly EnvironmentThreadShell[];
}

export interface ActiveCustomSectionGroup {
  readonly id: string;
  readonly marker: CustomSectionMarker;
  readonly name: string;
  readonly visibleIndex: number;
  readonly visibleTotal: number;
  readonly prevVisibleId: string | null;
  readonly nextVisibleId: string | null;
  readonly expanded: boolean;
  readonly threads: readonly EnvironmentThreadShell[];
  readonly visibleThreads: readonly EnvironmentThreadShell[];
}

function useCustomSidebarShelves() {
  const [stored, setStored] = useLocalStorage(
    CUSTOM_SIDEBAR_SHELVES_STORAGE_KEY,
    EMPTY_SHELF_OVERRIDES,
    CustomSidebarShelvesSchema,
  );

  const isExpanded = (id: CustomSidebarShelfId): boolean =>
    stored[id] ?? DEFAULT_CUSTOM_SIDEBAR_SHELF_EXPANDED[id];

  const toggleShelf = (id: CustomSidebarShelfId) => {
    setStored((current) => ({
      ...current,
      [id]: !(current[id] ?? DEFAULT_CUSTOM_SIDEBAR_SHELF_EXPANDED[id]),
    }));
  };

  const expandShelf = (id: CustomSidebarShelfId) => {
    setStored((current) => {
      if ((current[id] ?? DEFAULT_CUSTOM_SIDEBAR_SHELF_EXPANDED[id]) === true) return current;
      return { ...current, [id]: true };
    });
  };

  const expansionKey = ALL_SHELF_IDS.map((id) => (isExpanded(id) ? "1" : "0")).join("");

  return {
    isExpanded,
    toggleShelf,
    expandShelf,
    expansionKey,
  };
}

export function useCustomActiveShelves(input: {
  readonly enabled: boolean;
  readonly nowMinute: string;
  readonly pinnedThreads: readonly EnvironmentThreadShell[];
  readonly activeThreads: readonly EnvironmentThreadShell[];
  readonly shelfRouteThreadKey: string | null;
  readonly threadKeyOf: (thread: EnvironmentThreadShell) => string;
  readonly observedReturnAt?: ((thread: EnvironmentThreadShell) => number | undefined) | undefined;
}) {
  const gt = useGT();
  const shelves = useCustomSidebarShelves();
  const customSections = useCustomSectionsStore();
  const {
    enabled,
    nowMinute,
    pinnedThreads,
    activeThreads,
    shelfRouteThreadKey,
    threadKeyOf,
    observedReturnAt,
  } = input;

  const routeOnly = (threads: readonly EnvironmentThreadShell[]) => {
    if (shelfRouteThreadKey === null) return [];
    const match = threads.find((thread) => threadKeyOf(thread) === shelfRouteThreadKey);
    return match ? [match] : [];
  };

  const nowMs = parseNowMinuteMs(nowMinute);
  const pinnedShelfExpanded = enabled ? shelves.isExpanded("pinned") : true;
  const visiblePinnedThreads = pinnedShelfExpanded ? pinnedThreads : routeOnly(pinnedThreads);

  const validSectionIds = new Set(customSections.state.sections.map((section) => section.id));
  const threadsBySectionId = new Map<string, EnvironmentThreadShell[]>();
  const dateEligibleActiveThreads: EnvironmentThreadShell[] = [];

  if (enabled) {
    for (const thread of activeThreads) {
      const assignedSectionId = customSections.state.threadSectionByKey[threadKeyOf(thread)];
      if (assignedSectionId !== undefined && validSectionIds.has(assignedSectionId)) {
        const list = threadsBySectionId.get(assignedSectionId);
        if (list) list.push(thread);
        else threadsBySectionId.set(assignedSectionId, [thread]);
      } else {
        dateEligibleActiveThreads.push(thread);
      }
    }
  }

  const activeCustomSections: ActiveCustomSectionGroup[] = [];
  if (enabled) {
    const populated: Array<{
      readonly definition: (typeof customSections.state.sections)[number];
      readonly sortedThreads: readonly EnvironmentThreadShell[];
    }> = [];
    for (const definition of customSections.state.sections) {
      const rawThreads = threadsBySectionId.get(definition.id);
      if (!rawThreads || rawThreads.length === 0) continue;
      const sortedThreads = rawThreads
        .map((thread, rowIndex) => ({
          thread,
          activityMs: resolveActiveThreadActivityMs(thread, observedReturnAt),
          rowIndex,
        }))
        .toSorted(
          (left, right) => right.activityMs - left.activityMs || left.rowIndex - right.rowIndex,
        )
        .map((entry) => entry.thread);
      populated.push({ definition, sortedThreads });
    }
    for (let visibleIndex = 0; visibleIndex < populated.length; visibleIndex += 1) {
      const { definition, sortedThreads } = populated[visibleIndex]!;
      activeCustomSections.push({
        id: definition.id,
        marker: customSectionMarker(definition.id),
        name: definition.name,
        visibleIndex,
        visibleTotal: populated.length,
        prevVisibleId: visibleIndex > 0 ? populated[visibleIndex - 1]!.definition.id : null,
        nextVisibleId:
          visibleIndex < populated.length - 1 ? populated[visibleIndex + 1]!.definition.id : null,
        expanded: definition.expanded,
        threads: sortedThreads,
        visibleThreads: definition.expanded ? sortedThreads : routeOnly(sortedThreads),
      });
    }
  }

  const activeCustomSectionByMarker = new Map(
    activeCustomSections.map((section) => [section.marker, section] as const),
  );

  const activeDateGroups: readonly ActiveDateShelfGroup[] = enabled
    ? groupActiveThreadsByDate(dateEligibleActiveThreads, {
        nowMs,
        labels: {
          today: gt("Today", { $context: "sidebar date group" }),
          yesterday: gt("Yesterday", { $context: "sidebar date group" }),
          lastWeek: gt("Last Week", { $context: "sidebar date group" }),
          older: gt("Older", { $context: "sidebar date group" }),
        },
        observedReturnAt,
      }).map((group) => {
        const expanded = shelves.isExpanded(group.id);
        return {
          ...group,
          expanded,
          visibleThreads: expanded ? group.threads : routeOnly(group.threads),
        };
      })
    : [];

  const activeDateGroupByMarker = new Map(
    activeDateGroups.map((group) => [group.marker, group] as const),
  );
  const activeParentByThreadKey = new Map<string, string>();
  for (const section of activeCustomSections) {
    for (const thread of section.visibleThreads) {
      activeParentByThreadKey.set(threadKeyOf(thread), `shelf:${section.marker}`);
    }
  }
  for (const group of activeDateGroups) {
    for (const thread of group.visibleThreads) {
      activeParentByThreadKey.set(threadKeyOf(thread), `shelf:${group.marker}`);
    }
  }

  const visibleCustomSectionThreads = enabled
    ? activeCustomSections.flatMap((section) => section.visibleThreads)
    : [];
  const visibleDateActiveThreads = enabled
    ? activeDateGroups.flatMap((group) => group.visibleThreads)
    : activeThreads;

  const customSectionExpansionKey = customSections.state.sections
    .map((section) => `${section.id}:${section.expanded ? "1" : "0"}`)
    .join(",");

  return {
    nowMs,
    pinnedShelfExpanded,
    togglePinnedShelf: () => shelves.toggleShelf("pinned"),
    toggleActiveDateGroup: (id: ActiveDateBucketId) => shelves.toggleShelf(id),
    expandCustomShelf: shelves.expandShelf,
    customShelfExpansionKey: `${shelves.expansionKey}|${customSectionExpansionKey}`,
    visiblePinnedThreads,
    visibleCustomSectionThreads,
    visibleDateActiveThreads,
    activeCustomSections,
    activeCustomSectionByMarker,
    activeDateGroups,
    activeDateGroupByMarker,
    activeParentByThreadKey,
    customSectionsState: customSections.state,
    customSectionActions: {
      createAndAssign: customSections.createAndAssign,
      assignThreads: customSections.assignThreads,
      removeThreads: customSections.removeThreads,
      toggleExpanded: customSections.toggleExpanded,
      expandSection: customSections.expandSection,
      renameSection: customSections.renameSection,
      deleteSection: customSections.deleteSection,
      moveSectionNextTo: customSections.moveSectionNextTo,
    },
  };
}
