import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { DropdownStack } from '#components/atoms/DropdownStack';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { useOpening } from '#hooks/ui/useOpening';
import { reportValidationErrors } from '#utils/validation/common';
import { BaseSwitch } from '#components/atoms/BaseSwitch';
import { ItemAutocompleteField } from '#features/catalog/ui/autocomplete/ItemAutocompleteField';
import { UnitAutocompleteField } from '#features/catalog/ui/autocomplete/UnitAutocompleteField';
import {
  useHeldUnitResolver,
  useResolveUnit,
} from '#features/catalog/hooks/useResolveUnit';
import { FormInput } from '#components/atoms/FormInput';
import { AmountInput } from '#components/molecules/AmountInput';
import { Chip } from '#components/molecules/Chip';
import { SheetHeader } from '#components/templates/SheetHeader';
import { generateId } from '#utils/generateId';
import type { ItemSuggestion } from '#domain/items/itemSuggestion';
import type { IngredientFormState } from '#features/recipes/types';
import { Text } from '#components/atoms/Text';
import { parseFractionalInput } from '#utils/fractionUtils';
import type { CaptureCandidate } from '#features/recipes/hooks/useCaptureReview';
import { unitLabel } from '#utils/formatQuantity';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import {
  ingredientSchema,
  valuesOf,
  type IngredientFormValues,
} from './ingredientFormConfig';
import { recipesTestIDs } from '#features/recipes/testIDs';

interface RecipeIngredientEditorProps {
  visible: boolean;
  /** The ingredient being edited; absent, a new one. */
  ingredient?: IngredientFormState;
  onDismiss: () => void;
  onSave: (ingredient: IngredientFormState) => void;
  /** Items a capture proposed for a line it did not link, by the line as written. */
  candidatesFor?: (
    originalText: string | null | undefined,
  ) => CaptureCandidate[];
}

type IngredientFormProps = Pick<
  RecipeIngredientEditorProps,
  'candidatesFor'
> & {
  /** The ingredient being edited; absent for a new one. */
  ingredient: IngredientFormState | undefined;
  onSave: RecipeIngredientEditorProps['onSave'];
  onClose: () => void;
};

/** One opening, on the ingredient's fields or a new one's. */
const IngredientForm: React.FC<IngredientFormProps> = ({
  ingredient,
  onSave,
  onClose,
  candidatesFor,
}) => {
  const { t } = useTranslation('recipes');
  const {
    control,
    handleSubmit,
    setError,
    setValue,
    formState: { isDirty },
  } = useForm<IngredientFormValues>({
    resolver: yupResolver(ingredientSchema),
    defaultValues: valuesOf(ingredient),
  });
  useSheetUnsavedInput(isDirty);
  const [itemId, unitId, unitText] = useWatch({
    control,
    name: ['itemId', 'unitId', 'unit'],
  });
  const { unitToAdopt } = useResolveUnit();
  const { unitNamedBy } = useHeldUnitResolver();
  const originalText = ingredient?.originalText ?? null;

  // Offered only while the line is unlinked as the capture left it.
  const candidates = candidatesFor ? candidatesFor(originalText) : [];

  const handleItemSelect = ({ id, defaultUnit }: ItemSuggestion) => {
    setValue('itemId', id, { shouldDirty: true });
    const seededUnit = unitLabel(defaultUnit);
    // Validating drops an earlier save's refusal of the word it replaces.
    if (seededUnit) setValue('unit', seededUnit, { shouldValidate: true });
    if (defaultUnit?.id) setValue('unitId', defaultUnit.id);
  };

  const save = handleSubmit(async values => {
    // The counter reads and steps fractions ("1 1/4"), so the save does too.
    // No amount above zero is a line stating none ("salt, to taste"), never an
    // invented 1: the API deducts, prices and converts only a stated amount.
    const parsedQuantity = parseFractionalInput(values.quantity);
    // A unit typed and not picked goes as the unit it names: the API takes no other word.
    const typed = values.unit.trim();
    const typedUnit = values.unitId ? null : await unitToAdopt(typed, null);
    if (!values.unitId && typed && !typedUnit) {
      setError('unit', {
        message: t('errors.unknownUnit'),
      });
      return;
    }
    onSave({
      id: ingredient?.id ?? `temp-ing-${generateId()}`,
      name: values.name,
      quantity:
        parsedQuantity !== null && parsedQuantity > 0 ? parsedQuantity : null,
      itemId: values.itemId,
      unitId: values.unitId ?? typedUnit?.id ?? null,
      unitLabel: typedUnit?.label ?? values.unit,
      originalText,
      preparation: values.preparation,
      section: values.section,
      notes: values.notes,
      isOptional: values.isOptional,
      sortOrder: 0,
    });
    onClose();
  }, reportValidationErrors);

  return (
    <>
      <SheetHeaderSlot>
        <SheetHeader
          title={
            ingredient
              ? t('recipes.editIngredient')
              : t('recipes.addIngredient')
          }
          onClose={onClose}
          confirm={{
            onPress: () => {
              void save();
            },
            testID: recipesTestIDs.ingredientEditorSave,
          }}
        />
      </SheetHeaderSlot>

      <DropdownStack>
        {originalText ? (
          <Text role="caption" tone="secondary">
            {t('recipes.ingredientAsWritten', { line: originalText })}
          </Text>
        ) : null}
        {candidates.length > 0 ? (
          <View style={styles.candidates}>
            <Text role="caption" tone="secondary">
              {t('recipes.captureMatchTo')}
            </Text>
            {candidates.map(candidate => (
              <Chip
                key={candidate.itemId}
                label={candidate.name}
                selected={itemId === candidate.itemId}
                onPress={() =>
                  setValue(
                    'itemId',
                    itemId === candidate.itemId ? null : candidate.itemId,
                    { shouldDirty: true },
                  )
                }
              />
            ))}
          </View>
        ) : null}
        <Controller
          control={control}
          name="name"
          render={({ field, fieldState }) => (
            <ItemAutocompleteField
              chaining={{ inputRef: field.ref }}
              variant="inline"
              label={t('recipes.ingredientName')}
              value={field.value}
              onChangeText={name => {
                field.onChange(name);
                setValue('itemId', null);
              }}
              onSelectItem={handleItemSelect}
              placeholder={t('recipes.ingredientNamePlaceholder')}
              error={fieldState.error?.message}
              required
            />
          )}
        />

        <Controller
          control={control}
          name="quantity"
          render={({ field: quantity, fieldState: quantityState }) => (
            <AmountInput
              ref={quantity.ref}
              label={t('labels.quantity')}
              value={quantity.value}
              onChangeText={quantity.onChange}
              error={quantityState.error?.message}
              placeholder={t('recipes.quantityNoAmountPlaceholder')}
              testID={recipesTestIDs.ingredientQuantity}
              unit={unitNamedBy(unitId, unitText) ?? null}
              unitField={
                <Controller
                  control={control}
                  name="unit"
                  render={({ field, fieldState }) => (
                    <UnitAutocompleteField
                      variant="modal"
                      label={t('labels.unit')}
                      value={field.value}
                      error={fieldState.error?.message}
                      onChangeText={field.onChange}
                      onUnitSelected={picked =>
                        setValue('unitId', picked, { shouldDirty: true })
                      }
                      placeholder={t('labels.pcsKgEtc')}
                    />
                  )}
                />
              }
            />
          )}
        />

        <Controller
          control={control}
          name="preparation"
          render={({ field }) => (
            <FormInput
              ref={field.ref}
              label={t('recipes.preparation')}
              value={field.value}
              onChangeText={field.onChange}
              onBlur={field.onBlur}
              placeholder={t('recipes.preparationPlaceholder')}
            />
          )}
        />

        <Controller
          control={control}
          name="section"
          render={({ field }) => (
            <FormInput
              ref={field.ref}
              label={t('recipes.section')}
              value={field.value}
              onChangeText={field.onChange}
              onBlur={field.onBlur}
              placeholder={t('recipes.sectionPlaceholder')}
            />
          )}
        />

        <Controller
          control={control}
          name="notes"
          render={({ field }) => (
            <FormInput
              ref={field.ref}
              label={t('labels.notes')}
              value={field.value}
              onChangeText={field.onChange}
              onBlur={field.onBlur}
              placeholder={t('labels.anyAdditionalNotes')}
            />
          )}
        />

        <View style={styles.switchRow}>
          <Text role="body">{t('recipes.optional')}</Text>
          <Controller
            control={control}
            name="isOptional"
            render={({ field }) => (
              <BaseSwitch
                accessibilityLabel={t('recipes.optional')}
                value={field.value}
                onValueChange={field.onChange}
              />
            )}
          />
        </View>
      </DropdownStack>
    </>
  );
};

export const RecipeIngredientEditor: React.FC<RecipeIngredientEditorProps> = ({
  visible,
  ingredient,
  onDismiss,
  onSave,
  candidatesFor,
}) => {
  const opening = useOpening(visible, ingredient);

  return (
    <Sheet
      mode="form"
      headerFromContent
      visible={visible}
      onDismiss={onDismiss}
      contentContainerStyle={styles.content}
    >
      {opening ? (
        <IngredientForm
          key={opening.id}
          ingredient={opening.payload}
          onSave={onSave}
          onClose={onDismiss}
          candidatesFor={candidatesFor}
        />
      ) : null}
    </Sheet>
  );
};

RecipeIngredientEditor.displayName = 'RecipeIngredientEditor';

const styles = StyleSheet.create(theme => ({
  content: {
    paddingBottom: theme.spacing.xl,
    overflow: 'visible',
  },
  candidates: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: theme.spacing.md,
  },
}));
