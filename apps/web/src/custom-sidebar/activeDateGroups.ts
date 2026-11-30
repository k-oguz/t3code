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

export function activeDateMarker(id: ActiveDateBucketId): ActiveDateMarker {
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
const SHORT_DATE_FORMATTER_CACHE = new Map<string, Intl.DateTimeFormat>();

function resolveHostDateLocale(): string | undefined {
  if (typeof window === "undefined") return undefined;
  const raw = window.desktopBridge?.getSystemLocale()?.trim();
  if (!raw) return undefined;
  try {
    Intl.DateTimeFormat.supportedLocalesOf([raw]);
    return raw;
  } catch {
    return undefined;
  }
}

const HOST_DATE_LOCALE = resolveHostDateLocale();

function getShortDateFormatter(locale: string | undefined): Intl.DateTimeFormat {
  const effectiveLocale = locale ?? HOST_DATE_LOCALE;
  const cacheKey = effectiveLocale ?? "";
  const cached = SHORT_DATE_FORMATTER_CACHE.get(cacheKey);
  if (cached !== undefined) return cached;
  const formatter = new Intl.DateTimeFormat(effectiveLocale, {
    month: "short",
    day: "numeric",
  });
  SHORT_DATE_FORMATTER_CACHE.set(cacheKey, formatter);
  return formatter;
}

// `minuteTick` emits `YYYY-MM-DDTHH:mm` in UTC without a trailing `Z`; ES `Date.parse`
// would treat a zone-less string as local time and shift day boundaries by the TZ offset.
export function parseNowMinuteMs(nowMinute: string): number {
  if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(nowMinute)) {
    return Date.parse(nowMinute);
  }
  return Date.parse(nowMinute.length === 16 ? `${nowMinute}:00Z` : `${nowMinute}Z`);
}

export function resolveActiveThreadActivityMs<T extends ActiveDateThreadInput>(
  thread: T,
  observedReturnAt?: (thread: T) => number | undefined,
): number {
  const activityIso = resolveThreadActivityTimestamp(thread);
  return Math.max(
    toSortableTimestamp(activityIso ?? undefined) ?? 0,
    toSortableTimestamp(thread.unsettledAt ?? undefined) ?? 0,
    toSortableTimestamp(thread.createdAt) ?? 0,
    observedReturnAt?.(thread) ?? 0,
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
      return getShortDateFormatter(options.locale).format(dayDate);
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
    readonly observedReturnAt?: ((thread: T) => number | undefined) | undefined;
  },
): readonly ActiveDateGroup<T>[] {
  if (threads.length === 0) return [];
  const entriesByBucket = new Map<
    ActiveDateBucketId,
    Array<{ readonly thread: T; readonly activityMs: number; readonly index: number }>
  >();

  for (let index = 0; index < threads.length; index += 1) {
    const thread = threads[index]!;
    const activityMs = resolveActiveThreadActivityMs(thread, options.observedReturnAt);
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

export function resolveCollapsedPinnedDropTarget<
  TTarget extends {
    readonly section: "pinned" | "active" | "settled";
    readonly pinnedOrder: readonly string[];
  },
>(input: {
  readonly target: TTarget | null;
  readonly activeKey: string;
  readonly activeSection: string | undefined;
  readonly pinnedShelfExpanded: boolean;
  readonly pinnedKeys: readonly string[];
  readonly visiblePinnedCount: number;
}): TTarget | null {
  const { target, activeKey, activeSection, pinnedShelfExpanded, pinnedKeys, visiblePinnedCount } =
    input;
  if (target === null) return null;
  if (
    target.section === "pinned" &&
    activeSection !== "pinned" &&
    !pinnedShelfExpanded &&
    pinnedKeys.length > visiblePinnedCount
  ) {
    return {
      ...target,
      pinnedOrder: [activeKey, ...pinnedKeys.filter((key) => key !== activeKey)],
    };
  }
  return target;
}
