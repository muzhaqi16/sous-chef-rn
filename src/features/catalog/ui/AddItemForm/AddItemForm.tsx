import React, { useEffect, useState } from 'react';
import type { AddItemFieldRefusal } from '#features/catalog/types';
import { useTranslation } from '#i18n';
import { errorService } from '#services/errorService';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useForm, type FieldErrors, type Resolver } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import type { CreateItemFormData } from '#features/catalog/utils/itemValidation';
import {
  createItemSchema,
  suggestItemEditSchema,
} from '#features/catalog/utils/itemValidation';
import { MultiImagePicker } from '#features/catalog/components/MultiImagePicker';
import type {
  AddItemSubmitPayload,
  SelectedImage,
} from '#features/catalog/types';
import {
  UnitEntryList,
  type UnitEntry,
} from '#features/catalog/ui/UnitEntryList/UnitEntryList';
import { useResolveUnit } from '#features/catalog/hooks/useResolveUnit';
import type {
  ItemUnitRow,
  NetWeightRow,
} from '#domain/items/createItemMapping';
import { DropdownStack } from '#components/atoms/DropdownStack';
import {
  NetWeightEntryList,
  type NetWeightEntry,
} from '#features/catalog/ui/NetWeightEntryList/NetWeightEntryList';
import { DynamicFormFields } from '#components/molecules/DynamicFormFields';
import {
  BASE_DIMENSIONS,
  ITEM_TYPES,
  type AddItemFormInitialData,
} from '#domain/items/createItemMapping';
import { STORAGE_STATES } from '#entities/pantryItem/domain/pantryItem';
import { PageIndicator } from '#components/molecules/PageIndicator/PageIndicator';
import { CollapsibleSection } from '#components/molecules/CollapsibleSection';
import { Text } from '#components/atoms/Text';
import { reportValidationErrors } from '#utils/validation/common';
import { BarcodeInfo } from './BarcodeInfo';
import { parseDecimalInput } from '#utils/parseDecimalInput';
import { formatNumberForInput } from '#utils/formatters/number';
import { firstNonBlank } from '#domain/firstNonBlank';
import {
  type PageName,
  PAGES,
  PAGE_LABEL_KEYS,
  detectScanType,
  buildTabFieldGroups,
  isEditMode,
  requiresEditNote,
  MODE_CONFIG,
} from './fields';
import { catalogTestIDs } from '#features/catalog/testIDs';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';

/**
 * `edit` proposes changes for admin review (createItemSuggestion); `directEdit`
 * writes them straight through (updateItem). They render identically — the
 * caller picks with `writesItemDirectly`, and only the wording differs.
 */
export type AddItemFormMode = 'create' | 'edit' | 'variant' | 'directEdit';

/**
 * Editor rows → the shape `createItemSchema` validates. An empty row (the one
 * "Add" just made) is dropped; a half-filled one is KEPT for the schema to
 * refuse, and a blank weight becomes `NaN`, which the number rule reports.
 */
const toNetWeightInputs = (
  entries: NetWeightEntry[],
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
const seedNetWeightRows = (
  initialData: AddItemFormInitialData | undefined,
): NetWeightEntry[] =>
  (initialData?.netWeights ?? []).map((netWeight, index) => ({
    id: `nw-initial-${index}`,
    value: formatNumberForInput(netWeight.value),
    unitName: netWeight.unitName,
    unitId: netWeight.unitId,
  }));

/** The first row carries `isDefault`, so order is the declaration. */
const toUnitInputs = (
  entries: UnitEntry[],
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
const firstMessage = (error: unknown): string | undefined => {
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

type UnitRowsOrUnknown =
  | { netWeights: NetWeightRow[]; units: ItemUnitRow[] }
  | { field: 'netWeights' | 'units'; word: string };

/**
 * The rows as submitted, each unit by id: the one picked, else the one its
 * text names, as the API takes no other word; else the first word no unit has.
 */
async function unitRowsById(
  data: Pick<CreateItemFormData, 'netWeights' | 'units'>,
  resolveUnitId: (id: string | null, text: string) => Promise<string | null>,
): Promise<UnitRowsOrUnknown> {
  const netWeights: NetWeightRow[] = [];
  for (const row of data.netWeights ?? []) {
    const unitId = await resolveUnitId(row.unitId ?? null, row.unitName);
    if (!unitId) return { field: 'netWeights', word: row.unitName };
    netWeights.push({ ...row, unitId });
  }
  const units: ItemUnitRow[] = [];
  for (const row of data.units ?? []) {
    const unitId = await resolveUnitId(row.unitId ?? null, row.unitName ?? '');
    if (!unitId) return { field: 'units', word: row.unitName ?? '' };
    const contentText = row.contentUnitName ?? '';
    const contentUnitId =
      row.contentUnitId ??
      (contentText ? await resolveUnitId(null, contentText) : undefined);
    if (contentUnitId === null) return { field: 'units', word: contentText };
    units.push({ ...row, unitId, contentUnitId });
  }
  return { netWeights, units };
}

interface AddItemFormProps {
  barcode?: string;
  format?: string;
  scannedValue?: string; // The actual scanned value (could be barcode or SKU)
  /** Resolves with a refusal to show on its field, or with nothing. */
  onSubmit: (
    formData: AddItemSubmitPayload,
  ) => Promise<AddItemFieldRefusal | void>;
  onClose: () => void;
  loading?: boolean;
  enableAutocomplete?: boolean;
  mode?: AddItemFormMode;
  initialData?: AddItemFormInitialData;
  /** Shows a barcode icon on the UPC field that calls this. The caller opens a
   *  scanner and hands the code back through `initialData.upc`, which the form
   *  sets on change. */
  onScanUpc?: () => void;
}

const AddItemForm: React.FC<AddItemFormProps> = ({
  barcode,
  format,
  scannedValue,
  onSubmit,
  onClose,
  loading = false,
  mode = 'create',
  initialData,
  onScanUpc,
}) => {
  const [selectedBrandId, setSelectedBrandId] = useState<string | null>(null);
  const [seededBrandId, setSeededBrandId] = useState<string | undefined>(
    undefined,
  );
  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(null);

  const [selectedImages, setSelectedImages] = useState<SelectedImage[]>([]);
  const [unitEntries, setUnitEntries] = useState<UnitEntry[]>([]);
  const [netWeightEntries, setNetWeightEntries] = useState<NetWeightEntry[]>(
    () => seedNetWeightRows(initialData),
  );

  const [currentPage, setCurrentPage] = useState(0);
  const [advancedExpanded, setAdvancedExpanded] = useState<
    Record<PageName, boolean>
  >({
    Basics: false,
    Product: false,
    Storage: false,
    Inventory: false,
  });

  const { t } = useTranslation();
  const { resolveUnitId } = useResolveUnit();
  const modeConfig = MODE_CONFIG[mode];
  const editing = isEditMode(mode);

  const getInitialValues = (): CreateItemFormData => {
    const values: CreateItemFormData = {
      name: '',
      description: '',
      sku: '',
      upc: '',
      categoryIds: [],
      units: [],
      netWeights: toNetWeightInputs(seedNetWeightRows(initialData)),
      imageUrl: '',
      tags: [],
      storageState: 'AMBIENT',
      type: 'FOUNDATION',
      shelfLifeDays: undefined,
      shelfLifeOpenedDays: undefined,
      baseDimension: '',
      vendor: '',
      storeName: '',
      isFoodStampItem: false,
      isFsaEligible: false,
      editReason: '',
    };

    if (scannedValue) {
      const scanType = detectScanType(scannedValue);
      if (scanType === 'barcode') {
        values.upc = scannedValue;
      } else {
        values.sku = scannedValue;
      }
    } else if (barcode) {
      values.upc = barcode;
    }

    if (initialData) {
      if (initialData.name) values.name = initialData.name;
      if (initialData.description) values.description = initialData.description;
      if (initialData.upc) values.upc = initialData.upc;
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
    }

    return values;
  };

  // Once per incoming brandId: re-seeding would undo the null
  // BrandAutocompleteField sets when the user types a different brand, pinning
  // the original brand id to the new name.
  if (initialData?.brandId && seededBrandId !== initialData.brandId) {
    setSeededBrandId(initialData.brandId);
    setSelectedBrandId(initialData.brandId);
  }

  const TAB_FIELDS = buildTabFieldGroups(
    t,
    setSelectedBrandId,
    setSelectedStoreId,
    mode,
    onScanUpc,
  );
  const fieldsOn = (page: PageName) => {
    const { primary, advanced } = TAB_FIELDS[page];
    return [...primary, ...advanced];
  };

  const {
    control,
    handleSubmit,
    setValue,
    setError,
    formState: { errors, isDirty },
  } = useForm<CreateItemFormData>({
    // Only the review path mandates a note — see `requiresEditNote`.
    resolver: yupResolver(
      requiresEditNote(mode) ? suggestItemEditSchema : createItemSchema,
    ) as Resolver<CreateItemFormData>,
    defaultValues: getInitialValues(),
    mode: 'onChange',
  });
  useSheetUnsavedInput(isDirty);

  useEffect(() => {
    if (initialData?.upc) {
      setValue('upc', initialData.upc, { shouldValidate: true });
    }
  }, [initialData?.upc, setValue]);

  // The editor rows are the form's `netWeights` / `units` fields. Written on
  // every change rather than at submit: a field the resolver cannot see makes
  // its rules unreachable.
  const handleNetWeightEntriesChanged = (entries: NetWeightEntry[]) => {
    setNetWeightEntries(entries);
    setValue('netWeights', toNetWeightInputs(entries), {
      shouldValidate: true,
      shouldDirty: true,
    });
  };

  const handleUnitEntriesChanged = (entries: UnitEntry[]) => {
    setUnitEntries(entries);
    setValue('units', toUnitInputs(entries), {
      shouldValidate: true,
      shouldDirty: true,
    });
  };

  const netWeightsError = firstMessage(errors.netWeights);
  const unitsError = firstMessage(errors.units);

  const handleFormSubmit = async (data: CreateItemFormData) => {
    let tags: string[] = [];
    if (data.tags) {
      if (Array.isArray(data.tags)) {
        tags = data.tags.filter((tag): tag is string => Boolean(tag));
      } else if (typeof data.tags === 'string') {
        tags = (data.tags as string)
          .split(',')
          .map((tag: string) => tag.trim())
          .filter(Boolean);
      }
    }

    const systemTags: string[] = [];
    if (data.isFoodStampItem) {
      systemTags.push('food-stamp-eligible');
    }
    if (data.isFsaEligible) {
      systemTags.push('fsa-eligible');
    }

    let brandId: string | undefined;
    let brandName: string | undefined;
    if (selectedBrandId) {
      brandId = selectedBrandId;
      brandName = data.vendor;
    } else if (data.vendor) {
      brandName = data.vendor;
    }

    const rows = await unitRowsById(data, resolveUnitId);
    if ('word' in rows) {
      openPageOf(rows.field);
      setError(rows.field, {
        message: t('itemForm.unknownUnit', { unit: rows.word }),
      });
      return;
    }
    const { netWeights, units } = rows;

    const allTags =
      tags.length > 0 || systemTags.length > 0
        ? [...tags, ...systemTags]
        : undefined;

    const processedData: AddItemSubmitPayload = {
      name: data.name,
      description: firstNonBlank(data.description),
      type: data.type ?? undefined,
      brandId,
      brandName: firstNonBlank(brandName),
      storageState: data.storageState ?? undefined,
      categoryIds:
        data.categoryIds && data.categoryIds.length > 0
          ? data.categoryIds
          : undefined,
      tags: allTags,
      primaryUpc: firstNonBlank(data.upc),
      shelfLifeDays: data.shelfLifeDays ?? undefined,
      shelfLifeOpenedDays: data.shelfLifeOpenedDays ?? undefined,
      imageUrl: firstNonBlank(data.imageUrl),
      netWeights: netWeights.length > 0 ? netWeights : undefined,
      units: units.length > 0 ? units : undefined,
      sku: firstNonBlank(data.sku),
      storeId: selectedStoreId ?? undefined,
      baseDimension:
        data.baseDimension === '' ? undefined : data.baseDimension ?? undefined,
      editReason: firstNonBlank(data.editReason),
      selectedImages,
    };

    const refusal = await onSubmit(processedData);
    if (!refusal) return;
    openPageOf(refusal.field);
    setError(refusal.field, { type: 'server', message: refusal.message });
  };

  // The entry lists are form fields drawn outside TAB_FIELDS, on Inventory.
  const openPageOf = (field: string) => {
    const page =
      field === 'netWeights' || field === 'units'
        ? PAGES.indexOf('Inventory')
        : PAGES.findIndex(name => fieldsOn(name).some(f => f.name === field));
    if (page >= 0) setCurrentPage(page);
  };

  // Save is never disabled: a failing field, even one prefilled and never
  // touched, shows its message, and the form opens the first one's page.
  const handleInvalid = (formErrors: FieldErrors<CreateItemFormData>) => {
    reportValidationErrors(formErrors);
    const [firstField] = Object.keys(formErrors);
    if (firstField !== undefined) openPageOf(firstField);
  };

  const activePage = PAGES[currentPage] ?? PAGES[0];
  const activeTab = TAB_FIELDS[activePage];
  const toggleAdvanced = (page: PageName) =>
    setAdvancedExpanded(prev => ({ ...prev, [page]: !prev[page] }));

  // Per-tab error detection — drives the red dot on PageIndicator and
  // auto-expansion of "More options" when an errored field lives inside it.
  // react-hook-form deletes a field's key when its error clears.
  const fieldHasError = (name: string) => name in errors;
  const tabHasError = (page: PageName) =>
    fieldsOn(page).some(f => fieldHasError(String(f.name)));
  const advancedHasError = activeTab.advanced.some(f =>
    fieldHasError(String(f.name)),
  );
  const indicatorPages = PAGES.map(page => ({
    label: t(PAGE_LABEL_KEYS[page]),
    hasError: tabHasError(page),
  }));
  const showAdvanced = advancedExpanded[activePage] || advancedHasError;

  return (
    <>
      <SheetHeaderSlot>
        <SheetHeader
          title={t(modeConfig.title)}
          onClose={onClose}
          leadingTestID={catalogTestIDs.addItemFormClose}
          confirm={{
            onPress: () => {
              void handleSubmit(handleFormSubmit, handleInvalid)();
            },
            accessibilityLabel: t(modeConfig.buttonLabel),
            loading,
            testID: catalogTestIDs.addItemFormSubmit,
          }}
        />
      </SheetHeaderSlot>
      <Text
        role="caption"
        tone="secondary"
        testID={catalogTestIDs.addItemFormSubtitle}
      >
        {t(modeConfig.subtitle(!!barcode))}
      </Text>

      <BarcodeInfo
        scannedValue={scannedValue}
        barcode={barcode}
        format={format}
      />

      <PageIndicator
        pages={indicatorPages}
        currentPage={currentPage}
        onPagePress={setCurrentPage}
      />

      {/* Explicit zIndex + collapsable so inline dropdowns near the bottom of
          the form paint above the sibling submit-button container. */}
      <View style={styles.form} collapsable={false}>
        {activeTab.primary.length > 0 && (
          <DynamicFormFields
            fields={activeTab.primary}
            control={control}
            errors={errors}
          />
        )}

        {activePage === 'Basics' && (
          <View>
            <MultiImagePicker
              images={selectedImages}
              onImagesChanged={setSelectedImages}
              onError={error => {
                errorService.reportError(error, { operation: 'selectImage' });
              }}
              disabled={loading}
              /* Every mode but `edit` writes as the owner: photos land APPROVED
                 and `shouldMakePrimary` holds. On a suggestion they land PENDING and
                 the server ignores it; a star would promise an ungranted hero. */
              allowPrimarySelection={!requiresEditNote(mode)}
            />
            {requiresEditNote(mode) && (
              <Text role="caption" tone="secondary" style={styles.notice}>
                {t('suggestItemEdit.photoNotice')}
              </Text>
            )}
          </View>
        )}

        {activePage === 'Inventory' && (
          <DropdownStack>
            <View>
              <NetWeightEntryList
                entries={netWeightEntries}
                onEntriesChanged={handleNetWeightEntriesChanged}
                disabled={loading}
                maxEntries={editing ? 1 : undefined}
              />
              {!!netWeightsError && (
                <Text role="error" tone="error">
                  {netWeightsError}
                </Text>
              )}
            </View>
            {/* Units are hidden while editing: Item.units can't be round-tripped
                into UnitEntry rows, so an empty list would read as "remove every
                unit" rather than "left untouched". */}
            {!editing && (
              <View>
                <UnitEntryList
                  entries={unitEntries}
                  onEntriesChanged={handleUnitEntriesChanged}
                  disabled={loading}
                />
                {!!unitsError && (
                  <Text role="error" tone="error">
                    {unitsError}
                  </Text>
                )}
              </View>
            )}
          </DropdownStack>
        )}

        {activeTab.advanced.length > 0 && (
          <CollapsibleSection
            title={t('labels.moreOptions')}
            expanded={showAdvanced}
            onToggle={() => toggleAdvanced(activePage)}
          >
            <DynamicFormFields
              fields={activeTab.advanced}
              control={control}
              errors={errors}
            />
          </CollapsibleSection>
        )}
      </View>
    </>
  );
};

const styles = StyleSheet.create(theme => ({
  // A stack: its sections, and "More options" with what it reveals.
  form: {
    gap: theme.layout.stackGap,
    zIndex: theme.zIndex.raised,
  },
  notice: {
    marginTop: theme.spacing.sm,
  },
}));

export default AddItemForm;
