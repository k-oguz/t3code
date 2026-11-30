import { describe, expect, it } from "vite-plus/test";
import {
  resolveSidebarDropTarget,
  sidebarMarkerId,
  type SidebarListItem,
} from "../components/Sidebar.logic";
import { createSidebarSortingStrategy } from "../components/Sidebar.drag";
import {
  classifyActiveDateBucket,
  formatActiveDateBucketLabel,
  groupActiveThreadsByDate,
  localCalendarDayDiff,
  resolveActiveThreadActivityMs,
  type ActiveDateThreadInput,
} from "./activeDateGroups";

const LABELS = {
  today: "Today",
  yesterday: "Yesterday",
  lastWeek: "Last Week",
  older: "Older",
} as const;

function localIso(year: number, monthIndex: number, day: number, hour = 12, minute = 0): string {
  return new Date(year, monthIndex, day, hour, minute, 0, 0).toISOString();
}

function makeThread(
  id: string,
  overrides: Partial<ActiveDateThreadInput> & { readonly createdAt: string },
): ActiveDateThreadInput & { readonly id: string } {
  return {
    id,
    createdAt: overrides.createdAt,
    updatedAt: overrides.updatedAt ?? overrides.createdAt,
    latestUserMessageAt: overrides.latestUserMessageAt ?? null,
    latestRun: overrides.latestRun ?? null,
    unsettledAt: overrides.unsettledAt ?? null,
  };
}

describe("activeDateGroups", () => {
  const nowMs = new Date(2026, 10, 30, 14, 30, 0, 0).getTime();

  it("classifies local calendar day boundaries accurately", () => {
    expect(localCalendarDayDiff(nowMs, new Date(2026, 10, 30, 0, 1).getTime())).toBe(0);
    expect(localCalendarDayDiff(nowMs, new Date(2026, 10, 29, 23, 59).getTime())).toBe(1);
    expect(classifyActiveDateBucket(nowMs, new Date(2026, 10, 30, 18, 0).getTime())).toBe("today");
    expect(classifyActiveDateBucket(nowMs, new Date(2026, 10, 30, 0, 1).getTime())).toBe("today");
    expect(classifyActiveDateBucket(nowMs, new Date(2026, 10, 29, 23, 59).getTime())).toBe(
      "yesterday",
    );
    expect(classifyActiveDateBucket(nowMs, new Date(2026, 10, 28, 12, 0).getTime())).toBe("day-2");
    expect(classifyActiveDateBucket(nowMs, new Date(2026, 10, 27, 12, 0).getTime())).toBe("day-3");
    expect(classifyActiveDateBucket(nowMs, new Date(2026, 10, 26, 12, 0).getTime())).toBe(
      "last-week",
    );
    expect(classifyActiveDateBucket(nowMs, new Date(2026, 10, 23, 12, 0).getTime())).toBe(
      "last-week",
    );
    expect(classifyActiveDateBucket(nowMs, new Date(2026, 10, 22, 12, 0).getTime())).toBe("older");
  });

  it("formats day-2 and day-3 labels as short month and day", () => {
    expect(formatActiveDateBucketLabel("today", { nowMs, locale: "en-US", labels: LABELS })).toBe(
      "Today",
    );
    expect(
      formatActiveDateBucketLabel("yesterday", { nowMs, locale: "en-US", labels: LABELS }),
    ).toBe("Yesterday");
    expect(formatActiveDateBucketLabel("day-2", { nowMs, locale: "en-US", labels: LABELS })).toBe(
      "Nov 28",
    );
    expect(formatActiveDateBucketLabel("day-3", { nowMs, locale: "en-US", labels: LABELS })).toBe(
      "Nov 27",
    );
    expect(
      formatActiveDateBucketLabel("last-week", { nowMs, locale: "en-US", labels: LABELS }),
    ).toBe("Last Week");
    expect(formatActiveDateBucketLabel("older", { nowMs, locale: "en-US", labels: LABELS })).toBe(
      "Older",
    );
  });

  it("moves older threads into Today when they receive new activity or are unsettled today", () => {
    const revivedByMessage = makeThread("revived-msg", {
      createdAt: localIso(2026, 10, 20, 10, 0),
      latestUserMessageAt: localIso(2026, 10, 30, 13, 0),
    });
    const revivedByUnsettle = makeThread("revived-unsettle", {
      createdAt: localIso(2026, 10, 18, 10, 0),
      unsettledAt: localIso(2026, 10, 30, 9, 0),
    });
    const yesterday = makeThread("yest", {
      createdAt: localIso(2026, 10, 29, 16, 0),
    });
    const day3 = makeThread("d3", {
      createdAt: localIso(2026, 10, 27, 11, 0),
    });
    const lastWeek = makeThread("lw", {
      createdAt: localIso(2026, 10, 24, 11, 0),
    });
    const older = makeThread("old", {
      createdAt: localIso(2026, 10, 15, 11, 0),
    });

    const groups = groupActiveThreadsByDate(
      [older, day3, revivedByUnsettle, lastWeek, yesterday, revivedByMessage],
      { nowMs, locale: "en-US", labels: LABELS },
    );

    expect(
      groups.map((g) => ({ id: g.id, label: g.label, ids: g.threads.map((t) => t.id) })),
    ).toEqual([
      { id: "today", label: "Today", ids: ["revived-msg", "revived-unsettle"] },
      { id: "yesterday", label: "Yesterday", ids: ["yest"] },
      { id: "day-3", label: "Nov 27", ids: ["d3"] },
      { id: "last-week", label: "Last Week", ids: ["lw"] },
      { id: "older", label: "Older", ids: ["old"] },
    ]);
    expect(resolveActiveThreadActivityMs(revivedByMessage)).toBeGreaterThan(
      resolveActiveThreadActivityMs(revivedByUnsettle),
    );
  });

  it("omits empty buckets and returns empty array for no threads", () => {
    expect(groupActiveThreadsByDate([], { nowMs, locale: "en-US", labels: LABELS })).toEqual([]);
  });

  it("resolves drop targets cleanly when Working sits between Pinned and date-grouped Active", () => {
    const items: SidebarListItem[] = [
      { kind: "marker", marker: "pinned-header" },
      { kind: "thread", key: "pin-1", section: "pinned" },
      { kind: "marker", marker: "working-header" },
      { kind: "thread", key: "work-1", section: "working" },
      { kind: "marker", marker: "pinned-divider" },
      { kind: "marker", marker: "active-placeholder" },
      { kind: "marker", marker: "date-today" },
      { kind: "thread", key: "act-today", section: "active" },
      { kind: "marker", marker: "date-yesterday" },
      { kind: "thread", key: "act-yest", section: "active" },
      { kind: "marker", marker: "settled-header" },
      { kind: "marker", marker: "settled-placeholder" },
    ];

    expect(resolveSidebarDropTarget(items, "act-today", "pin-1")).toEqual({
      section: "pinned",
      pinnedOrder: ["act-today", "pin-1"],
      activeOrder: ["act-yest"],
    });
    expect(resolveSidebarDropTarget(items, "pin-1", "act-yest")).toEqual({
      section: "active",
      pinnedOrder: [],
      activeOrder: ["act-today", "act-yest", "pin-1"],
    });
    expect(resolveSidebarDropTarget(items, "act-today", "work-1")).toBeNull();
    expect(resolveSidebarDropTarget(items, "act-today", sidebarMarkerId("settled-header"))).toEqual(
      {
        section: "settled",
        pinnedOrder: ["pin-1"],
        activeOrder: ["act-yest"],
      },
    );

    const strategy = createSidebarSortingStrategy({
      items,
      settledOrder: [],
      settledExpanded: false,
    });
    let top = 0;
    const rects = items.map((item) => {
      const height =
        item.kind === "marker" &&
        (item.marker === "pinned-divider" || item.marker.endsWith("placeholder"))
          ? 0
          : item.kind === "marker"
            ? 32
            : 60;
      const rect = { top, left: 0, width: 280, height, bottom: top + height, right: 280 };
      top += height + 1;
      return rect;
    });
    const projected = strategy({
      rects,
      activeIndex: 7,
      overIndex: 1,
      index: 6,
      activeNodeRect: rects[7]!,
    });
    expect(projected).not.toBeNull();
  });
});
