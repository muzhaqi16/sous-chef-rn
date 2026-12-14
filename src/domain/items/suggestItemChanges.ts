import type { StorageState } from '#entities/pantryItem/domain/pantryItem';
import type { Seen } from '#domain/seen';
import type {
  AddItemFormData,
  AddItemFormInitialData,
  BaseDimension,
  ItemType,
  NetWeightKind,
} from './createItemMapping';

/**
 * The pre-edit original `buildSuggestibleItemChanges` diffs against. Source it
 * ONLY from the `useItemForEdit_item` fragment — `ScannedItem` and
 * `ItemSuggestion` are lossy, and a field they drop reads as "user cleared it".
 */
export interface EditableItemSnapshot {
  id: string;
  /** The item as this read saw it: a direct edit is sent at it, and refused once it changed. */
  seen: Seen;
  /**
   * May this user write to the item directly with `updateItem`? Viewer-scoped.
   * `false` does NOT mean "suggest instead" — the two flags are independent, and
   * both are false for a read-only item.
   */
  canEdit: boolean;
  /**
   * Does `createItemSuggestion` accept this item? Not viewer-scoped, and
   * STRUCTURAL only: the 5-pending cap and 10/hour limit come back as errors on
   * submit, not from here.
   */
  canSuggest: boolean;
  name: string;
  description?: string;
  type: ItemType;
  brandId?: string;
  brandName?: string;
  storageState: StorageState;
  tags: string[];
  primaryUpc?: string;
  shelfLifeDays?: number;
  shelfLifeOpenedDays?: number;
  netWeight?: number;
  netWeightKind?: NetWeightKind;
  displayUnitId?: string;
  displayUnitName?: string;
  baseDimension?: BaseDimension;
  imageUrl?: string;
}

/** A unit or brand as the item takes it: a picked one's id, or a typed name. */
export type PickedOrTyped = { readonly id: string } | { readonly name: string };

/** What a person proposes to change on an item: each field only where it changed. */
export interface SuggestedItemChanges {
  readonly name?: string;
  readonly description?: string;
  readonly type?: ItemType;
  readonly storageState?: StorageState;
  /** Every tag the item carries after the change; empty removes them all. */
  readonly tags?: readonly string[];
  readonly primaryUpc?: string;
  readonly shelfLifeDays?: number;
  readonly shelfLifeOpenedDays?: number;
  /** The figure travels with its unit: changing either states both. */
  readonly netWeight?: {
    readonly value: number;
    readonly unit: PickedOrTyped;
    readonly kind: NetWeightKind;
  };
  readonly baseDimension?: BaseDimension;
  /** The brand it takes, found or made by name; it never drops one by itself. */
  readonly brand?: PickedOrTyped;
  /** The brand the new one replaces. */
  readonly replacesBrandId?: string;
}

export interface ItemChangesDiff {
  changes: SuggestedItemChanges;
  hasChanges: boolean;
}

type Draft<T> = { -readonly [K in keyof T]: T[K] };

/** Trim, then collapse empty strings to undefined so '' and absent compare equal. */
const norm = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

const dedupe = (tags: readonly string[]): string[] => [
  ...new Set(tags.map(tag => tag.trim()).filter(Boolean)),
];

/** Order- and duplicate-insensitive: re-ordering tags is not a change. */
const sameTagSet = (a: readonly string[], b: readonly string[]): boolean => {
  const left = dedupe(a);
  const right = dedupe(b);
  if (left.length !== right.length) return false;
  const rightSet = new Set(right);
  return left.every(tag => rightSet.has(tag));
};

/**
 * ONLY changed fields (an unchanged one reads to the admin as a request);
 * absent is "no change", so a removal goes in the note. Photos, categories and
 * the item's own units are not proposed here.
 */
export function buildSuggestibleItemChanges(
  original: EditableItemSnapshot,
  formData: AddItemFormData,
): ItemChangesDiff {
  const changes: Draft<SuggestedItemChanges> = {};

  const name = norm(formData.name);
  if (name && name !== norm(original.name)) changes.name = name;

  const description = norm(formData.description);
  if (description && description !== norm(original.description)) {
    changes.description = description;
  }

  if (formData.type && formData.type !== original.type) {
    changes.type = formData.type;
  }

  if (
    formData.storageState &&
    formData.storageState !== original.storageState
  ) {
    changes.storageState = formData.storageState;
  }
  // `tags` is prefilled, so an empty list genuinely means "remove them all" —
  // unlike the scalars above, [] is a meaningful value the server applies.
  const nextTags = dedupe(formData.tags ?? []);
  if (!sameTagSet(nextTags, original.tags)) changes.tags = nextTags;

  const primaryUpc = norm(formData.primaryUpc);
  if (primaryUpc && primaryUpc !== norm(original.primaryUpc)) {
    changes.primaryUpc = primaryUpc;
  }
  if (
    formData.shelfLifeDays != null &&
    formData.shelfLifeDays !== original.shelfLifeDays
  ) {
    changes.shelfLifeDays = formData.shelfLifeDays;
  }
  if (
    formData.shelfLifeOpenedDays != null &&
    formData.shelfLifeOpenedDays !== original.shelfLifeOpenedDays
  ) {
    changes.shelfLifeOpenedDays = formData.shelfLifeOpenedDays;
  }

  // An item holds one net weight but the form collects a list (dual-label
  // packaging), so only the first entry is diffable. Extra rows are ignored —
  // AddItemForm caps the list at one entry in edit modes.
  const netWeight = formData.netWeights?.[0];
  // A free-typed unit leaves `unitId` undefined, so the name goes instead (the
  // server finds-or-creates it); an explicit id wins. Diffing only the id would
  // drop a free-typed unit change silently.
  const unitName = norm(netWeight?.unitName);
  const unit: PickedOrTyped | undefined = netWeight?.unitId
    ? { id: netWeight.unitId }
    : unitName
    ? { name: unitName }
    : undefined;
  const unitChanged = netWeight?.unitId
    ? netWeight.unitId !== original.displayUnitId
    : !!unitName && unitName !== norm(original.displayUnitName);
  // The form's size is a package size, so a size sent says so: a product whose
  // figure was a serving would otherwise keep reading the new one as a serving.
  if (
    netWeight?.value != null &&
    unit &&
    (netWeight.value !== original.netWeight || unitChanged)
  ) {
    changes.netWeight = { value: netWeight.value, unit, kind: 'PACKAGE' };
  }
  if (
    formData.baseDimension &&
    formData.baseDimension !== original.baseDimension
  ) {
    changes.baseDimension = formData.baseDimension;
  }

  // A brand is a picked id, else a typed name the server finds or makes. Taking
  // one never drops the item's brand, so a replacement names the one it drops.
  const brandName = norm(formData.brandName);
  if (formData.brandId) {
    if (formData.brandId !== original.brandId) {
      changes.brand = { id: formData.brandId };
    }
  } else if (brandName && brandName !== norm(original.brandName)) {
    changes.brand = { name: brandName };
  }
  if (changes.brand && original.brandId) {
    changes.replacesBrandId = original.brandId;
  }

  return { changes, hasChanges: Object.keys(changes).length > 0 };
}

/** The scanned barcode's own pack, as the scan reported it. */
export interface ScannedPack {
  netWeight?: number;
  netWeightKind?: NetWeightKind;
  displayUnit?: { id: string; name: string };
  brandId?: string;
  brandName?: string;
}

/**
 * The snapshot a barcode correction diffs against: the item, with the scanned
 * barcode's own size and brand in place of the item's, so the form opens on
 * what the scan showed.
 */
export function withScannedPack(
  snapshot: EditableItemSnapshot,
  pack: ScannedPack,
): EditableItemSnapshot {
  return {
    ...snapshot,
    netWeight: pack.netWeight,
    netWeightKind: pack.netWeightKind,
    displayUnitId: pack.displayUnit?.id,
    displayUnitName: pack.displayUnit?.name,
    brandId: pack.brandId,
    brandName: pack.brandName,
  };
}

/** Prefill AddItemForm from the snapshot the diff will later compare against. */
export function buildInitialDataFromSnapshot(
  snapshot: EditableItemSnapshot,
): AddItemFormInitialData {
  return {
    name: snapshot.name,
    description: snapshot.description,
    upc: snapshot.primaryUpc,
    vendor: snapshot.brandName,
    brandId: snapshot.brandId,
    brandName: snapshot.brandName,
    imageUrl: snapshot.imageUrl,
    type: snapshot.type,
    storageState: snapshot.storageState,
    shelfLifeDays: snapshot.shelfLifeDays,
    shelfLifeOpenedDays: snapshot.shelfLifeOpenedDays,
    baseDimension: snapshot.baseDimension,
    tags: snapshot.tags,
    // Only a PACKAGE weight is a package size: a SERVING or REFERENCE seeded
    // here would be presented, and submitted, as one. An absent kind is PACKAGE,
    // the field's meaning before the API stated a kind.
    netWeights:
      snapshot.netWeight != null &&
      snapshot.displayUnitName &&
      (snapshot.netWeightKind ?? 'PACKAGE') === 'PACKAGE'
        ? [
            {
              value: snapshot.netWeight,
              unitName: snapshot.displayUnitName,
              unitId: snapshot.displayUnitId,
            },
          ]
        : undefined,
  };
}
