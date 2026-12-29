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
 * The pre-edit original `buildItemChanges` diffs against. Source it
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
   * Does `createItemEditSuggestion` accept this item? Not viewer-scoped, and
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

/** A brand as the item takes it: a picked one's id, or a typed name. */
export type PickedOrTyped = { readonly id: string } | { readonly name: string };

/**
 * What a person changes on an item: each field only where it changed, null
 * where they emptied one of their own item's.
 */
export interface ItemChanges {
  readonly name?: string;
  readonly description?: string | null;
  readonly type?: ItemType;
  readonly storageState?: StorageState;
  /** Every tag the item carries after the change; empty removes them all. */
  readonly tags?: readonly string[];
  readonly primaryUpc?: string | null;
  readonly shelfLifeDays?: number | null;
  readonly shelfLifeOpenedDays?: number | null;
  /** The figure travels with its unit: changing either states both. */
  readonly netWeight?: {
    readonly value: number;
    readonly unit: { readonly id: string };
    readonly kind: NetWeightKind;
  } | null;
  readonly baseDimension?: BaseDimension | null;
  /** The brand it takes, found or made by name; it never drops one by itself. */
  readonly brand?: PickedOrTyped;
  /** The brand the new one replaces, or the one taken off. */
  readonly replacesBrandId?: string;
}

export interface ItemChangesDiff {
  changes: ItemChanges;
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

/** Only a PACKAGE weight is a package size, the one the form opens on. */
const isPackageSize = (snapshot: EditableItemSnapshot): boolean =>
  snapshot.netWeight != null &&
  !!snapshot.displayUnitName &&
  // An absent kind is PACKAGE, the field's meaning before the API stated one.
  (snapshot.netWeightKind ?? 'PACKAGE') === 'PACKAGE';

/**
 * ONLY changed fields: an unchanged one reads to the admin as a request. An
 * emptied one is null where `mayClear`, a write to the person's own item; a
 * suggestion states no removal, which goes in its note. Photos, categories and
 * the item's own units are not proposed here.
 */
export function buildItemChanges(
  original: EditableItemSnapshot,
  formData: AddItemFormData,
  { mayClear }: { mayClear: boolean },
): ItemChangesDiff {
  const changes: Draft<ItemChanges> = {};
  /** What a field becomes; undefined where the edit says nothing of it. */
  const changed = <T>(now: T | null | undefined, was: T | undefined) => {
    if (now == null) return mayClear && was !== undefined ? null : undefined;
    return now === was ? undefined : now;
  };

  const name = norm(formData.name);
  if (name && name !== norm(original.name)) changes.name = name;

  const description = changed(
    norm(formData.description),
    norm(original.description),
  );
  if (description !== undefined) changes.description = description;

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

  const primaryUpc = changed(
    norm(formData.primaryUpc),
    norm(original.primaryUpc),
  );
  if (primaryUpc !== undefined) changes.primaryUpc = primaryUpc;
  const shelfLife = changed(formData.shelfLifeDays, original.shelfLifeDays);
  if (shelfLife !== undefined) changes.shelfLifeDays = shelfLife;
  const shelfLifeOpened = changed(
    formData.shelfLifeOpenedDays,
    original.shelfLifeOpenedDays,
  );
  if (shelfLifeOpened !== undefined) {
    changes.shelfLifeOpenedDays = shelfLifeOpened;
  }

  // An item holds one net weight but the form collects a list (dual-label
  // packaging), so only the first entry is diffable. Extra rows are ignored —
  // AddItemForm caps the list at one entry in edit modes.
  const netWeight = formData.netWeights?.[0];
  // The form's size is a package size, so a size sent says so: a product whose
  // figure was a serving would otherwise keep reading the new one as a serving.
  if (
    netWeight &&
    (netWeight.value !== original.netWeight ||
      netWeight.unitId !== original.displayUnitId)
  ) {
    changes.netWeight = {
      value: netWeight.value,
      unit: { id: netWeight.unitId },
      kind: 'PACKAGE',
    };
  } else if (!netWeight && mayClear && isPackageSize(original)) {
    changes.netWeight = null;
  }
  const baseDimension = changed(formData.baseDimension, original.baseDimension);
  if (baseDimension !== undefined) changes.baseDimension = baseDimension;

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
  const takesBrandOff = mayClear && !formData.brandId && !brandName;
  if ((changes.brand || takesBrandOff) && original.brandId) {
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
    // A SERVING or REFERENCE seeded here would be presented, and submitted, as
    // a package size.
    netWeights:
      snapshot.netWeight != null &&
      snapshot.displayUnitName &&
      isPackageSize(snapshot)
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
