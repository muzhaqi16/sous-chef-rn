import {
  isEditMode,
  PAGES,
  requiresEditNote,
  type AddItemFormMode,
  type PageName,
} from '#features/catalog/domain/itemForm';
import type {
  AddItemSubmitPayload,
  SelectedImage,
} from '#features/catalog/types';
import { firstNonBlank } from '#domain/firstNonBlank';
import {
  BASE_DIMENSIONS,
  ITEM_TYPES,
  type AddItemFormInitialData,
  type BaseDimension,
  type ItemUnitRow,
  type NetWeightRow,
} from '#domain/items/createItemMapping';
import { STORAGE_STATES } from '#entities/pantryItem/domain/pantryItem';
import type { TranslationKey } from '#i18n';
import { formatNumberForInput } from '#utils/formatters/number';
import { parseDecimalInput } from '#utils/parseDecimalInput';
import {
  createItemSchema,
  suggestItemEditSchema,
  type CreateItemFormData,
} from './itemValidation';

// --- What each page asks -----------------------------------------------------

/** A field asked for on its own, one input each. */
export type ItemFormField =
  | 'name'
  | 'description'
  | 'vendor'
  | 'type'
  | 'upc'
  | 'sku'
  | 'storeName'
  | 'storageState'
  | 'shelfLifeDays'
  | 'shelfLifeOpenedDays'
  | 'baseDimension'
  | 'tags'
  | 'isFoodStampItem'
  | 'isFsaEligible'
  | 'editReason';

/** A field asked for as a list of rows. */
export type ItemRowsField = 'netWeights' | 'units';

interface PageFields {
  primary: readonly ItemFormField[];
  /** Under "More options". */
  advanced: readonly ItemFormField[];
  rows: readonly ItemRowsField[];
}

/** What each page asks for, in order. */
export function pageFields(
  mode: AddItemFormMode,
): Record<PageName, PageFields> {
  const editing = isEditMode(mode);
  const basics: ItemFormField[] = ['name', 'description', 'vendor'];
  return {
    Basics: {
      // The note leads on the review path — burying a required field on the last
      // page inside "More options" would block submit with no visible cause.
      primary: requiresEditNote(mode) ? ['editReason', ...basics] : basics,
      advanced: [],
      rows: [],
    },
    Product: {
      primary: ['type', 'upc'],
      // SKU/store are create-only: Item.storeSkus is a connection the form
      // never loads, so an edit can't tell an addition from a duplicate.
      advanced: editing ? [] : ['sku', 'storeName'],
      rows: [],
    },
    Storage: {
      primary: ['storageState', 'shelfLifeDays'],
      advanced: ['shelfLifeOpenedDays', 'baseDimension'],
      rows: [],
    },
    Inventory: {
      primary: [],
      advanced: ['tags', 'isFoodStampItem', 'isFsaEligible'],
      // Units are not asked for while editing: Item.units can't be round-tripped
      // into rows, so an empty list would read as "remove every unit" rather
      // than "left untouched".
      rows: editing ? ['netWeights'] : ['netWeights', 'units'],
    },
  };
}

/** The index of the page that asks for a field; undefined when none does. */
export function pageAsking(
  field: string,
  mode: AddItemFormMode,
): number | undefined {
  const pages = pageFields(mode);
  const index = PAGES.findIndex(page => {
    const { primary, advanced, rows } = pages[page];
    return [...primary, ...advanced, ...rows].some(name => name === field);
  });
  return index >= 0 ? index : undefined;
}

/** The dimensions the picker offers after "none", in its order. */
export const DIMENSION_CHOICES: readonly BaseDimension[] = [
  'VOLUME',
  'MASS',
  'COUNT',
];

/** What the form says it does, by mode. */
export const MODE_COPY: Record<
  AddItemFormMode,
  {
    title: TranslationKey<'catalog'>;
    subtitle: (hasBarcode: boolean) => TranslationKey<'catalog'>;
    buttonLabel: TranslationKey<'catalog'>;
  }
> = {
  create: {
    title: 'addItemForm.modes.create.title',
    subtitle: hasBarcode =>
      hasBarcode
        ? 'addItemForm.modes.create.subtitleScanned'
        : 'addItemForm.modes.create.subtitle',
    buttonLabel: 'labels.addItem',
  },
  edit: {
    title: 'labels.suggestEdit',
    subtitle: () => 'addItemForm.modes.edit.subtitle',
    buttonLabel: 'addItemForm.modes.edit.button',
  },
  // Same form as `edit`, but the caller resolved that this user may write
  // straight through, so the wording promises an immediate change.
  directEdit: {
    title: 'labels.editItem',
    subtitle: () => 'addItemForm.modes.directEdit.subtitle',
    buttonLabel: 'labels.saveChanges',
  },
  variant: {
    title: 'addItemForm.modes.variant.title',
    subtitle: () => 'addItemForm.modes.variant.subtitle',
    buttonLabel: 'addItemForm.modes.variant.button',
  },
};

/** The rules an entry is held to: a suggestion's note is mandatory. */
export const itemFormSchema = (mode: AddItemFormMode) =>
  requiresEditNote(mode) ? suggestItemEditSchema : createItemSchema;

// --- Rows, as typed and as the form holds them -------------------------------

/** A net weight's row, as typed. */
export interface NetWeightEntry {
  id: string;
  value?: string;
  unitId?: string;
  unitName?: string;
}

/** A unit's row, as typed. */
export interface UnitEntry {
  id: string;
  unitId?: string;
  unitName?: string;
  packageSize?: string;
  isDefault?: boolean;
  contentUnitId?: string;
  contentUnitName?: string;
}

/**
 * Editor rows → the shape `createItemSchema` validates. An empty row (the one
 * "Add" just made) is dropped; a half-filled one is KEPT for the schema to
 * refuse, and a blank weight becomes `NaN`, which the number rule reports.
 */
export const toNetWeightInputs = (
  entries: readonly NetWeightEntry[],
): NonNullable<CreateItemFormData['netWeights']> =>
  entries
    .filter(entry => firstNonBlank(entry.value, entry.unitName) !== undefined)
    .map(entry => ({
      value: parseDecimalInput(entry.value),
      unitName: entry.unitName?.trim() ?? '',
      ...(entry.unitId ? { unitId: entry.unitId } : {}),
    }));

/** An edit's opening rows, seeding the editor AND the form field: an untouched
 *  save drops a value only the editor holds. In the DEVICE separator, which
 *  `parseDecimalInput` reads back; on a comma device a "." groups thousands. */
export const seedNetWeightRows = (
  initialData: AddItemFormInitialData | undefined,
): NetWeightEntry[] =>
  (initialData?.netWeights ?? []).map((netWeight, index) => ({
    id: `nw-initial-${index}`,
    value: formatNumberForInput(netWeight.value),
    unitName: netWeight.unitName,
    unitId: netWeight.unitId,
  }));

/** The first row carries `isDefault`, so order is the declaration. */
export const toUnitInputs = (
  entries: readonly UnitEntry[],
): NonNullable<CreateItemFormData['units']> =>
  entries
    .filter(entry => firstNonBlank(entry.unitId, entry.unitName) !== undefined)
    .map((entry, index) => ({
      unitId: firstNonBlank(entry.unitId),
      unitName: firstNonBlank(entry.unitName),
      isDefault: index === 0,
      packageSize: entry.packageSize
        ? parseDecimalInput(entry.packageSize)
        : undefined,
      contentUnitId: firstNonBlank(entry.contentUnitId),
      contentUnitName: firstNonBlank(entry.contentUnitName),
    }));

/**
 * The first message inside an array field's error tree. The rows are few and
 * adjacent, and the array error's index stops addressing an editor row once
 * empty rows are dropped — so the list reports one message, not one per row.
 */
export const firstMessage = (error: unknown): string | undefined => {
  if (!error || typeof error !== 'object') return undefined;
  if ('message' in error && typeof error.message === 'string') {
    return error.message;
  }
  for (const value of Object.values(error)) {
    const found = firstMessage(value);
    if (found) return found;
  }
  return undefined;
};

// --- What the form opens on --------------------------------------------------

/** A scan of 8, 12, 13 or 14 digits is a barcode; anything else a store's SKU. */
export const detectScanType = (scanned: string): 'barcode' | 'sku' =>
  /^\d{8}(\d{4,6})?$/.test(scanned) ? 'barcode' : 'sku';

interface OpensOn {
  barcode?: string;
  /** What was scanned, a barcode or a SKU. */
  scannedValue?: string;
  initialData?: AddItemFormInitialData;
}

/** What a code fills in: the scan by its kind, else the barcode handed in. */
const codeValues = ({
  barcode,
  scannedValue,
}: OpensOn): Partial<CreateItemFormData> => {
  if (!scannedValue) return barcode ? { upc: barcode } : {};
  return detectScanType(scannedValue) === 'barcode'
    ? { upc: scannedValue }
    : { sku: scannedValue };
};

/** The form as it opens: a new food kept in the cupboard, over what is known. */
export function itemFormValues(opensOn: OpensOn): CreateItemFormData {
  const values: CreateItemFormData = {
    name: '',
    description: '',
    sku: '',
    upc: '',
    categoryIds: [],
    units: [],
    netWeights: toNetWeightInputs(seedNetWeightRows(opensOn.initialData)),
    imageUrl: '',
    tags: [],
    storageState: 'AMBIENT',
    type: 'FOOD',
    shelfLifeDays: undefined,
    shelfLifeOpenedDays: undefined,
    baseDimension: '',
    vendor: '',
    brandId: '',
    storeName: '',
    storeId: '',
    isFoodStampItem: false,
    isFsaEligible: false,
    editReason: '',
    ...codeValues(opensOn),
  };

  const { initialData } = opensOn;
  if (!initialData) return values;
  if (initialData.name) values.name = initialData.name;
  if (initialData.description) values.description = initialData.description;
  if (initialData.upc) values.upc = initialData.upc;
  if (initialData.brandId) values.brandId = initialData.brandId;
  if (initialData.vendor) values.vendor = initialData.vendor;
  if (initialData.imageUrl) values.imageUrl = initialData.imageUrl;
  const type = ITEM_TYPES.find(value => value === initialData.type);
  if (type) values.type = type;
  const storageState = STORAGE_STATES.find(
    value => value === initialData.storageState,
  );
  if (storageState) values.storageState = storageState;
  if (initialData.shelfLifeDays != null)
    values.shelfLifeDays = initialData.shelfLifeDays;
  if (initialData.shelfLifeOpenedDays != null)
    values.shelfLifeOpenedDays = initialData.shelfLifeOpenedDays;
  const baseDimension = BASE_DIMENSIONS.find(
    value => value === initialData.baseDimension,
  );
  if (baseDimension) values.baseDimension = baseDimension;
  if (initialData.tags) values.tags = initialData.tags;
  if (initialData.categoryIds) values.categoryIds = initialData.categoryIds;
  return values;
}

// --- What a save sends -------------------------------------------------------

type ResolveUnitId = (
  id: string | null,
  text: string,
) => Promise<string | null>;

type UnitRowsOrUnknown =
  | { netWeights: NetWeightRow[]; units: ItemUnitRow[] }
  | { unknownUnitIn: ItemRowsField };

/**
 * The rows as submitted, each unit by id: the one picked, else the one its
 * text names, as the API takes no other word; else the rows that name no unit.
 */
async function unitRowsById(
  data: Pick<CreateItemFormData, ItemRowsField>,
  resolveUnitId: ResolveUnitId,
): Promise<UnitRowsOrUnknown> {
  const netWeights: NetWeightRow[] = [];
  for (const row of data.netWeights ?? []) {
    const unitId = await resolveUnitId(row.unitId ?? null, row.unitName);
    if (!unitId) return { unknownUnitIn: 'netWeights' };
    netWeights.push({ ...row, unitId });
  }
  const units: ItemUnitRow[] = [];
  for (const row of data.units ?? []) {
    const unitId = await resolveUnitId(row.unitId ?? null, row.unitName ?? '');
    if (!unitId) return { unknownUnitIn: 'units' };
    const contentUnitId =
      row.contentUnitId ??
      (row.contentUnitName
        ? await resolveUnitId(null, row.contentUnitName)
        : undefined);
    if (contentUnitId === null) return { unknownUnitIn: 'units' };
    units.push({ ...row, unitId, contentUnitId });
  }
  return { netWeights, units };
}

const unlessEmpty = <T>(list: T[]): T[] | undefined =>
  list.length > 0 ? list : undefined;

/** The tags typed, with the ones the two eligibility boxes stand for. */
const submittedTags = (data: CreateItemFormData): string[] => [
  ...(data.tags ?? []).filter((tag): tag is string => Boolean(tag)),
  ...(data.isFoodStampItem ? ['food-stamp-eligible'] : []),
  ...(data.isFsaEligible ? ['fsa-eligible'] : []),
];

/**
 * What a valid form sends, a blank field left out; or the rows whose unit text
 * no unit has, which the person has to put right first.
 */
export async function itemSubmission(
  data: CreateItemFormData,
  selectedImages: SelectedImage[],
  resolveUnitId: ResolveUnitId,
): Promise<
  { payload: AddItemSubmitPayload } | { unknownUnitIn: ItemRowsField }
> {
  const rows = await unitRowsById(data, resolveUnitId);
  if ('unknownUnitIn' in rows) return rows;
  return {
    payload: {
      name: data.name,
      description: firstNonBlank(data.description),
      type: data.type ?? undefined,
      brandId: firstNonBlank(data.brandId),
      brandName: firstNonBlank(data.vendor),
      storageState: data.storageState ?? undefined,
      categoryIds: unlessEmpty(data.categoryIds ?? []),
      tags: unlessEmpty(submittedTags(data)),
      primaryUpc: firstNonBlank(data.upc),
      shelfLifeDays: data.shelfLifeDays ?? undefined,
      shelfLifeOpenedDays: data.shelfLifeOpenedDays ?? undefined,
      imageUrl: firstNonBlank(data.imageUrl),
      netWeights: unlessEmpty(rows.netWeights),
      units: unlessEmpty(rows.units),
      sku: firstNonBlank(data.sku),
      storeId: firstNonBlank(data.storeId),
      baseDimension:
        data.baseDimension === '' ? undefined : data.baseDimension ?? undefined,
      editReason: firstNonBlank(data.editReason),
      selectedImages,
    },
  };
}
