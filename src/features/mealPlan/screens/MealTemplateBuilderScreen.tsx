import React, { useState, useEffect, useRef } from 'react';
import { IconButton } from '#components/atoms/IconButton';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import {
  MEAL_TYPE_LABEL_KEYS,
  TEMPLATE_CATEGORY_LABEL_KEYS,
} from '#features/mealPlan/utils/mealPlanEnumLabels';
import { MEAL_TYPE_ORDER } from '#domain/mealTypeOrder';
import { StyleSheet } from 'react-native-unistyles';
import type { StaticScreenProps } from '@react-navigation/native';
import { Pressable } from '#components/atoms/themedComponents';
import { FormScreen } from '#components/templates/FormScreen';
import { SubScreen } from '#components/templates/SubScreen';
import { DataStateView } from '#components/organisms/DataStateView';
import { FormInput } from '#components/atoms/FormInput';
import { FormTextArea } from '#components/atoms/FormTextArea';
import { FormSelect } from '#components/molecules/FormSelect';
import { EditableCounter } from '#components/molecules/EditableCounter';
import { Icon } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { HeldDataGate } from '#components/templates/HeldDataGate';
import { useMealTemplateEditor } from '#features/mealPlan/hooks/useMealTemplateEditor';
import { useMealTemplateForEdit } from '#features/mealPlan/hooks/useMealTemplateForEdit';
import { useCooksFor } from '#features/profile/hooks/useCooksFor';
import { TemplateCategory, MealType } from '#graphql/generated/schemaTypes';
import { generateId } from '#utils/generateId';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import {
  parseCommaTags,
  reportValidationErrors,
} from '#utils/validation/common';
import { AddMealSheet } from '#features/mealPlan/components/AddMealSheet';
import {
  changedMealRef,
  mealRefOf,
  templateDefaults,
  templateItemDefaults,
  templateItemSchema,
  templateSchema,
  type TemplateFormValues,
  type TemplateItemFormValues,
} from './mealTemplateBuilderFormConfig';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';

const CATEGORY_OPTIONS = [
  TemplateCategory.Weekly,
  TemplateCategory.Monthly,
  TemplateCategory.Breakfast,
  TemplateCategory.Lunch,
  TemplateCategory.Dinner,
  TemplateCategory.Holiday,
  TemplateCategory.SpecialDiet,
  TemplateCategory.Custom,
];

// A meal held in the builder before it becomes a server item (create mode) or
// mirrored from a loaded template item (edit mode; `serverId` is set).
interface DraftItem {
  key: string;
  serverId?: string;
  dayOffset: number;
  mealType: MealType;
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
  const { t } = useTranslation();
  const { goBack } = useAppNavigation();
  const templateId = route.params?.templateId;
  const isEdit = !!templateId;

  const {
    createTemplate,
    updateTemplate,
    addItem,
    updateItem,
    removeItem,
    readRecipeName,
    latestRead,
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
  const templateForm = useForm<TemplateFormValues>({
    resolver: yupResolver(templateSchema),
    defaultValues: templateDefaults(TemplateCategory.Weekly, cooksFor),
    mode: 'onTouched',
  });

  // Draft items (create mode). In edit mode the list comes from the loaded template's meals.
  const [draftItems, setDraftItems] = useState<DraftItem[]>([]);

  const itemForm = useForm<TemplateItemFormValues>({
    resolver: yupResolver(templateItemSchema),
    defaultValues: templateItemDefaults(MealType.Breakfast, cooksFor),
    mode: 'onTouched',
  });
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

  // An effect, not a render-time adjustment: `reset` notifies every mounted
  // `Controller` synchronously. Keyed on the id and the conflicts re-read: a
  // cache write emits a new object for the same template, and rehydrating on
  // it discards unsaved edits.
  const hydratedFrom = useRef<string | null>(null);
  useEffect(() => {
    if (!loaded) return;
    const read = `${loaded.id}:${latestRead}`;
    if (hydratedFrom.current === read) return;
    hydratedFrom.current = read;
    templateForm.reset({
      name: loaded.name,
      category: loaded.category,
      description: loaded.description ?? '',
      defaultServings: String(loaded.defaultServings),
      tags: loaded.tags.join(', '),
    });
  }, [loaded, latestRead, templateForm]);

  const items: DraftItem[] = isEdit
    ? loadedItems.map(item => ({
        key: item.id,
        serverId: item.id,
        dayOffset: item.dayOffset,
        mealType: item.mealType,
        customMealName: item.customMealName ?? '',
        recipeId: item.recipe?.id ?? null,
        recipeName: item.recipe ? recipeNameOf(item.recipe.id) : '',
        servings: item.servings ?? 2,
      }))
    : draftItems;

  const resetItemForm = () => {
    itemForm.reset(templateItemDefaults(MealType.Breakfast, cooksFor));
    setEditingKey(null);
    setEditingServerId(null);
  };

  const loadItemIntoForm = (item: DraftItem) => {
    itemForm.reset({
      itemDay: String(item.dayOffset),
      itemMealType: item.mealType,
      itemName: item.customMealName,
      itemRecipeId: item.recipeId ?? '',
      itemRecipeName: item.recipeName,
      itemServings: String(item.servings),
    });
    setEditingKey(item.key);
    setEditingServerId(item.serverId ?? null);
  };

  const handlePickRecipe = (recipeId: string, mealType: MealType) => {
    itemForm.setValue('itemRecipeId', recipeId);
    itemForm.setValue('itemRecipeName', readRecipeName(recipeId));
    itemForm.setValue('itemMealType', mealType);
    // The recipe satisfies the name rule, so re-run it to clear a stale error.
    void itemForm.trigger('itemName');
  };

  const handlePickCustomMeal = (name: string, mealType: MealType) => {
    itemForm.setValue('itemRecipeId', '');
    itemForm.setValue('itemRecipeName', '');
    itemForm.setValue('itemName', name);
    itemForm.setValue('itemMealType', mealType);
  };

  const clearRecipe = () => {
    itemForm.setValue('itemRecipeId', '');
    itemForm.setValue('itemRecipeName', '');
  };

  // Reaching here means the sub-form's schema passed, so the missing-name rule
  // has already reported itself on the name field.
  const onValidItem = async (values: TemplateItemFormValues) => {
    const { itemDay: day, itemMealType: mealType, itemServings } = values;
    const dayOffset = parseInt(day) || 0;
    const servings = parseInt(itemServings) || 2;

    if (isEdit && templateId) {
      const original = items.find(it => it.serverId === editingServerId);
      const meal = original ? changedMealRef(original, values) : undefined;
      const ok = editingServerId
        ? await updateItem({
            id: editingServerId,
            dayOffset,
            mealType,
            servings,
            ...(meal ? { meal } : {}),
          })
        : await addItem({
            templateId,
            dayOffset,
            mealType,
            meal: mealRefOf(values),
            servings,
          });
      if (ok) resetItemForm();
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
    resetItemForm();
  };

  const handleRemoveItem = (item: DraftItem) => {
    if (isEdit && item.serverId) {
      void removeItem(item.serverId);
    } else {
      setDraftItems(prev => prev.filter(it => it.key !== item.key));
    }
    if (editingKey === item.key) resetItemForm();
  };

  // Reaching here means the template schema passed, so the missing-name rule
  // has already reported itself on the name field.
  const onValidTemplate = async ({
    name,
    category,
    description,
    defaultServings,
    tags,
  }: TemplateFormValues) => {
    const servingsValue = parseInt(defaultServings) || 2;

    if (isEdit && templateId) {
      const ok = await updateTemplate(templateId, {
        name: name.trim(),
        category,
        description: description.trim() || null,
        defaultServings: servingsValue,
        tags: parseCommaTags(tags),
      });
      if (ok) goBack();
      return;
    }

    const newId = await createTemplate({
      name: name.trim(),
      category,
      description: description.trim() || undefined,
      defaultServings: servingsValue,
      tags: parseCommaTags(tags),
      items: draftItems.map(item => ({
        dayOffset: item.dayOffset,
        mealType: item.mealType,
        meal: mealRefOf({
          itemRecipeId: item.recipeId ?? '',
          itemName: item.customMealName,
        }),
        servings: item.servings,
      })),
    });
    if (newId) goBack();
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
            options={CATEGORY_OPTIONS.map(value => ({
              label: t(TEMPLATE_CATEGORY_LABEL_KEYS[value]),
              value,
            }))}
          />
        )}
      />

      <Controller
        control={templateForm.control}
        name="defaultServings"
        render={({ field }) => (
          <EditableCounter
            ref={field.ref}
            label={t('labels.defaultServings')}
            value={field.value}
            onChangeText={field.onChange}
            min={1}
            step={1}
          />
        )}
      />

      <Controller
        control={templateForm.control}
        name="description"
        render={({ field }) => (
          <FormTextArea
            ref={field.ref}
            label={t('labels.description')}
            value={field.value}
            onChangeText={field.onChange}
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
        <Pressable
          style={({ pressed }) => [
            styles.chooseRecipeButton,
            pressed && styles.pressed,
          ]}
          onPress={() => setRecipePickerVisible(true)}
          testID={mealPlanTestIDs.templateChooseRecipeButton}
        >
          <Icon name="book-outline" size="xsPlus" tone="primary" />
          <Text role="label" tone="primary">
            {itemRecipeId
              ? t('mealTemplateBuilder.changeRecipe')
              : t('mealTemplateBuilder.chooseRecipe')}
          </Text>
        </Pressable>
        <Controller
          control={itemForm.control}
          name="itemMealType"
          render={({ field }) => (
            <FormSelect
              label={t('labels.mealType')}
              value={field.value}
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
          render={({ field }) => (
            <EditableCounter
              ref={field.ref}
              label={t('mealTemplateBuilder.dayNumber')}
              // The field holds a zero-based offset; the control shows day 1.
              value={String((parseInt(field.value) || 0) + 1)}
              onChangeText={text =>
                field.onChange(String(Math.max(0, (parseInt(text) || 1) - 1)))
              }
              min={1}
              step={1}
            />
          )}
        />
        <Controller
          control={itemForm.control}
          name="itemServings"
          render={({ field }) => (
            <EditableCounter
              ref={field.ref}
              label={t('labels.servings')}
              value={field.value}
              onChangeText={field.onChange}
              min={1}
              step={1}
            />
          )}
        />
        <Pressable
          style={({ pressed }) => [
            styles.addMealButton,
            pressed && styles.pressed,
          ]}
          onPress={() =>
            itemForm.handleSubmit(onValidItem, reportValidationErrors)()
          }
          testID={mealPlanTestIDs.templateSubmitItemButton}
        >
          <Icon
            name={editingKey ? 'checkmark' : 'add'}
            size="xsPlus"
            tone="primary"
          />
          <Text role="body" tone="primary" style={styles.addMealText}>
            {editingKey
              ? t('mealTemplateBuilder.updateMeal')
              : t('mealTemplateBuilder.addMeal')}
          </Text>
        </Pressable>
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
  const { t } = useTranslation();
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
  chooseRecipeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    paddingVertical: theme.spacing.sm,
  },
  // A form of its own below the rule; it spaces its fields as the screen's.
  itemForm: {
    gap: theme.layout.stackGap,
    paddingTop: theme.spacing.md,
    borderTopWidth: theme.borderWidth.hairline,
    borderTopColor: theme.colors.border,
  },
  addMealButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: theme.spacing.sm,
  },
  addMealText: {
    marginLeft: theme.spacing.sm,
  },
  pressed: {
    opacity: theme.opacity.pressed,
  },
}));
