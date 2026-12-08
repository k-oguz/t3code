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
  parseNowMinuteMs,
  resolveActiveThreadActivityMs,
  resolveCollapsedPinnedDropTarget,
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

function buildRects(items: readonly SidebarListItem[]) {
  let top = 0;
  return items.map((item) => {
    const isDivider = item.kind === "marker" && item.marker === "pinned-divider";
    const cancelsGap = isDivider || (item.kind === "marker" && item.marker.endsWith("placeholder"));
    // The Active divider shows its 24px label while a drag is in progress.
    const height = isDivider ? 24 : cancelsGap ? 0 : item.kind === "marker" ? 32 : 60;
    const rect = { top, left: 0, width: 280, height, bottom: top + height, right: 280 };
    // These markers use `-mb-px` in SidebarListMarkers.tsx to cancel the list's 1px gap.
    top += cancelsGap ? height : height + 1;
    return rect;
  });
}

describe("activeDateGroups", () => {
  const nowMs = new Date(2026, 10, 30, 14, 30, 0, 0).getTime();

  it("parses zone-less minuteTick UTC strings without timezone drift (C1)", () => {
    expect(parseNowMinuteMs("2026-11-29T22:30")).toBe(Date.UTC(2026, 10, 29, 22, 30, 0));
    expect(parseNowMinuteMs("2026-11-30T00:05:00Z")).toBe(Date.UTC(2026, 10, 30, 0, 5, 0));
    const parsedNow = parseNowMinuteMs("2026-11-29T22:30");
    // Same UTC instant is always "today" regardless of host timezone.
    expect(classifyActiveDateBucket(parsedNow, Date.UTC(2026, 10, 29, 22, 29, 0))).toBe("today");
  });

  it("classifies local calendar day boundaries and DST transitions accurately", () => {
    expect(localCalendarDayDiff(nowMs, new Date(2026, 10, 30, 0, 1).getTime())).toBe(0);
    expect(localCalendarDayDiff(nowMs, new Date(2026, 10, 29, 23, 59).getTime())).toBe(1);
    // Across typical US/EU DST boundaries (March spring-forward / November fall-back)
    expect(
      localCalendarDayDiff(
        new Date(2026, 2, 10, 12, 0).getTime(),
        new Date(2026, 2, 7, 12, 0).getTime(),
      ),
    ).toBe(3);
    expect(
      localCalendarDayDiff(
        new Date(2026, 10, 3, 12, 0).getTime(),
        new Date(2026, 10, 1, 12, 0).getTime(),
      ),
    ).toBe(2);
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

  it("moves older threads into Today on new activity, unsettle, or inbox return (M2)", () => {
    const revivedByMessage = makeThread("revived-msg", {
      createdAt: localIso(2026, 10, 20, 10, 0),
      latestUserMessageAt: localIso(2026, 10, 30, 13, 0),
    });
    const revivedByReturn = makeThread("revived-return", {
      createdAt: localIso(2026, 10, 20, 10, 0),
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

    const returnedAt = (thread: { readonly id: string }) =>
      thread.id === "revived-return" ? new Date(2026, 10, 30, 14, 0).getTime() : undefined;

    const groups = groupActiveThreadsByDate(
      [older, day3, revivedByUnsettle, lastWeek, yesterday, revivedByMessage, revivedByReturn],
      { nowMs, locale: "en-US", labels: LABELS, observedReturnAt: returnedAt },
    );

    expect(
      groups.map((g) => ({ id: g.id, label: g.label, ids: g.threads.map((t) => t.id) })),
    ).toEqual([
      { id: "today", label: "Today", ids: ["revived-return", "revived-msg", "revived-unsettle"] },
      { id: "yesterday", label: "Yesterday", ids: ["yest"] },
      { id: "day-3", label: "Nov 27", ids: ["d3"] },
      { id: "last-week", label: "Last Week", ids: ["lw"] },
      { id: "older", label: "Older", ids: ["old"] },
    ]);
    expect(resolveActiveThreadActivityMs(revivedByReturn, returnedAt)).toBeGreaterThan(
      resolveActiveThreadActivityMs(revivedByMessage, returnedAt),
    );
  });

  it("omits empty buckets and returns empty array for no threads", () => {
    expect(groupActiveThreadsByDate([], { nowMs, locale: "en-US", labels: LABELS })).toEqual([]);
  });

  it("never drops into Working or pins on working-header when Working sits above Active (L4)", () => {
    const items: SidebarListItem[] = [
      { kind: "marker", marker: "pinned-header" },
      { kind: "thread", key: "pin-1", section: "pinned" },
      { kind: "marker", marker: "pinned-divider" },
      { kind: "marker", marker: "working-header" },
      { kind: "thread", key: "work-1", section: "working" },
      { kind: "marker", marker: "active-placeholder" },
      { kind: "marker", marker: "date-today" },
      { kind: "thread", key: "act-today", section: "active" },
      { kind: "marker", marker: "date-yesterday" },
      { kind: "thread", key: "act-yest", section: "active" },
      { kind: "marker", marker: "settled-header" },
      { kind: "marker", marker: "settled-placeholder" },
    ];

    expect(resolveSidebarDropTarget(items, "act-today", "pin-1")).toMatchObject({
      section: "pinned",
      pinnedOrder: ["act-today", "pin-1"],
      activeOrder: ["act-yest"],
    });
    expect(resolveSidebarDropTarget(items, "pin-1", "act-yest")).toMatchObject({
      section: "active",
      pinnedOrder: [],
      activeOrder: ["act-today", "act-yest", "pin-1"],
    });
    expect(resolveSidebarDropTarget(items, "act-today", "work-1")).toBeNull();
    // Dragging down onto working-header lands inside Working (null); dragging up lands above
    // working-header (below pinned-divider), which resolves to active (never pinned).
    expect(resolveSidebarDropTarget(items, "pin-1", sidebarMarkerId("working-header"))).toBeNull();
    expect(
      resolveSidebarDropTarget(items, "act-today", sidebarMarkerId("working-header"))?.section,
    ).toBe("active");
    expect(
      resolveSidebarDropTarget(items, "act-today", sidebarMarkerId("settled-header")),
    ).toMatchObject({
      section: "settled",
      pinnedOrder: ["pin-1"],
      activeOrder: ["act-yest"],
    });
  });

  it("keeps collapsed date shelf headers visible during drag (H1) and projects unpinned rows into activeDropBucket (H2)", () => {
    const items: SidebarListItem[] = [
      { kind: "marker", marker: "pinned-header" },
      { kind: "thread", key: "pin-1", section: "pinned" },
      { kind: "marker", marker: "pinned-divider" },
      { kind: "marker", marker: "active-placeholder" },
      { kind: "marker", marker: "date-today" },
      { kind: "thread", key: "act-today", section: "active" },
      { kind: "marker", marker: "date-yesterday" },
      { kind: "thread", key: "act-yest", section: "active" },
      // Collapsed shelves: headers present, 0 visible rows in `items`
      { kind: "marker", marker: "date-last-week" },
      { kind: "marker", marker: "date-older" },
      { kind: "marker", marker: "settled-header" },
      { kind: "marker", marker: "settled-placeholder" },
    ];
    const rects = buildRects(items);
    const strategy = createSidebarSortingStrategy({
      items,
      settledOrder: [],
      settledExpanded: false,
      activeDropBucket: "date-yesterday",
    });

    // Drag pin-1 (index 1) over act-yest (index 7) to unpin into Active.
    const lastWeekTransform = strategy({
      rects,
      activeIndex: 1,
      overIndex: 7,
      index: 8,
      activeNodeRect: rects[1]!,
    });
    const olderTransform = strategy({
      rects,
      activeIndex: 1,
      overIndex: 7,
      index: 9,
      activeNodeRect: rects[1]!,
    });
    const todayRowTransform = strategy({
      rects,
      activeIndex: 1,
      overIndex: 7,
      index: 5,
      activeNodeRect: rects[1]!,
    });
    const yesterdayRowTransform = strategy({
      rects,
      activeIndex: 1,
      overIndex: 7,
      index: 7,
      activeNodeRect: rects[1]!,
    });

    // H1: Collapsed Last Week & Older headers must stay visible (scaleY === 1), never hidden.
    expect(lastWeekTransform?.scaleY).toBe(1);
    expect(olderTransform?.scaleY).toBe(1);
    // H2: pin-1 lands in date-yesterday (not date-today), so act-today shifts up while act-yest
    // stays 61px (pin-1 height + 1px gap) further down relative to act-today.
    // act-today rises by exactly pin-1's row: 60px plus its 1px gap.
    expect(todayRowTransform?.y).toBe(-61);
    expect((yesterdayRowTransform?.y ?? 0) - (todayRowTransform?.y ?? 0)).toBe(61);
  });

  it("only overrides collapsed Pinned order for newly pinned threads, never same-section releases (M1)", () => {
    const baseTarget = { section: "pinned" as const, pinnedOrder: ["pin-2"], activeOrder: [] };
    // Already pinned route thread released in collapsed Pinned -> untouched
    expect(
      resolveCollapsedPinnedDropTarget({
        target: baseTarget,
        activeKey: "pin-2",
        activeSection: "pinned",
        pinnedShelfExpanded: false,
        pinnedKeys: ["pin-1", "pin-2", "pin-3"],
        visiblePinnedCount: 1,
      }),
    ).toBe(baseTarget);

    // Non-pinned thread dragged onto collapsed Pinned -> prepended to full pinnedKeys
    expect(
      resolveCollapsedPinnedDropTarget({
        target: { section: "pinned", pinnedOrder: ["act-1", "pin-2"], activeOrder: [] },
        activeKey: "act-1",
        activeSection: "active",
        pinnedShelfExpanded: false,
        pinnedKeys: ["pin-1", "pin-2", "pin-3"],
        visiblePinnedCount: 1,
      }),
    ).toEqual({
      section: "pinned",
      pinnedOrder: ["act-1", "pin-1", "pin-2", "pin-3"],
      activeOrder: [],
    });
  });
});
