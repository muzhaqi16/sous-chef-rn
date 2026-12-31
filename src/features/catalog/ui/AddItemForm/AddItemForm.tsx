import React, { useEffect, useEffectEvent, useState } from 'react';
import type { AddItemFieldRefusal } from '#features/catalog/types';
import { useTranslation } from '#i18n';
import { errorService } from '#services/errorService';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useForm, type FieldErrors, type Resolver } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import type { CreateItemFormData } from '#features/catalog/utils/itemValidation';
import {
  firstMessage,
  itemFormSchema,
  itemFormValues,
  itemSubmission,
  MODE_COPY,
  pageAsking,
  pageFields,
  seedNetWeightRows,
  toNetWeightInputs,
  toUnitInputs,
  type ItemFormField,
  type ItemRowsField,
  type NetWeightEntry,
  type UnitEntry,
} from '#features/catalog/utils/addItemFormConfig';
import {
  maxNetWeights,
  PAGE_LABEL_KEYS,
  PAGES,
  picksMainPhoto,
  requiresEditNote,
  type AddItemFormMode,
  type PageName,
} from '#features/catalog/domain/itemForm';
import { MultiImagePicker } from '#features/catalog/components/MultiImagePicker';
import type {
  AddItemSubmitPayload,
  SelectedImage,
} from '#features/catalog/types';
import { UnitEntryList } from '#features/catalog/ui/UnitEntryList/UnitEntryList';
import { useResolveUnit } from '#features/catalog/hooks/useResolveUnit';
import { DropdownStack } from '#components/atoms/DropdownStack';
import { NetWeightEntryList } from '#features/catalog/ui/NetWeightEntryList/NetWeightEntryList';
import { DynamicFormFields } from '#components/molecules/DynamicFormFields';
import type { AddItemFormInitialData } from '#domain/items/createItemMapping';
import { PageIndicator } from '#components/molecules/PageIndicator/PageIndicator';
import { CollapsibleSection } from '#components/molecules/CollapsibleSection';
import { Text } from '#components/atoms/Text';
import { reportValidationErrors } from '#utils/validation/common';
import { BarcodeInfo } from './BarcodeInfo';
import { buildFields } from './fields';
import { catalogTestIDs } from '#features/catalog/testIDs';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';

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

  const { t } = useTranslation('catalog');
  const { resolveUnitId } = useResolveUnit();
  const copy = MODE_COPY[mode];

  const {
    control,
    handleSubmit,
    setValue,
    setError,
    formState: { errors, isDirty, isSubmitted },
  } = useForm<CreateItemFormData>({
    resolver: yupResolver(itemFormSchema(mode)) as Resolver<CreateItemFormData>,
    defaultValues: itemFormValues({ barcode, scannedValue, initialData }),
  });
  useSheetUnsavedInput(isDirty);

  const fields = buildFields(
    t,
    brandId => setValue('brandId', brandId ?? '', { shouldDirty: true }),
    storeId => setValue('storeId', storeId ?? '', { shouldDirty: true }),
    onScanUpc,
  );
  const pages = pageFields(mode);

  const takeUpc = useEffectEvent((upc: string) =>
    setValue('upc', upc, { shouldValidate: isSubmitted }),
  );
  useEffect(() => {
    if (initialData?.upc) takeUpc(initialData.upc);
  }, [initialData?.upc]);

  // Once per incoming brand: a brand typed over it clears the id.
  useEffect(() => {
    if (initialData?.brandId) setValue('brandId', initialData.brandId);
  }, [initialData?.brandId, setValue]);

  // The editor rows are the form's `netWeights` / `units` fields. Written on
  // every change rather than at submit: a field the resolver cannot see makes
  // its rules unreachable.
  const handleNetWeightEntriesChanged = (entries: NetWeightEntry[]) => {
    setNetWeightEntries(entries);
    setValue('netWeights', toNetWeightInputs(entries), {
      shouldValidate: isSubmitted,
      shouldDirty: true,
    });
  };

  const handleUnitEntriesChanged = (entries: UnitEntry[]) => {
    setUnitEntries(entries);
    setValue('units', toUnitInputs(entries), {
      shouldValidate: isSubmitted,
      shouldDirty: true,
    });
  };

  const netWeightsError = firstMessage(errors.netWeights);
  const unitsError = firstMessage(errors.units);

  const handleFormSubmit = async (data: CreateItemFormData) => {
    const submission = await itemSubmission(
      data,
      selectedImages,
      resolveUnitId,
    );
    if ('unknownUnitIn' in submission) {
      openPageOf(submission.unknownUnitIn);
      setError(submission.unknownUnitIn, { message: t('errors.unknownUnit') });
      return;
    }

    const refusal = await onSubmit(submission.payload);
    if (!refusal) return;
    openPageOf(refusal.field);
    setError(refusal.field, { type: 'server', message: refusal.message });
  };

  const openPageOf = (field: string) => {
    const page = pageAsking(field, mode);
    if (page !== undefined) setCurrentPage(page);
  };

  // Save is never disabled: a failing field, even one prefilled and never
  // touched, shows its message, and the form opens the first one's page.
  const handleInvalid = (formErrors: FieldErrors<CreateItemFormData>) => {
    reportValidationErrors(formErrors);
    const [firstField] = Object.keys(formErrors);
    if (firstField !== undefined) openPageOf(firstField);
  };

  const activePage = PAGES[currentPage] ?? PAGES[0];
  const active = pages[activePage];
  const toggleAdvanced = (page: PageName) =>
    setAdvancedExpanded(prev => ({ ...prev, [page]: !prev[page] }));

  // Drives the red dot on PageIndicator, and opens "More options" when a field
  // in it fails. react-hook-form deletes a field's key when its error clears.
  const hasErrorIn = (names: readonly (ItemFormField | ItemRowsField)[]) =>
    names.some(name => name in errors);
  const indicatorPages = PAGES.map(page => {
    const { primary, advanced, rows } = pages[page];
    return {
      label: t(PAGE_LABEL_KEYS[page]),
      hasError: hasErrorIn([...primary, ...advanced, ...rows]),
    };
  });
  const showAdvanced =
    advancedExpanded[activePage] || hasErrorIn(active.advanced);

  return (
    <>
      <SheetHeaderSlot>
        <SheetHeader
          title={t(copy.title)}
          onClose={onClose}
          leadingTestID={catalogTestIDs.addItemFormClose}
          confirm={{
            onPress: () => {
              void handleSubmit(handleFormSubmit, handleInvalid)();
            },
            accessibilityLabel: t(copy.buttonLabel),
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
        {t(copy.subtitle(!!barcode))}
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
        {active.primary.length > 0 && (
          <DynamicFormFields
            fields={active.primary.map(name => fields[name])}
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
              allowPrimarySelection={picksMainPhoto(mode)}
            />
            {requiresEditNote(mode) && (
              <Text role="caption" tone="secondary" style={styles.notice}>
                {t('suggestItemEdit.photoNotice')}
              </Text>
            )}
          </View>
        )}

        {active.rows.length > 0 && (
          <DropdownStack>
            <View>
              <NetWeightEntryList
                entries={netWeightEntries}
                onEntriesChanged={handleNetWeightEntriesChanged}
                disabled={loading}
                maxEntries={maxNetWeights(mode)}
              />
              {!!netWeightsError && (
                <Text role="error" tone="error">
                  {netWeightsError}
                </Text>
              )}
            </View>
            {active.rows.includes('units') && (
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

        {active.advanced.length > 0 && (
          <CollapsibleSection
            title={t('labels.moreOptions')}
            expanded={showAdvanced}
            onToggle={() => toggleAdvanced(activePage)}
          >
            <DynamicFormFields
              fields={active.advanced.map(name => fields[name])}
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
