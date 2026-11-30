import {
  resolveThreadActivityTimestamp,
  toSortableTimestamp,
} from "@t3tools/client-runtime/state/thread-sort";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

export const ACTIVE_DATE_BUCKET_IDS = [
  "today",
  "yesterday",
  "day-2",
  "day-3",
  "last-week",
  "older",
] as const;

export type ActiveDateBucketId = (typeof ACTIVE_DATE_BUCKET_IDS)[number];

export type CustomSidebarShelfId = "pinned" | ActiveDateBucketId;

export type ActiveDateMarker = `date-${ActiveDateBucketId}`;

const ACTIVE_DATE_MARKER_SET: ReadonlySet<string> = new Set(
  ACTIVE_DATE_BUCKET_IDS.map((id): ActiveDateMarker => `date-${id}`),
);

function activeDateMarker(id: ActiveDateBucketId): ActiveDateMarker {
  return `date-${id}`;
}

export function isActiveDateMarker(marker: string): marker is ActiveDateMarker {
  return ACTIVE_DATE_MARKER_SET.has(marker);
}

export const DEFAULT_CUSTOM_SIDEBAR_SHELF_EXPANDED: Readonly<
  Record<CustomSidebarShelfId, boolean>
> = {
  pinned: false,
  today: true,
  yesterday: true,
  "day-2": true,
  "day-3": true,
  "last-week": false,
  older: false,
};

export interface ActiveDateBucketLabels {
  readonly today: string;
  readonly yesterday: string;
  readonly lastWeek: string;
  readonly older: string;
}

export type ActiveDateThreadInput = Pick<
  EnvironmentThreadShell,
  "createdAt" | "updatedAt" | "latestUserMessageAt" | "latestRun" | "unsettledAt"
>;

export interface ActiveDateGroup<T> {
  readonly id: ActiveDateBucketId;
  readonly marker: ActiveDateMarker;
  readonly label: string;
  readonly threads: readonly T[];
}

const MS_PER_DAY = 86_400_000;

export function resolveActiveThreadActivityMs(thread: ActiveDateThreadInput): number {
  const activityIso = resolveThreadActivityTimestamp(thread);
  return Math.max(
    toSortableTimestamp(activityIso ?? undefined) ?? 0,
    toSortableTimestamp(thread.unsettledAt ?? undefined) ?? 0,
    toSortableTimestamp(thread.createdAt) ?? 0,
  );
}

// Uses UTC midnight of local calendar Y/M/D so 23h/25h DST transitions never shift day buckets.
export function localCalendarDayDiff(nowMs: number, timestampMs: number): number {
  const now = new Date(nowMs);
  const target = new Date(timestampMs);
  const nowDayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const targetDayUtc = Date.UTC(target.getFullYear(), target.getMonth(), target.getDate());
  return Math.round((nowDayUtc - targetDayUtc) / MS_PER_DAY);
}

export function classifyActiveDateBucket(nowMs: number, timestampMs: number): ActiveDateBucketId {
  const diff = localCalendarDayDiff(nowMs, timestampMs);
  if (diff <= 0) return "today";
  if (diff === 1) return "yesterday";
  if (diff === 2) return "day-2";
  if (diff === 3) return "day-3";
  if (diff <= 7) return "last-week";
  return "older";
}

export function formatActiveDateBucketLabel(
  bucketId: ActiveDateBucketId,
  options: {
    readonly nowMs: number;
    readonly locale?: string | undefined;
    readonly labels: ActiveDateBucketLabels;
  },
): string {
  switch (bucketId) {
    case "today":
      return options.labels.today;
    case "yesterday":
      return options.labels.yesterday;
    case "day-2":
    case "day-3": {
      const offset = bucketId === "day-2" ? 2 : 3;
      const now = new Date(options.nowMs);
      const dayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
      return new Intl.DateTimeFormat(options.locale || undefined, {
        month: "short",
        day: "numeric",
      }).format(dayDate);
    }
    case "last-week":
      return options.labels.lastWeek;
    case "older":
      return options.labels.older;
  }
}

export function groupActiveThreadsByDate<T extends ActiveDateThreadInput>(
  threads: readonly T[],
  options: {
    readonly nowMs: number;
    readonly locale?: string | undefined;
    readonly labels: ActiveDateBucketLabels;
  },
): readonly ActiveDateGroup<T>[] {
  if (threads.length === 0) return [];
  const entriesByBucket = new Map<
    ActiveDateBucketId,
    Array<{ readonly thread: T; readonly activityMs: number; readonly index: number }>
  >();

  for (let index = 0; index < threads.length; index += 1) {
    const thread = threads[index]!;
    const activityMs = resolveActiveThreadActivityMs(thread);
    const bucketId = classifyActiveDateBucket(options.nowMs, activityMs);
    let list = entriesByBucket.get(bucketId);
    if (list === undefined) {
      list = [];
      entriesByBucket.set(bucketId, list);
    }
    list.push({ thread, activityMs, index });
  }

  const groups: ActiveDateGroup<T>[] = [];
  for (const id of ACTIVE_DATE_BUCKET_IDS) {
    const entries = entriesByBucket.get(id);
    if (!entries || entries.length === 0) continue;
    entries.sort((left, right) => right.activityMs - left.activityMs || left.index - right.index);
    groups.push({
      id,
      marker: activeDateMarker(id),
      label: formatActiveDateBucketLabel(id, options),
      threads: entries.map((entry) => entry.thread),
    });
  }
  return groups;
}
