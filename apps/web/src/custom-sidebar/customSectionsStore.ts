import * as Schema from "effect/Schema";
import type { ContextMenuItem } from "@t3tools/contracts";
import { useLocalStorage } from "../hooks/useLocalStorage";

const CUSTOM_SECTION_MARKER_PREFIX = "custom-section:";
export type CustomSectionMarker = `${typeof CUSTOM_SECTION_MARKER_PREFIX}${string}`;

export function customSectionMarker(sectionId: string): CustomSectionMarker {
  return `${CUSTOM_SECTION_MARKER_PREFIX}${sectionId}`;
}

export function isCustomSectionMarker(marker: string): marker is CustomSectionMarker {
  return marker.startsWith(CUSTOM_SECTION_MARKER_PREFIX);
}

export interface CustomSectionDefinition {
  readonly id: string;
  readonly name: string;
  readonly expanded: boolean;
}

export interface CustomSectionsState {
  readonly sections: readonly CustomSectionDefinition[];
  readonly threadSectionByKey: Readonly<Record<string, string>>;
}

const CUSTOM_SECTIONS_STORAGE_KEY = "t3code:custom-sidebar-sections:v1";

const CustomSectionDefinitionSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  expanded: Schema.Boolean,
});

const CustomSectionsStateSchema = Schema.Struct({
  sections: Schema.Array(CustomSectionDefinitionSchema),
  threadSectionByKey: Schema.Record(Schema.String, Schema.String),
});

export const EMPTY_CUSTOM_SECTIONS_STATE: CustomSectionsState = {
  sections: [],
  threadSectionByKey: {},
};

function createSectionId(): string {
  return `sec-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createSectionAndAssign(
  state: CustomSectionsState,
  rawName: string,
  threadKeys: readonly string[],
  idFactory: () => string = createSectionId,
): CustomSectionsState {
  const name = rawName.trim();
  if (name.length === 0) return state;
  const id = idFactory();
  const nextAssignments = { ...state.threadSectionByKey };
  for (const key of threadKeys) {
    nextAssignments[key] = id;
  }
  return {
    sections: [...state.sections, { id, name, expanded: true }],
    threadSectionByKey: nextAssignments,
  };
}

export function assignThreadsToSection(
  state: CustomSectionsState,
  sectionId: string,
  threadKeys: readonly string[],
): CustomSectionsState {
  if (!state.sections.some((section) => section.id === sectionId) || threadKeys.length === 0) {
    return state;
  }
  const nextAssignments = { ...state.threadSectionByKey };
  for (const key of threadKeys) {
    nextAssignments[key] = sectionId;
  }
  return {
    sections: state.sections.map((section) =>
      section.id === sectionId && !section.expanded ? { ...section, expanded: true } : section,
    ),
    threadSectionByKey: nextAssignments,
  };
}

export function removeThreadsFromSection(
  state: CustomSectionsState,
  threadKeys: readonly string[],
): CustomSectionsState {
  if (threadKeys.length === 0) return state;
  let changed = false;
  const nextAssignments = { ...state.threadSectionByKey };
  for (const key of threadKeys) {
    if (Object.hasOwn(nextAssignments, key)) {
      delete nextAssignments[key];
      changed = true;
    }
  }
  return changed ? { ...state, threadSectionByKey: nextAssignments } : state;
}

export function toggleCustomSectionExpanded(
  state: CustomSectionsState,
  sectionId: string,
): CustomSectionsState {
  return {
    ...state,
    sections: state.sections.map((section) =>
      section.id === sectionId ? { ...section, expanded: !section.expanded } : section,
    ),
  };
}

function expandCustomSection(state: CustomSectionsState, sectionId: string): CustomSectionsState {
  const target = state.sections.find((section) => section.id === sectionId);
  if (!target || target.expanded) return state;
  return {
    ...state,
    sections: state.sections.map((section) =>
      section.id === sectionId ? { ...section, expanded: true } : section,
    ),
  };
}

export function renameCustomSection(
  state: CustomSectionsState,
  sectionId: string,
  rawName: string,
): CustomSectionsState {
  const name = rawName.trim();
  if (name.length === 0) return state;
  return {
    ...state,
    sections: state.sections.map((section) =>
      section.id === sectionId ? { ...section, name } : section,
    ),
  };
}

export function deleteCustomSection(
  state: CustomSectionsState,
  sectionId: string,
): CustomSectionsState {
  if (!state.sections.some((section) => section.id === sectionId)) return state;
  const nextAssignments: Record<string, string> = {};
  for (const [threadKey, assignedId] of Object.entries(state.threadSectionByKey)) {
    if (assignedId !== sectionId) {
      nextAssignments[threadKey] = assignedId;
    }
  }
  return {
    sections: state.sections.filter((section) => section.id !== sectionId),
    threadSectionByKey: nextAssignments,
  };
}

export function moveCustomSectionNextTo(
  state: CustomSectionsState,
  sectionId: string,
  targetSectionId: string,
  place: "before" | "after",
): CustomSectionsState {
  if (sectionId === targetSectionId) return state;
  const fromIndex = state.sections.findIndex((section) => section.id === sectionId);
  if (fromIndex === -1) return state;
  const withoutMoved = state.sections.filter((section) => section.id !== sectionId);
  const targetIndex = withoutMoved.findIndex((section) => section.id === targetSectionId);
  if (targetIndex === -1) return state;
  const insertAt = place === "before" ? targetIndex : targetIndex + 1;
  withoutMoved.splice(insertAt, 0, state.sections[fromIndex]!);
  return { ...state, sections: withoutMoved };
}

export function insertMoveToSectionMenuItem<TId extends string>(
  baseItems: readonly ContextMenuItem<TId>[],
  sectionItem: ContextMenuItem<CustomSectionContextActionId>,
): ContextMenuItem<TId | CustomSectionContextActionId>[] {
  const archiveIdx = baseItems.findIndex((item) => item.id === "archive" || item.id === "delete");
  if (archiveIdx === -1) return [...baseItems, sectionItem];
  return [...baseItems.slice(0, archiveIdx), sectionItem, ...baseItems.slice(archiveIdx)];
}

export const CUSTOM_SECTION_ACTION_NEW = "custom-section:new";
export const CUSTOM_SECTION_ACTION_REMOVE = "custom-section:remove";
export const CUSTOM_SECTION_ACTION_MOVE_PREFIX = "custom-section:move:";
const CUSTOM_SECTION_ACTION_MENU = "custom-section:menu";

export type CustomSectionContextActionId =
  | typeof CUSTOM_SECTION_ACTION_MENU
  | typeof CUSTOM_SECTION_ACTION_NEW
  | typeof CUSTOM_SECTION_ACTION_REMOVE
  | `${typeof CUSTOM_SECTION_ACTION_MOVE_PREFIX}${string}`;

export function isCustomSectionContextAction(
  actionId: string,
): actionId is CustomSectionContextActionId {
  return (
    actionId === CUSTOM_SECTION_ACTION_MENU ||
    actionId === CUSTOM_SECTION_ACTION_NEW ||
    actionId === CUSTOM_SECTION_ACTION_REMOVE ||
    actionId.startsWith(CUSTOM_SECTION_ACTION_MOVE_PREFIX)
  );
}

export interface MoveToSectionMenuLabels {
  readonly moveToSection: string;
  readonly newSection: string;
  readonly removeFromSection: string;
}

export function buildMoveToSectionContextMenuItem(input: {
  readonly sections: readonly CustomSectionDefinition[];
  readonly currentSectionIds: ReadonlySet<string>;
  readonly allInSameSectionId: string | null;
  readonly labels: MoveToSectionMenuLabels;
}): ContextMenuItem<CustomSectionContextActionId> {
  const { sections, currentSectionIds, allInSameSectionId, labels } = input;
  const children: ContextMenuItem<CustomSectionContextActionId>[] = sections.map((section) => ({
    id: `${CUSTOM_SECTION_ACTION_MOVE_PREFIX}${section.id}`,
    label: section.name,
    ...(allInSameSectionId === section.id ? { checked: true } : {}),
  }));
  const hasAnyAssigned = currentSectionIds.size > 0;
  if (hasAnyAssigned) {
    children.push({
      id: CUSTOM_SECTION_ACTION_REMOVE,
      label: labels.removeFromSection,
      ...(sections.length > 0 ? { separatorBefore: true } : {}),
    });
  }
  children.push({
    id: CUSTOM_SECTION_ACTION_NEW,
    label: labels.newSection,
    ...(sections.length > 0 && !hasAnyAssigned ? { separatorBefore: true } : {}),
  });
  return {
    id: CUSTOM_SECTION_ACTION_MENU,
    label: labels.moveToSection,
    separatorBefore: true,
    children,
  };
}

export type SectionHeaderMenuAction = "rename" | "move-up" | "move-down" | "delete";

export function buildSectionHeaderContextMenuItems(input: {
  readonly index: number;
  readonly total: number;
  readonly labels: {
    readonly rename: string;
    readonly moveUp: string;
    readonly moveDown: string;
    readonly deleteSection: string;
  };
}): readonly ContextMenuItem<SectionHeaderMenuAction>[] {
  const items: ContextMenuItem<SectionHeaderMenuAction>[] = [
    { id: "rename", label: input.labels.rename },
  ];
  if (input.total > 1) {
    items.push(
      {
        id: "move-up",
        label: input.labels.moveUp,
        disabled: input.index === 0,
        separatorBefore: true,
      },
      {
        id: "move-down",
        label: input.labels.moveDown,
        disabled: input.index >= input.total - 1,
      },
    );
  }
  items.push({
    id: "delete",
    label: input.labels.deleteSection,
    destructive: true,
    separatorBefore: true,
  });
  return items;
}

export function useCustomSectionsStore() {
  const [state, setState] = useLocalStorage(
    CUSTOM_SECTIONS_STORAGE_KEY,
    EMPTY_CUSTOM_SECTIONS_STATE,
    CustomSectionsStateSchema,
  );

  return {
    state,
    createAndAssign: (name: string, threadKeys: readonly string[]) =>
      setState((current) => createSectionAndAssign(current, name, threadKeys)),
    assignThreads: (sectionId: string, threadKeys: readonly string[]) =>
      setState((current) => assignThreadsToSection(current, sectionId, threadKeys)),
    removeThreads: (threadKeys: readonly string[]) =>
      setState((current) => removeThreadsFromSection(current, threadKeys)),
    toggleExpanded: (sectionId: string) =>
      setState((current) => toggleCustomSectionExpanded(current, sectionId)),
    expandSection: (sectionId: string) =>
      setState((current) => expandCustomSection(current, sectionId)),
    renameSection: (sectionId: string, name: string) =>
      setState((current) => renameCustomSection(current, sectionId, name)),
    deleteSection: (sectionId: string) =>
      setState((current) => deleteCustomSection(current, sectionId)),
    moveSectionNextTo: (sectionId: string, targetSectionId: string, place: "before" | "after") =>
      setState((current) => moveCustomSectionNextTo(current, sectionId, targetSectionId, place)),
  };
}
