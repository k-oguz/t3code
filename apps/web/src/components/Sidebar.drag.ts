import { closestCenter, type CollisionDetection, type Modifier } from "@dnd-kit/core";
import { verticalListSortingStrategy, type SortingStrategy } from "@dnd-kit/sortable";
import {
  resolveSidebarDropTarget,
  sidebarListItemId,
  sidebarMarkerId,
  type SidebarListItem,
  type SidebarListMarker,
  type SidebarSection,
} from "./Sidebar.logic";
import { isActiveDateMarker, type ActiveDateMarker } from "../custom-sidebar/activeDateGroups";
import {
  isCustomSectionMarker,
  type CustomSectionMarker,
} from "../custom-sidebar/customSectionsStore";

const stationary = { x: 0, y: 0, scaleX: 1, scaleY: 1 };
const hidden = { ...stationary, scaleY: 0 };
type ThreadItem = Extract<SidebarListItem, { kind: "thread" }>;
type Layout = Parameters<SortingStrategy>[0];
const isShelfHeader = (item: SidebarListItem | undefined) =>
  item?.kind === "marker" &&
  (item.marker === "working-header" ||
    item.marker === "snoozed-header" ||
    item.marker === "settled-header");

export function restrictBelowSidebarLabel(
  { transform, containerNodeRect, draggingNodeRect }: Parameters<Modifier>[0],
  offset: number,
) {
  if (!containerNodeRect || !draggingNodeRect) return transform;
  const minimumY = containerNodeRect.top + offset - draggingNodeRect.top;
  return transform.y < minimumY ? { ...transform, y: minimumY } : transform;
}

export function createSidebarCollisionDetection(
  isValidTarget: (id: string) => boolean,
  options: {
    items?: readonly SidebarListItem[];
    activationY?: number | null;
  } = {},
): CollisionDetection {
  const validity = new Map<string, boolean>();
  const sections = new Map<string, SidebarSection | null>();
  let previousPointerY = options.activationY;
  let boundarySection: "pinned" | "active" | undefined;
  const workingIndex =
    options.items?.findIndex(
      (item) => item.kind === "marker" && item.marker === "working-header",
    ) ?? -1;
  const activePlaceholderIndex =
    options.items?.findIndex(
      (item) => item.kind === "marker" && item.marker === "active-placeholder",
    ) ?? -1;
  const bottomHeaders: readonly SidebarListMarker[] =
    workingIndex !== -1 && activePlaceholderIndex !== -1 && workingIndex < activePlaceholderIndex
      ? ["snoozed-header", "settled-header"]
      : ["working-header", "snoozed-header", "settled-header"];
  return (args) => {
    let collisions = closestCenter(args);
    const pointer = args.pointerCoordinates;
    const items = options.items;
    const source = items?.find((item) => item.kind === "thread" && item.key === args.active.id);
    const boundary = args.droppableContainers
      .find((container) => container.id === sidebarMarkerId("pinned-divider"))
      ?.node.current?.querySelector(".sidebar-drag-boundary-label")
      ?.getBoundingClientRect();
    if (items && boundary && source?.kind === "thread" && pointer) {
      boundarySection ??= source.section === "pinned" ? "pinned" : "active";
      // Only pointer movement changes sections; opening the destination moves rows under stationary gestures.
      const previousY = previousPointerY ?? pointer.y;
      previousPointerY = pointer.y;
      if (pointer.x >= boundary.left && pointer.x <= boundary.right) {
        if (pointer.y < previousY && pointer.y <= boundary.bottom) boundarySection = "pinned";
        else if (pointer.y > previousY && pointer.y >= boundary.top) boundarySection = "active";
        const nextHeader = bottomHeaders
          .map((marker) =>
            args.droppableContainers.find((container) => container.id === sidebarMarkerId(marker)),
          )
          .find((container) => container !== undefined);
        const activeBottom = nextHeader?.node.current?.getBoundingClientRect().top;
        if (boundarySection === "pinned" || (activeBottom != null && pointer.y < activeBottom)) {
          const target = collisions.find((collision) => {
            const id = String(collision.id);
            if (!sections.has(id)) {
              sections.set(
                id,
                resolveSidebarDropTarget(items, String(args.active.id), id)?.section ?? null,
              );
            }
            return sections.get(id) === boundarySection;
          });
          if (target)
            collisions = [target, ...collisions.filter((collision) => collision !== target)];
        }
      }
    }
    const nearest = collisions[0];
    if (!nearest || nearest.id === args.active.id) {
      return collisions;
    }
    const id = String(nearest.id);
    const valid = validity.get(id) ?? isValidTarget(id);
    validity.set(id, valid);
    return valid ? collisions : collisions.filter((collision) => collision.id === args.active.id);
  };
}

export function createSidebarSortingStrategy(input: {
  items: readonly SidebarListItem[];
  enabled?: boolean;
  settledOrder: readonly string[];
  activeOrder?: readonly string[];
  activeDropBucket?: ActiveDateMarker | CustomSectionMarker | null;
  settledExpanded: boolean;
  settledVisibleCount?: number;
  routeThreadKey?: string | null;
  snoozedThreadCount?: number;
  cardHeight?: number;
  slimHeight?: number;
  boundaryLabelHeight?: number;
}): SortingStrategy {
  if (input.enabled === false) return () => stationary;
  const { items } = input;
  const indices = new Map(items.map((item, index) => [sidebarListItemId(item), index]));
  const workingIndex = items.findIndex(
    (item) => item.kind === "marker" && item.marker === "working-header",
  );
  const activePlaceholderIndex = items.findIndex(
    (item) => item.kind === "marker" && item.marker === "active-placeholder",
  );
  const workingBeforeDateGroups =
    workingIndex !== -1 && activePlaceholderIndex !== -1 && workingIndex < activePlaceholderIndex;
  const isBottomShelfHeader = (item: SidebarListItem | undefined) =>
    workingBeforeDateGroups
      ? item?.kind === "marker" &&
        (item.marker === "snoozed-header" || item.marker === "settled-header")
      : isShelfHeader(item);
  const customSectionBucketByKey = new Map<string, SidebarListMarker>();
  const customSectionMarkersInOrder: SidebarListMarker[] = [];
  const customBucketsWithRows = new Set<SidebarListMarker>();
  const activeDateBucketByKey = new Map<string, SidebarListMarker>();
  const activeDateMarkersInOrder: SidebarListMarker[] = [];
  const dateBucketsWithRows = new Set<SidebarListMarker>();
  {
    let currentCustomMarker: SidebarListMarker | null = null;
    let currentDateMarker: SidebarListMarker | null = null;
    for (const item of items) {
      if (item.kind === "marker") {
        if (isCustomSectionMarker(item.marker)) {
          currentCustomMarker = item.marker;
          currentDateMarker = null;
          customSectionMarkersInOrder.push(item.marker);
        } else if (isActiveDateMarker(item.marker)) {
          currentDateMarker = item.marker;
          currentCustomMarker = null;
          activeDateMarkersInOrder.push(item.marker);
        } else if (
          item.marker === "working-header" ||
          item.marker === "active-placeholder" ||
          item.marker === "snoozed-header" ||
          item.marker === "settled-header"
        ) {
          currentCustomMarker = null;
          currentDateMarker = null;
        }
      } else if (item.section === "active") {
        if (currentCustomMarker !== null) {
          customSectionBucketByKey.set(item.key, currentCustomMarker);
          customBucketsWithRows.add(currentCustomMarker);
        } else if (currentDateMarker !== null) {
          activeDateBucketByKey.set(item.key, currentDateMarker);
          dateBucketsWithRows.add(currentDateMarker);
        }
      }
    }
  }
  const hasGroupedActiveLayout =
    customSectionMarkersInOrder.length > 0 || activeDateMarkersInOrder.length > 0;
  const hasSnoozedHeader = items.some(
    (item) => item.kind === "marker" && item.marker === "snoozed-header",
  );
  let previous: Pick<Layout, "rects" | "activeIndex" | "overIndex"> | undefined;
  let transforms: ReturnType<SortingStrategy>[] | null = [];

  function project({ rects, activeIndex, overIndex }: Layout) {
    const active = items[activeIndex];
    const over = items[overIndex] ?? active;
    if (active?.kind !== "thread" || !over || !rects[0]) return [];
    const target = resolveSidebarDropTarget(items, active.key, sidebarListItemId(over));
    if (!target) return [];
    const groups: Record<SidebarSection, ThreadItem[]> = {
      pinned: [],
      active: [],
      working: [],
      snoozed: [],
      settled: [],
    };
    let cardHeight = input.cardHeight;
    let slimHeight = input.slimHeight;
    let headerScale: number | undefined;
    for (const [index, item] of items.entries()) {
      if (item.kind === "marker") {
        if (isShelfHeader(item)) {
          const height = rects[index]?.height;
          if (height) headerScale ??= height / 32;
        }
        continue;
      }
      if (item.section === "pinned" || item.section === "active" || item.section === "working")
        cardHeight ??= rects[index]?.height;
      else slimHeight ??= rects[index]?.height;
      if (item.key !== active.key) groups[item.section].push(item);
    }
    const scale =
      slimHeight !== undefined ? slimHeight / 36 : (headerScale ?? (cardHeight ?? 82) / 82);
    cardHeight ??= 82 * scale;
    slimHeight ??= 36 * scale;
    const labelHeight = (input.boundaryLabelHeight ?? 0) * scale;
    const group = groups[target.section];
    const order =
      target.section === "pinned"
        ? target.pinnedOrder
        : target.section === "settled"
          ? input.settledOrder
          : (input.activeOrder ?? target.activeOrder);
    const ranks = new Map(order.map((key, index) => [key, index]));
    const rank = ranks.get(active.key) ?? Number.POSITIVE_INFINITY;
    const index = group.findIndex(
      (item) => (ranks.get(item.key) ?? Number.POSITIVE_INFINITY) > rank,
    );
    group.splice(index < 0 ? group.length : index, 0, { ...active, section: target.section });
    const settledOrder = (
      input.settledOrder.length > 0 ? input.settledOrder : groups.settled.map((item) => item.key)
    ).filter((key) => key !== active.key || target.section === "settled");
    const visible = input.settledExpanded
      ? settledOrder.slice(0, input.settledVisibleCount ?? settledOrder.length)
      : [];
    const routeKey = input.routeThreadKey;
    if (routeKey && settledOrder.includes(routeKey) && !visible.includes(routeKey)) {
      visible.push(routeKey);
    }
    groups.settled = visible.map((key) => ({ kind: "thread", key, section: "settled" }));
    const projected: SidebarListItem[] = [];
    const marker = (name: SidebarListMarker) => projected.push({ kind: "marker", marker: name });
    const emitBuckets = (
      bucketMarkers: readonly SidebarListMarker[],
      byBucket: ReadonlyMap<SidebarListMarker, ThreadItem[]>,
      bucketsWithInitialRows: ReadonlySet<SidebarListMarker>,
      extraBucket: SidebarListMarker | undefined,
      extraRows: readonly ThreadItem[],
    ) => {
      for (const bucketMarker of bucketMarkers) {
        const rows = byBucket.get(bucketMarker) ?? [];
        const extra = bucketMarker === extraBucket ? extraRows : [];
        // Keep collapsed headers (which had 0 visible rows at drag start) stationary instead
        // of hiding them; only drop a bucket whose visible rows were all dragged out.
        if (rows.length === 0 && extra.length === 0 && bucketsWithInitialRows.has(bucketMarker)) {
          continue;
        }
        marker(bucketMarker);
        projected.push(...extra, ...rows);
      }
    };
    const section = (name: "active" | "settled") => {
      if (groups[name].length > 0) projected.push(...groups[name]);
      else marker(`${name}-placeholder`);
    };
    marker("pinned-header");
    projected.push(...groups.pinned);
    if (hasGroupedActiveLayout || workingBeforeDateGroups) {
      const byCustomBucket = new Map<SidebarListMarker, ThreadItem[]>();
      const byDateBucket = new Map<SidebarListMarker, ThreadItem[]>();
      const unbucketed: ThreadItem[] = [];
      for (const item of groups.active) {
        const customBucket = customSectionBucketByKey.get(item.key);
        if (customBucket !== undefined) {
          const list = byCustomBucket.get(customBucket);
          if (list) list.push(item);
          else byCustomBucket.set(customBucket, [item]);
          continue;
        }
        const dateBucket = activeDateBucketByKey.get(item.key);
        if (dateBucket !== undefined) {
          const list = byDateBucket.get(dateBucket);
          if (list) list.push(item);
          else byDateBucket.set(dateBucket, [item]);
          continue;
        }
        unbucketed.push(item);
      }
      const dropInCustom =
        input.activeDropBucket != null &&
        customSectionMarkersInOrder.includes(input.activeDropBucket)
          ? input.activeDropBucket
          : undefined;
      const dropInDate =
        dropInCustom !== undefined
          ? undefined
          : input.activeDropBucket != null &&
              activeDateMarkersInOrder.includes(input.activeDropBucket)
            ? input.activeDropBucket
            : activeDateMarkersInOrder[0];

      marker("pinned-divider");
      if (customSectionMarkersInOrder.length > 0) {
        emitBuckets(
          customSectionMarkersInOrder,
          byCustomBucket,
          customBucketsWithRows,
          dropInCustom,
          dropInCustom !== undefined ? unbucketed : [],
        );
      }
      if (workingBeforeDateGroups && workingIndex !== -1) {
        marker("working-header");
        projected.push(...groups.working);
      }
      if (activeDateMarkersInOrder.length > 0) {
        emitBuckets(
          activeDateMarkersInOrder,
          byDateBucket,
          dateBucketsWithRows,
          dropInDate,
          dropInDate !== undefined ? unbucketed : [],
        );
      } else if (dropInCustom === undefined && unbucketed.length > 0) {
        projected.push(...unbucketed);
      } else if (customSectionMarkersInOrder.length === 0) {
        marker("active-placeholder");
      }
    } else {
      marker("pinned-divider");
      section("active");
    }
    if (!workingBeforeDateGroups && workingIndex !== -1) {
      marker("working-header");
      projected.push(...groups.working);
    }
    if (
      groups.snoozed.length > 0 ||
      ((active.section !== "snoozed" || (input.snoozedThreadCount ?? 0) > 1) && hasSnoozedHeader)
    ) {
      marker("snoozed-header");
      projected.push(...groups.snoozed);
    }
    marker("settled-header");
    section("settled");
    const heights = projected.map((item) => {
      const index = indices.get(sidebarListItemId(item));
      const rect = index === undefined ? undefined : rects[index];
      const fallback =
        item.kind === "thread" &&
        (item.section === "pinned" || item.section === "active" || item.section === "working")
          ? cardHeight
          : slimHeight;
      const moved = item.kind === "thread" && item.key === active.key;
      return item.kind === "marker" &&
        (item.marker === "pinned-header" || item.marker === "pinned-divider")
        ? rect && rect.height > 0
          ? rect.height
          : labelHeight
        : item.kind === "marker" && item.marker.endsWith("placeholder")
          ? slimHeight
          : moved
            ? fallback
            : (rect?.height ?? fallback);
    });
    const firstShelf = items.findIndex(isBottomShelfHeader);
    const shelfRect = rects[firstShelf];
    const beforeShelf = rects[firstShelf - 1];
    const lastRect = rects.at(-1);
    let shelfSpace =
      shelfRect && beforeShelf && lastRect && shelfRect.top > beforeShelf.bottom + 1
        ? Math.max(
            0,
            lastRect.bottom - rects[0].top - heights.reduce((sum, height) => sum + height + 1, -1),
          )
        : 0;
    const result = items.map(() => hidden);
    let top = rects[0].top;
    for (const [projectedIndex, item] of projected.entries()) {
      if (isBottomShelfHeader(item)) {
        top += shelfSpace;
        shelfSpace = 0;
      }
      const index = indices.get(sidebarListItemId(item));
      const rect = index === undefined ? undefined : rects[index];
      if (index !== undefined && rect) result[index] = { ...stationary, y: top - rect.top };
      top += heights[projectedIndex]! + 1;
    }
    result[activeIndex] = stationary;
    return result;
  }

  return (args) => {
    if (
      previous?.rects !== args.rects ||
      previous.activeIndex !== args.activeIndex ||
      previous.overIndex !== args.overIndex
    ) {
      previous = args;
      transforms = project(args);
    }
    return transforms === null
      ? verticalListSortingStrategy(args)
      : (transforms[args.index] ?? stationary);
  };
}
