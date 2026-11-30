import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { useLocalStorage } from "../hooks/useLocalStorage";
import {
  ACTIVE_DATE_BUCKET_IDS,
  DEFAULT_CUSTOM_SIDEBAR_SHELF_EXPANDED,
  groupActiveThreadsByDate,
  parseNowMinuteMs,
  type ActiveDateBucketId,
  type ActiveDateGroup,
  type CustomSidebarShelfId,
} from "./activeDateGroups";

const CUSTOM_SIDEBAR_SHELVES_STORAGE_KEY = "t3code:custom-sidebar-shelves:v1";
const CustomSidebarShelvesSchema = Schema.Record(Schema.String, Schema.Boolean);
const EMPTY_SHELF_OVERRIDES: Readonly<Record<string, boolean>> = {};

const ALL_SHELF_IDS: readonly CustomSidebarShelfId[] = ["pinned", ...ACTIVE_DATE_BUCKET_IDS];

export interface ActiveDateShelfGroup extends ActiveDateGroup<EnvironmentThreadShell> {
  readonly expanded: boolean;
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

  const activeDateGroups: readonly ActiveDateShelfGroup[] = enabled
    ? groupActiveThreadsByDate(activeThreads, {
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
  const activeDateParentByThreadKey = new Map<string, string>();
  for (const group of activeDateGroups) {
    for (const thread of group.visibleThreads) {
      activeDateParentByThreadKey.set(threadKeyOf(thread), `shelf:${group.marker}`);
    }
  }
  const visibleActiveThreads = enabled
    ? activeDateGroups.flatMap((group) => group.visibleThreads)
    : activeThreads;

  return {
    nowMs,
    pinnedShelfExpanded,
    togglePinnedShelf: () => shelves.toggleShelf("pinned"),
    toggleActiveDateGroup: (id: ActiveDateBucketId) => shelves.toggleShelf(id),
    expandCustomShelf: shelves.expandShelf,
    customShelfExpansionKey: shelves.expansionKey,
    visiblePinnedThreads,
    visibleActiveThreads,
    activeDateGroups,
    activeDateGroupByMarker,
    activeDateParentByThreadKey,
  };
}
