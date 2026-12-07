import { describe, expect, it } from "vite-plus/test";
import {
  resolveSidebarDropTarget,
  sidebarMarkerId,
  type SidebarListItem,
} from "../components/Sidebar.logic";
import { createSidebarSortingStrategy } from "../components/Sidebar.drag";
import {
  assignThreadsToSection,
  buildMoveToSectionContextMenuItem,
  buildSectionHeaderContextMenuItems,
  createSectionAndAssign,
  CUSTOM_SECTION_ACTION_NEW,
  CUSTOM_SECTION_ACTION_REMOVE,
  customSectionMarker,
  deleteCustomSection,
  EMPTY_CUSTOM_SECTIONS_STATE,
  moveCustomSectionNextTo,
  removeThreadsFromSection,
  renameCustomSection,
  toggleCustomSectionExpanded,
} from "./customSectionsStore";
import { threadsNeedingAutoSettleHold } from "./useSectionAutoSettleHolds";

const MOVE_LABELS = {
  moveToSection: "Move to section",
  newSection: "New section",
  removeFromSection: "Remove from section",
} as const;

const HEADER_LABELS = {
  rename: "Rename section",
  moveUp: "Move up",
  moveDown: "Move down",
  deleteSection: "Delete section",
} as const;

describe("customSectionsStore", () => {
  it("creates, assigns, expands, renames, reorders, and deletes sections cleanly", () => {
    let idSeq = 0;
    const nextId = () => `s${++idSeq}`;

    let state = createSectionAndAssign(
      EMPTY_CUSTOM_SECTIONS_STATE,
      "  Later  ",
      ["env:t1"],
      nextId,
    );
    expect(state.sections).toEqual([{ id: "s1", name: "Later", expanded: true }]);
    expect(state.threadSectionByKey).toEqual({ "env:t1": "s1" });

    state = createSectionAndAssign(state, "Problems", ["env:t2"], nextId);
    expect(state.sections.map((s) => s.name)).toEqual(["Later", "Problems"]);

    // Collapsing a section then assigning a thread to it auto-expands the section.
    state = toggleCustomSectionExpanded(state, "s1");
    expect(state.sections[0]?.expanded).toBe(false);
    state = assignThreadsToSection(state, "s1", ["env:t3"]);
    expect(state.sections[0]?.expanded).toBe(true);
    expect(state.threadSectionByKey["env:t3"]).toBe("s1");

    // Rename & reorder across hidden sections (M4)
    state = createSectionAndAssign(state, "Hidden Empty", [], nextId);
    state = renameCustomSection(state, "s1", "Backlog");
    expect(state.sections[0]?.name).toBe("Backlog");
    state = moveCustomSectionNextTo(state, "s3", "s1", "before");
    expect(state.sections.map((s) => s.id)).toEqual(["s3", "s1", "s2"]);
    state = moveCustomSectionNextTo(state, "s3", "s2", "after");
    expect(state.sections.map((s) => s.id)).toEqual(["s1", "s2", "s3"]);
    state = deleteCustomSection(state, "s3");
    state = moveCustomSectionNextTo(state, "s2", "s1", "before");
    expect(state.sections.map((s) => s.id)).toEqual(["s2", "s1"]);

    // Removing a thread from section returns it to normal date buckets.
    state = removeThreadsFromSection(state, ["env:t3"]);
    expect(state.threadSectionByKey["env:t3"]).toBeUndefined();

    // Deleting a section strips its thread assignments without touching other sections.
    state = deleteCustomSection(state, "s1");
    expect(state.sections.map((s) => s.id)).toEqual(["s2"]);
    expect(state.threadSectionByKey).toEqual({ "env:t2": "s2" });
  });

  it("builds Move to section menu with all non-deleted sections, checkmarks, and New section", () => {
    const emptyMenu = buildMoveToSectionContextMenuItem({
      sections: [],
      currentSectionIds: new Set(),
      allInSameSectionId: null,
      labels: MOVE_LABELS,
    });
    expect(emptyMenu.children?.map((item) => item.id)).toEqual([CUSTOM_SECTION_ACTION_NEW]);

    const populated = buildMoveToSectionContextMenuItem({
      sections: [
        { id: "s1", name: "Later", expanded: true },
        { id: "s2", name: "Problems", expanded: false },
      ],
      currentSectionIds: new Set(["s1"]),
      allInSameSectionId: "s1",
      labels: MOVE_LABELS,
    });
    expect(populated.children).toEqual([
      { id: "custom-section:move:s1", label: "Later", checked: true },
      { id: "custom-section:move:s2", label: "Problems" },
      { id: CUSTOM_SECTION_ACTION_REMOVE, label: "Remove from section", separatorBefore: true },
      { id: CUSTOM_SECTION_ACTION_NEW, label: "New section" },
    ]);
  });

  it("builds section header context menu with proper up/down disabled states", () => {
    const single = buildSectionHeaderContextMenuItems({
      index: 0,
      total: 1,
      labels: HEADER_LABELS,
    });
    expect(single.map((item) => item.id)).toEqual(["rename", "delete"]);

    const firstOfTwo = buildSectionHeaderContextMenuItems({
      index: 0,
      total: 2,
      labels: HEADER_LABELS,
    });
    expect(firstOfTwo.find((item) => item.id === "move-up")?.disabled).toBe(true);
    expect(firstOfTwo.find((item) => item.id === "move-down")?.disabled).toBe(false);
  });

  it("supports drag-and-drop cleanly with custom sections between Pinned and Working", () => {
    const secMarker = customSectionMarker("later");
    const items: SidebarListItem[] = [
      { kind: "marker", marker: "pinned-header" },
      { kind: "thread", key: "pin-1", section: "pinned" },
      { kind: "marker", marker: "pinned-divider" },
      { kind: "marker", marker: secMarker },
      { kind: "thread", key: "sec-1", section: "active" },
      { kind: "marker", marker: customSectionMarker("collapsed-sec") },
      { kind: "marker", marker: "working-header" },
      { kind: "thread", key: "work-1", section: "working" },
      { kind: "marker", marker: "active-placeholder" },
      { kind: "marker", marker: "date-today" },
      { kind: "thread", key: "today-1", section: "active" },
      { kind: "marker", marker: "settled-header" },
      { kind: "marker", marker: "settled-placeholder" },
    ];

    // Dragging down onto working-header lands inside Working (null); dragging up lands in active (never pinned).
    expect(resolveSidebarDropTarget(items, "sec-1", "pin-1")?.section).toBe("pinned");
    expect(resolveSidebarDropTarget(items, "sec-1", "work-1")).toBeNull();
    expect(resolveSidebarDropTarget(items, "pin-1", sidebarMarkerId("working-header"))).toBeNull();
    expect(
      resolveSidebarDropTarget(items, "today-1", sidebarMarkerId("working-header"))?.section,
    ).toBe("active");
    expect(resolveSidebarDropTarget(items, "pin-1", "today-1")?.section).toBe("active");

    let top = 0;
    const rects = items.map((item) => {
      const zero =
        item.kind === "marker" &&
        (item.marker === "pinned-divider" || item.marker.endsWith("placeholder"));
      const height = zero ? 0 : item.kind === "marker" ? 32 : 60;
      const rect = { top, left: 0, width: 280, height, bottom: top + height, right: 280 };
      top += zero ? 0 : height + 1;
      return rect;
    });

    const strategy = createSidebarSortingStrategy({
      items,
      settledOrder: [],
      settledExpanded: false,
      activeDropBucket: secMarker,
    });
    // Collapsed custom section header (index 5) must remain visible (scaleY === 1) during drag.
    const collapsedHeaderTransform = strategy({
      rects,
      activeIndex: 1,
      overIndex: 10,
      index: 5,
      activeNodeRect: rects[1]!,
    });
    expect(collapsedHeaderTransform?.scaleY).toBe(1);
  });
});

describe("threadsNeedingAutoSettleHold", () => {
  const thread = (autoSettleDisabledAt: string | null, archivedAt: string | null = null) => ({
    autoSettleDisabledAt,
    archivedAt,
  });

  it("holds sectioned threads that still auto-settle, once", () => {
    const state = {
      sections: [{ id: "s1", name: "Important", expanded: true }],
      threadSectionByKey: {
        "env:new": "s1",
        "env:held": "s1",
        "env:never": "s1",
        "env:archived": "s1",
        "env:orphan": "gone",
      },
    };
    const threadByKey = new Map([
      ["env:new", thread(null)],
      ["env:held", thread(null)],
      ["env:never", thread("2026-12-01T00:00:00.000Z")],
      ["env:archived", thread(null, "2026-12-01T00:00:00.000Z")],
      ["env:orphan", thread(null)],
      ["env:loose", thread(null)],
    ]);

    const keys = threadsNeedingAutoSettleHold({
      state,
      heldKeys: new Set(["env:held"]),
      threadByKey,
    }).map(([key]) => key);

    expect(keys).toEqual(["env:new"]);
  });
});
