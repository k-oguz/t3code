import * as Schema from "effect/Schema";
import { useLocalStorage } from "../hooks/useLocalStorage";
import {
  ACTIVE_DATE_BUCKET_IDS,
  DEFAULT_CUSTOM_SIDEBAR_SHELF_EXPANDED,
  type CustomSidebarShelfId,
} from "./activeDateGroups";

const CUSTOM_SIDEBAR_SHELVES_STORAGE_KEY = "t3code:custom-sidebar-shelves:v1";
const CustomSidebarShelvesSchema = Schema.Record(Schema.String, Schema.Boolean);
const EMPTY_SHELF_OVERRIDES: Readonly<Record<string, boolean>> = {};

const ALL_SHELF_IDS: readonly CustomSidebarShelfId[] = ["pinned", ...ACTIVE_DATE_BUCKET_IDS];

export function useCustomSidebarShelves() {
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

  const expansionKey = ALL_SHELF_IDS.map((id) => (isExpanded(id) ? "1" : "0")).join("");

  return {
    isExpanded,
    toggleShelf,
    expansionKey,
  };
}
