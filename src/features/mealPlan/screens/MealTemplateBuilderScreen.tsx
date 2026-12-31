import React, { useState, useEffect } from 'react';
import { IconButton } from '#components/atoms/IconButton';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import {
  MEAL_TYPE_LABEL_KEYS,
  TEMPLATE_CATEGORY_LABEL_KEYS,
} from '#features/mealPlan/utils/mealPlanEnumLabels';
import { MEAL_TYPE_ORDER } from '#domain/mealTypeOrder';
import {
  TEMPLATE_CATEGORIES,
  type MealType,
} from '#entities/mealPlan/domain/mealPlan';
import { StyleSheet } from 'react-native-unistyles';
import type { StaticScreenProps } from '@react-navigation/native';
import { Pressable } from '#components/atoms/themedComponents';
import { FormScreen } from '#components/templates/FormScreen';
import { SubScreen } from '#components/templates/SubScreen';
import { DataStateView } from '#components/organisms/DataStateView';
import { FormInput } from '#components/atoms/FormInput';
import { FormTextArea } from '#components/atoms/FormTextArea';
import { FormSelect } from '#components/molecules/FormSelect';
import { AmountInput } from '#components/molecules/AmountInput';
import { Icon } from '#components/atoms/Icon';
import { Button } from '#components/molecules/Button';
import { Text } from '#components/atoms/Text';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useFormScreenExit } from '#hooks/navigation/useFormScreenExit';
import { HeldDataGate } from '#components/templates/HeldDataGate';
import { useMealTemplateEditor } from '#features/mealPlan/hooks/useMealTemplateEditor';
import { useMealTemplateForEdit } from '#features/mealPlan/hooks/useMealTemplateForEdit';
import { useCooksFor } from '#features/profile/hooks/useCooksFor';
import { generateId } from '#utils/generateId';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { reportValidationErrors } from '#utils/validation/common';
import { AddMealSheet } from '#features/mealPlan/components/AddMealSheet';
import {
  mealRefOf,
  newMealTemplate,
  templateChanges,
  templateDefaults,
  templateFormValues,
  templateItemDefaults,
  templateItemSchema,
  templateMealChanges,
  templateMealOf,
  templateSchema,
  type TemplateFormValues,
  type TemplateItemFormValues,
} from '#features/mealPlan/utils/mealTemplateBuilderFormConfig';
import { DEFAULT_PLAN_SERVINGS } from '#features/mealPlan/utils/createMealPlanFormConfig';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';

interface MealSlot {
  dayOffset: number;
  mealType: MealType;
}

// A meal held in the builder before it becomes a server item (create mode) or
// mirrored from a loaded template item (edit mode; `serverId` is set).
interface DraftItem extends MealSlot {
  key: string;
  serverId?: string;
  customMealName: string;
  recipeId: string | null;
  recipeName: string;
  servings: number;
}

type MealTemplateBuilderProps = StaticScreenProps<
  { templateId?: string } | undefined
>;

const MealTemplateBuilderContent: React.FC<MealTemplateBuilderProps> = ({
  route,
}) => {
  const { t } = useTranslation('mealPlan');
  const { goBack } = useAppNavigation();
  const templateId = route.params?.templateId;
  const isEdit = !!templateId;

  const {
    createTemplate,
    updateTemplate,
    addMeal,
    updateMeal,
    removeMeal,
    readRecipeName,
    creating,
    updating,
  } = useMealTemplateEditor();

  // Edit mode writes each item as it is saved; create mode holds drafts until
  // the template itself is created.
  const {
    template: loaded,
    items: loadedItems,
    recipeNameOf,
    state: loadState,
    refetch: reloadTemplate,
  } = useMealTemplateForEdit(templateId);

  // Two forms on one screen: the template's own metadata, and the sub-form that
  // adds one meal to it.
  const cooksFor = useCooksFor();
  const readValues = loaded ? templateFormValues(loaded) : undefined;
  const templateForm = useForm<TemplateFormValues>({
    resolver: yupResolver(templateSchema),
    defaultValues: readValues ?? templateDefaults('WEEKLY', cooksFor),
    // The template as the device holds it, whenever that changes; a field the
    // person changed keeps what they typed.
    values: readValues,
    resetOptions: { keepDirtyValues: true },
  });
  const { dirtyFields: templateDirty, isDirty: templateEdited } =
    templateForm.formState;

  // Draft items (create mode). In edit mode the list comes from the loaded template's meals.
  const [draftItems, setDraftItems] = useState<DraftItem[]>([]);

  const itemForm = useForm<TemplateItemFormValues>({
    resolver: yupResolver(templateItemSchema),
    defaultValues: templateItemDefaults('BREAKFAST', cooksFor),
  });
  const {
    dirtyFields: itemDirty,
    isDirty: itemEdited,
    isSubmitted: itemSubmitted,
  } = itemForm.formState;
  // A meal added to a new template is held here until the template saves.
  const { unsavedChanges, leave } = useFormScreenExit(
    templateEdited || itemEdited || draftItems.length > 0,
  );
  const [editingKey, setEditingKey] = useState<string | null>(null);
  // The profile can answer after the forms mounted: it fills the servings a
  // new template and a new meal start with, only while the user has not
  // changed them and no saved meal is loaded.
  useEffect(() => {
    if (cooksFor === null) return;
    if (!isEdit && !templateForm.getFieldState('defaultServings').isDirty) {
      templateForm.setValue('defaultServings', String(cooksFor));
    }
    if (
      editingKey === null &&
      !itemForm.getFieldState('itemServings').isDirty
    ) {
      itemForm.setValue('itemServings', String(cooksFor));
    }
  }, [cooksFor, isEdit, editingKey, templateForm, itemForm]);
  const [editingServerId, setEditingServerId] = useState<string | null>(null);
  const [recipePickerVisible, setRecipePickerVisible] = useState(false);
  const [itemRecipeId, itemRecipeName, itemMealType] = useWatch({
    control: itemForm.control,
    name: ['itemRecipeId', 'itemRecipeName', 'itemMealType'],
  });

  const items: DraftItem[] = isEdit
    ? loadedItems.map(item => ({
        key: item.id,
        serverId: item.id,
        dayOffset: item.dayOffset,
        mealType: item.mealType,
        customMealName: item.customMealName ?? '',
        recipeId: item.recipe?.id ?? null,
        recipeName: item.recipe ? recipeNameOf(item.recipe.id) : '',
        servings: item.servings ?? loaded?.servings ?? DEFAULT_PLAN_SERVINGS,
      }))
    : draftItems;

  /** The meal holding a day and meal type, the one being edited aside. */
  const mealIn = ({ dayOffset, mealType }: MealSlot) =>
    items.find(
      item =>
        item.key !== editingKey &&
        item.dayOffset === dayOffset &&
        item.mealType === mealType,
    );

  /** Clears the meal's form; after an add, for the same meal on its next free day. */
  const resetItemForm = (added?: MealSlot) => {
    const next = { dayOffset: 0, mealType: added?.mealType ?? 'BREAKFAST' };
    if (added) {
      next.dayOffset = added.dayOffset + 1;
      while (mealIn(next)) next.dayOffset += 1;
    }
    itemForm.reset({
      ...templateItemDefaults(next.mealType, cooksFor),
      itemDay: String(next.dayOffset + 1),
    });
    setEditingKey(null);
    setEditingServerId(null);
  };

  const loadItemIntoForm = (item: DraftItem) => {
    itemForm.reset({
      itemDay: String(item.dayOffset + 1),
      itemMealType: item.mealType,
      itemName: item.customMealName,
      itemRecipeId: item.recipeId ?? '',
      itemRecipeName: item.recipeName,
      itemServings: String(item.servings),
    });
    setEditingKey(item.key);
    setEditingServerId(item.serverId ?? null);
  };

  // The name's rule reads the recipe: a meal is a recipe or a name of its own.
  const recheckItemName = () => {
    if (itemSubmitted) void itemForm.trigger('itemName');
  };

  const handlePickRecipe = (recipeId: string, mealType: MealType) => {
    itemForm.setValue('itemRecipeId', recipeId);
    itemForm.setValue('itemRecipeName', readRecipeName(recipeId));
    itemForm.setValue('itemMealType', mealType, { shouldDirty: true });
    recheckItemName();
  };

  const handlePickCustomMeal = (name: string, mealType: MealType) => {
    itemForm.setValue('itemRecipeId', '');
    itemForm.setValue('itemRecipeName', '');
    itemForm.setValue('itemName', name);
    itemForm.setValue('itemMealType', mealType, { shouldDirty: true });
    recheckItemName();
  };

  const clearRecipe = () => {
    itemForm.setValue('itemRecipeId', '');
    itemForm.setValue('itemRecipeName', '');
    recheckItemName();
  };

  // Reaching here means the sub-form's schema passed, so the missing-name rule
  // has already reported itself on the name field.
  const onValidItem = async (values: TemplateItemFormValues) => {
    const { dayOffset, mealType, servings } = templateMealOf(values);
    const slot = { dayOffset, mealType };
    // A template holds one meal per day and meal type.
    if (mealIn(slot)) {
      itemForm.setError('itemMealType', {
        message: t('mealTemplateBuilder.slotTaken'),
      });
      return;
    }
    const added = editingKey === null ? slot : undefined;

    if (templateId) {
      const original = items.find(it => it.serverId === editingServerId);
      const ok = editingServerId
        ? await updateMeal(
            editingServerId,
            templateMealChanges(values, itemDirty, original),
          )
        : await addMeal(templateId, templateMealOf(values));
      if (ok) resetItemForm(added);
      return;
    }

    setDraftItems(prev => {
      const next: DraftItem = {
        // A unique id, not an index-derived key: prev.length repeats after a
        // remove-then-add, colliding with an existing row's key (duplicate
        // React keys, and removing one row would filter out both).
        key: editingKey ?? `draft-${generateId()}`,
        dayOffset,
        mealType,
        customMealName: values.itemRecipeId ? '' : values.itemName.trim(),
        recipeId: values.itemRecipeId || null,
        recipeName: values.itemRecipeName,
        servings,
      };
      return editingKey
        ? prev.map(it => (it.key === editingKey ? next : it))
        : [...prev, next];
    });
    resetItemForm(added);
  };

  const handleRemoveItem = (item: DraftItem) => {
    if (isEdit && item.serverId) {
      void removeMeal(item.serverId);
    } else {
      setDraftItems(prev => prev.filter(it => it.key !== item.key));
    }
    if (editingKey === item.key) resetItemForm();
  };

  // Reaching here means the template schema passed, so the missing-name rule
  // has already reported itself on the name field.
  const onValidTemplate = async (values: TemplateFormValues) => {
    if (templateId) {
      const ok = await updateTemplate(
        templateId,
        templateChanges(values, templateDirty),
        // The template as held, over what the refused save changed: the
        // form's own reset keeps typed values.
        () => templateForm.reset(undefined, { keepDirtyValues: false }),
      );
      if (ok) leave();
      return;
    }

    const newId = await createTemplate(
      newMealTemplate(
        values,
        draftItems.map(item => ({
          dayOffset: item.dayOffset,
          mealType: item.mealType,
          meal: mealRefOf({
            itemRecipeId: item.recipeId ?? '',
            itemName: item.customMealName,
          }),
          servings: item.servings,
        })),
      ),
    );
    if (newId) leave();
  };

  // A blank form here would save over the template it failed to read.
  if (loadState === 'error' || loadState === 'offline') {
    return (
      <SubScreen
        title={t('labels.editTemplate')}
        testID={mealPlanTestIDs.templateBuilderScreen}
        scroll="none"
      >
        <DataStateView
          state={loadState}
          onRetry={() => {
            void reloadTemplate();
          }}
        />
      </SubScreen>
    );
  }

  return (
    <FormScreen
      title={isEdit ? t('labels.editTemplate') : t('labels.newTemplate')}
      onClose={goBack}
      onSave={templateForm.handleSubmit(
        onValidTemplate,
        reportValidationErrors,
      )}
      loading={creating || updating}
      unsavedChanges={unsavedChanges}
      testID={mealPlanTestIDs.templateBuilderScreen}
    >
      <Controller
        control={templateForm.control}
        name="name"
        render={({ field, fieldState }) => (
          <FormInput
            ref={field.ref}
            label={t('labels.templateName')}
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            placeholder={t('mealTemplateBuilder.namePlaceholder')}
            required
            testID={mealPlanTestIDs.templateNameInput}
          />
        )}
      />

      <Controller
        control={templateForm.control}
        name="category"
        render={({ field }) => (
          <FormSelect
            label={t('labels.category')}
            value={field.value}
            onValueChange={value => field.onChange(value)}
            options={TEMPLATE_CATEGORIES.map(value => ({
              label: t(TEMPLATE_CATEGORY_LABEL_KEYS[value]),
              value,
            }))}
          />
        )}
      />

      <Controller
        control={templateForm.control}
        name="defaultServings"
        render={({ field, fieldState }) => (
          <AmountInput
            ref={field.ref}
            label={t('labels.defaultServings')}
            value={field.value}
            onChangeText={field.onChange}
            error={fieldState.error?.message}
            placeholder={String(DEFAULT_PLAN_SERVINGS)}
            min={1}
            step={1}
            notation="decimal"
          />
        )}
      />

      <Controller
        control={templateForm.control}
        name="description"
        render={({ field, fieldState }) => (
          <FormTextArea
            ref={field.ref}
            label={t('labels.description')}
            value={field.value}
            onChangeText={field.onChange}
            error={fieldState.error?.message}
            placeholder={t('mealTemplateBuilder.descriptionPlaceholder')}
          />
        )}
      />

      <Controller
        control={templateForm.control}
        name="tags"
        render={({ field, fieldState }) => (
          <FormInput
            ref={field.ref}
            label={t('labels.tags')}
            value={field.value}
            onChangeText={field.onChange}
            placeholder={t('labels.commaSeparated')}
            error={fieldState.error?.message}
          />
        )}
      />

      {/* Meals: a title over adjacent rows */}
      <View>
        <SectionHeader variant="title" style={styles.sectionTitle}>
          {t('mealTemplateBuilder.mealsSection')}
        </SectionHeader>

        {items.length === 0 ? (
          <Text role="caption" tone="secondary">
            {t('mealTemplateBuilder.noMeals')}
          </Text>
        ) : (
          items.map(item => {
            const mealName = item.recipeId
              ? item.recipeName || t('mealTemplateBuilder.savedRecipe')
              : item.customMealName;
            return (
              <View key={item.key} style={styles.itemRow}>
                <Pressable
                  style={styles.itemInfo}
                  onPress={() => loadItemIntoForm(item)}
                  testID={mealPlanTestIDs.templateItemRow(item.key)}
                >
                  <View style={styles.itemTitle}>
                    {!!item.recipeId && (
                      <Icon name="book-outline" size="2xsPlus" tone="primary" />
                    )}
                    <Text role="label">{mealName}</Text>
                  </View>
                  <Text role="caption" tone="secondary">
                    {t('mealTemplateBuilder.itemSummary', {
                      day: item.dayOffset + 1,
                      meal: t(MEAL_TYPE_LABEL_KEYS[item.mealType]),
                      servings: item.servings,
                    })}
                  </Text>
                </Pressable>
                <IconButton
                  name="close-circle"
                  size="md"
                  tone="error"
                  // Its start stays whole beside the meal's press.
                  pulled="end"
                  onPress={() => handleRemoveItem(item)}
                  accessibilityLabel={t('a11y.removeNamed', {
                    name: mealName || t(MEAL_TYPE_LABEL_KEYS[item.mealType]),
                  })}
                  testID={mealPlanTestIDs.templateRemoveItem(item.key)}
                />
              </View>
            );
          })
        )}
      </View>

      {/* Add / edit meal sub-form */}
      <View style={styles.itemForm}>
        {itemRecipeId ? (
          <View
            style={styles.recipeRow}
            testID={mealPlanTestIDs.templateItemRecipe}
          >
            <Icon name="book-outline" size="xsPlus" tone="primary" />
            <Text role="label" style={styles.recipeName} numberOfLines={1}>
              {itemRecipeName || t('mealTemplateBuilder.savedRecipe')}
            </Text>
            <IconButton
              name="close-circle"
              size="sm"
              tone="textSecondary"
              pulled
              onPress={clearRecipe}
              accessibilityLabel={t('a11y.removeNamed', {
                name: itemRecipeName || t('mealTemplateBuilder.savedRecipe'),
              })}
              testID={mealPlanTestIDs.templateClearRecipeButton}
            />
          </View>
        ) : (
          <Controller
            control={itemForm.control}
            name="itemName"
            render={({ field, fieldState }) => (
              <FormInput
                ref={field.ref}
                label={t('mealTemplateBuilder.mealName')}
                value={field.value}
                onChangeText={field.onChange}
                onBlur={field.onBlur}
                error={fieldState.error?.message}
                placeholder={t('mealTemplateBuilder.mealNamePlaceholder')}
                testID={mealPlanTestIDs.templateItemNameInput}
              />
            )}
          />
        )}
        <Button
          variant="secondary"
          icon="book-outline"
          title={
            itemRecipeId
              ? t('mealTemplateBuilder.changeRecipe')
              : t('mealTemplateBuilder.chooseRecipe')
          }
          onPress={() => setRecipePickerVisible(true)}
          testID={mealPlanTestIDs.templateChooseRecipeButton}
        />
        <Controller
          control={itemForm.control}
          name="itemMealType"
          render={({ field, fieldState }) => (
            <FormSelect
              label={t('labels.mealType')}
              value={field.value}
              error={fieldState.error?.message}
              onValueChange={value => field.onChange(value)}
              options={MEAL_TYPE_ORDER.map(value => ({
                label: t(MEAL_TYPE_LABEL_KEYS[value]),
                value,
              }))}
            />
          )}
        />
        <Controller
          control={itemForm.control}
          name="itemDay"
          render={({ field, fieldState }) => (
            <AmountInput
              ref={field.ref}
              label={t('mealTemplateBuilder.dayNumber')}
              value={field.value}
              onChangeText={text => {
                itemForm.clearErrors('itemMealType');
                field.onChange(text);
              }}
              error={fieldState.error?.message}
              min={1}
              step={1}
              notation="decimal"
            />
          )}
        />
        <Controller
          control={itemForm.control}
          name="itemServings"
          render={({ field, fieldState }) => (
            <AmountInput
              ref={field.ref}
              label={t('labels.servings')}
              value={field.value}
              onChangeText={field.onChange}
              error={fieldState.error?.message}
              placeholder={String(DEFAULT_PLAN_SERVINGS)}
              min={1}
              step={1}
              notation="decimal"
            />
          )}
        />
        <Button
          variant="outline"
          icon={editingKey ? 'checkmark' : 'add'}
          title={
            editingKey
              ? t('mealTemplateBuilder.updateMeal')
              : t('mealTemplateBuilder.addMeal')
          }
          onPress={() => {
            void itemForm.handleSubmit(onValidItem, reportValidationErrors)();
          }}
          testID={mealPlanTestIDs.templateSubmitItemButton}
        />
      </View>

      <AddMealSheet
        visible={recipePickerVisible}
        onClose={() => setRecipePickerVisible(false)}
        initialMealType={itemMealType}
        onAddRecipe={handlePickRecipe}
        onAddCustomMeal={handlePickCustomMeal}
      />
    </FormScreen>
  );
};

export const MealTemplateBuilderScreen: React.FC<
  MealTemplateBuilderProps
> = props => {
  const { t } = useTranslation('mealPlan');
  const { goBack } = useAppNavigation();
  const title = props.route.params?.templateId
    ? t('labels.editTemplate')
    : t('labels.newTemplate');
  return (
    <HeldDataGate
      header={{ title, back: goBack }}
      testID={mealPlanTestIDs.templateBuilderScreen}
    >
      <MealTemplateBuilderContent {...props} />
    </HeldDataGate>
  );
};

const styles = StyleSheet.create(theme => ({
  sectionTitle: {
    marginBottom: theme.spacing.sm,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: theme.spacing.sm,
    borderBottomWidth: theme.borderWidth.hairline,
    borderBottomColor: theme.colors.border,
  },
  itemInfo: {
    flex: 1,
    marginRight: theme.spacing.md,
  },
  itemTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
  },
  recipeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    paddingVertical: theme.spacing.sm,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    backgroundColor: theme.colors.surfaceVariant,
  },
  recipeName: {
    flex: 1,
  },
  // A form of its own below the rule; it spaces its fields as the screen's.
  itemForm: {
    gap: theme.layout.stackGap,
    paddingTop: theme.spacing.md,
    borderTopWidth: theme.borderWidth.hairline,
    borderTopColor: theme.colors.border,
  },
}));
