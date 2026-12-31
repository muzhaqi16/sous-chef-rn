import { pantryTestIDs } from '#features/pantry/testIDs';
import React, { useState } from 'react';
import { useTranslation } from '#i18n';
import { View } from 'react-native';
import { Text } from '#components/atoms/Text';
import { StyleSheet } from 'react-native-unistyles';
import { Loading } from '#components/molecules/Loading';
import { SubScreen } from '#components/templates/SubScreen';
import { DataStateView } from '#components/organisms/DataStateView';

import { usePantryItemForm } from '#features/pantry/hooks/usePantryItemForm';
import type { FieldDef } from '#components/molecules/DynamicFormFields';
import { DynamicFormFields } from '#components/molecules/DynamicFormFields';
import { FormInput } from '#components/atoms/FormInput';
import { FormScreen } from '#components/templates/FormScreen';
import { PageIndicator } from '#components/molecules/PageIndicator/PageIndicator';
import { CollapsibleSection } from '#components/molecules/CollapsibleSection';
import { ItemInformationSection } from './ItemInformationSection';
import { QuantitySection } from './QuantitySection';
import { StorageDetailsSection } from './StorageDetailsSection';
import { NetWeightSection } from './NetWeightSection';
import { tagFieldList, tagFieldText } from '#utils/validation/common';
import {
  TAB_FIELDS,
  tabToFix,
  type PantryItemFormValues,
} from '#features/pantry/utils/pantryItemFormConfig';
import {
  PAGES,
  PAGE_LABEL_KEYS,
  type PageName,
} from '#features/catalog/domain/itemForm';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useFormScreenExit } from '#hooks/navigation/useFormScreenExit';

interface PantryItemFormProps {
  /** The pantry item being edited. This form is edit-only. */
  itemId: string;
  startsOn?: PageName;
}

/**
 * Edits an existing pantry item. Edit-only, deliberately: adding goes through
 * `AddToPantrySheet` → `AddDetailsSheet`, and a second create path here would
 * be a second set of cache writes to keep offline-correct.
 */
export const PantryItemForm: React.FC<PantryItemFormProps> = ({
  itemId,
  startsOn = 'Basics',
}) => {
  const { t } = useTranslation('pantry');
  const { goBack } = useAppNavigation();

  const [currentPage, setCurrentPage] = useState(() => PAGES.indexOf(startsOn));
  const [tagsExpanded, setTagsExpanded] = useState(false);

  const {
    control,
    errors,
    isDirty,
    values,
    stack,
    isUnconfirmed,
    itemState,
    retry,
    storageLocations,
    movesTo,
    levelUnit,
    setField,
    selectStorageLocation,
    selectNetWeightUnit,
    selectUnit,
    setAlertLevel,
    saving,
    save,
  } = usePantryItemForm({
    itemId,
    onFieldsRefused: fields => setCurrentPage(open => tabToFix(fields, open)),
  });
  const { unsavedChanges, leave } = useFormScreenExit(isDirty);

  const shell = (children: React.ReactNode, canSave = true) => (
    <FormScreen
      title={t('itemForm.editTitle')}
      onClose={() => goBack()}
      onSave={() => {
        void save(leave);
      }}
      canSave={canSave}
      loading={saving}
      leadIn={false}
      unsavedChanges={unsavedChanges}
      testID={pantryTestIDs.editItemModal}
      submitButtonTestID={pantryTestIDs.editItemSubmitButton}
    >
      {children}
    </FormScreen>
  );

  // `isUnconfirmed` counts as loading, not missing: the create is in flight.
  if (!stack && isUnconfirmed) {
    return shell(
      <View style={styles.state}>
        <Loading layout="inline" />
      </View>,
      false,
    );
  }

  // No Save without the stack: there is no version to send.
  if (!stack && (itemState === 'offline' || itemState === 'error')) {
    return (
      <SubScreen
        title={t('itemForm.editTitle')}
        testID={pantryTestIDs.editItemModal}
        scroll="none"
      >
        <DataStateView state={itemState} onRetry={retry} />
      </SubScreen>
    );
  }

  if (!stack) {
    return shell(
      <View style={styles.state}>
        <Text role="error" tone="error">
          {t('errors.itemNotFound')}
        </Text>
      </View>,
      false,
    );
  }

  const tagsFields: FieldDef<PantryItemFormValues>[] = [
    {
      name: 'tags',
      label: t('labels.tags'),
      placeholder: t('itemForm.tagsPlaceholder'),
      component: FormInput,
      renderValue: tagFieldText,
      transformValue: tagFieldList,
      transformOnBlur: true,
    },
  ];

  // Marks the tab on PageIndicator.
  const tabHasError = (page: PageName) =>
    TAB_FIELDS[page].some(name => !!errors[name]);
  // `page` is the identifier, not the copy — resolve it to a label key.
  const indicatorPages = PAGES.map(page => ({
    label: t(PAGE_LABEL_KEYS[page]),
    hasError: tabHasError(page),
  }));

  return shell(
    <>
      <PageIndicator
        pages={indicatorPages}
        currentPage={currentPage}
        onPagePress={setCurrentPage}
      />

      {currentPage === 0 && (
        <ItemInformationSection
          control={control}
          errors={errors}
          onBrandSelected={brandId => setField('brandId', brandId ?? '')}
        />
      )}

      {currentPage === 1 && (
        <NetWeightSection
          control={control}
          onNetWeightUnitSelected={selectNetWeightUnit}
        />
      )}

      {currentPage === 2 && (
        <StorageDetailsSection
          control={control}
          errors={errors}
          storageState={values.storageState ?? 'AMBIENT'}
          condition={values.condition ?? 'GOOD'}
          expirationDate={values.expirationDate}
          onStorageStateChange={state => setField('storageState', state)}
          onConditionChange={condition => setField('condition', condition)}
          onDateChange={date => setField('expirationDate', date ?? undefined)}
          storageLocations={storageLocations}
          onStorageLocationSelected={selectStorageLocation}
        />
      )}

      {currentPage === 3 && (
        <>
          <QuantitySection
            control={control}
            pantryItemId={itemId}
            movesTo={movesTo}
            onUnitSelected={selectUnit}
            onAlertLevelChange={setAlertLevel}
            levelUnit={levelUnit}
          />

          <CollapsibleSection
            title={t('labels.moreOptions')}
            expanded={tagsExpanded}
            onToggle={() => setTagsExpanded(prev => !prev)}
          >
            <DynamicFormFields
              fields={tagsFields}
              control={control}
              errors={errors}
            />
          </CollapsibleSection>
        </>
      )}
    </>,
  );
};

const styles = StyleSheet.create({
  state: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
