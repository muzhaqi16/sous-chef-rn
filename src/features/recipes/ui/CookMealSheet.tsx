import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { FormInput } from '#components/atoms/FormInput';
import { Text } from '#components/atoms/Text';
import { TextLink } from '#components/atoms/TextLink';
import { Button } from '#components/molecules/Button';
import { CollapsibleSection } from '#components/molecules/CollapsibleSection';
import { AmountInput } from '#components/molecules/AmountInput';
import { Loading } from '#components/molecules/Loading';
import { Sheet } from '#components/templates/Sheet';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import { usePantryItemsIn } from '#entities/pantryItem/pantryItemData';
import { IngredientMatchRow } from '#features/recipes/components/IngredientMatchRow';
import { PantryItemPickerSheet } from '#features/recipes/components/PantryItemPickerSheet';
import { PackageSizeSheet } from '#features/pantry/ui/PackageSizeSheet';
import { drawsOf } from '#features/recipes/domain/cookReview';
import type { CookStart } from '#features/recipes/hooks/countCook';
import { useRecipeCookingActions } from '#features/recipes/hooks/useRecipeCookingActions';
import { recipesTestIDs } from '#features/recipes/testIDs';
import type { CookPantry } from '#features/recipes/types';
import { useOpening } from '#hooks/ui/useOpening';
import { requirePlatform } from '#platform/install';
import { useUsesWithoutAccount } from '#store/useAppStore';
import { reportValidationErrors } from '#utils/validation/common';
import {
  cookMealSchema,
  servingsShown,
  type CookMealFormValues,
} from './cookMealFormConfig';

/** The planned meal the sheet cooks and completes. */
interface CookedMeal {
  id: string;
  recipeId: string;
  recipeName: string;
  defaultServings: number;
  startedFrom: CookStart;
  pantry: CookPantry;
}

interface CookMealSheetProps {
  visible: boolean;
  meal: CookedMeal | null;
  onClose: () => void;
  /** Shows the plan as it now stands after another change to the meal. */
  onMealChanged: () => void;
}

/**
 * Cooking a planned recipe meal, in one sheet: the servings, what the pantry
 * gives for each ingredient, and "Cooked".
 */
export const CookMealSheet: React.FC<CookMealSheetProps> = ({
  visible,
  meal,
  onClose,
  onMealChanged,
}) => {
  const opening = useOpening(visible, meal);
  return (
    <Sheet mode="form" headerFromContent visible={visible} onDismiss={onClose}>
      {opening?.payload ? (
        <CookMealForm
          key={opening.id}
          meal={opening.payload}
          onClose={onClose}
          onMealChanged={onMealChanged}
        />
      ) : null}
    </Sheet>
  );
};

/** Questions shown before the rest are asked for: a new pantry can miss most of a recipe. */
const LOOKS_SHOWN = 3;

const CookMealForm: React.FC<
  Omit<CookMealSheetProps, 'visible' | 'meal'> & { meal: CookedMeal }
> = ({ meal, onClose, onMealChanged }) => {
  const { t } = useTranslation('recipes');
  const withoutAccount = useUsesWithoutAccount();
  const {
    control,
    handleSubmit,
    formState: { isDirty, isSubmitting },
  } = useForm<CookMealFormValues>({
    resolver: yupResolver(cookMealSchema),
    defaultValues: { servings: String(meal.defaultServings), notes: '' },
    mode: 'onTouched',
  });
  const typedServings = useWatch({ control, name: 'servings' });
  const {
    lines,
    status,
    change,
    holdQuestions,
    reread,
    isEdited,
    isOutdated,
    cook,
    recordOnly,
  } = useRecipeCookingActions({
    recipeId: meal.recipeId,
    servings: servingsShown(typedServings, meal.defaultServings),
    startedFrom: meal.startedFrom,
    pantry: meal.pantry,
    plannedMeal: { id: meal.id },
    onMealChanged,
  });
  useSheetUnsavedInput(isDirty || isEdited);

  const [showsAll, setShowsAll] = useState(false);
  const [foldedOpen, setFoldedOpen] = useState(false);
  const [openLine, setOpenLine] = useState<string | null>(null);
  const [sizing, setSizing] = useState<PantryItem | null>(null);
  const [choosingFor, setChoosingFor] = useState<string | null>(null);
  const stacks = usePantryItemsIn(meal.pantry.pantryId) ?? [];
  const canChoose = stacks.some(({ heldQuantity }) => heldQuantity > 0);

  const unavailable =
    status === 'unavailable'
      ? t(
          withoutAccount
            ? 'cookSheet.unavailableWithoutAccount'
            : 'cookSheet.unavailable',
        )
      : null;
  useEffect(() => {
    if (unavailable) requirePlatform('screenReader').announce(unavailable);
  }, [unavailable]);

  const looks = lines.filter(({ place }) => place === 'look');
  const folded = lines.filter(({ place }) => place !== 'look');
  const ready = folded.filter(line => drawsOf(line).length > 0).length;
  const hidden = showsAll ? 0 : Math.max(0, looks.length - LOOKS_SHOWN);

  const enterSize = (stack: PantryItem) => {
    holdQuestions();
    setSizing(stack);
  };

  const submit = (record: typeof cook) => {
    void handleSubmit(async ({ servings, notes }) => {
      const outcome = await record({
        servings: servingsShown(servings, meal.defaultServings),
        notes: notes || undefined,
      });
      if (outcome === 'done') onClose();
    }, reportValidationErrors)();
  };

  return (
    <>
      <SheetHeaderSlot>
        <SheetHeader
          title={t('markCookedModal.markCooked')}
          onClose={onClose}
        />
      </SheetHeaderSlot>

      <Text role="heading" numberOfLines={2}>
        {meal.recipeName}
      </Text>

      <Controller
        control={control}
        name="servings"
        render={({ field, fieldState }) => (
          <AmountInput
            ref={field.ref}
            label={t('markCookedModal.servingsMade')}
            value={field.value}
            onChangeText={field.onChange}
            min={1}
            placeholder={String(meal.defaultServings)}
            error={fieldState.error?.message}
            testID={recipesTestIDs.cookServings}
          />
        )}
      />

      {unavailable ? (
        <Text
          role="caption"
          tone="warning"
          testID={recipesTestIDs.cookReviewUnavailable}
        >
          {unavailable}
        </Text>
      ) : null}
      {isOutdated ? (
        <View>
          <Text role="caption" tone="warning">
            {t('cookSheet.outdated')}
          </Text>
          <View style={styles.linkRow}>
            <TextLink label={t('labels.tryAgain')} onPress={reread} />
          </View>
        </View>
      ) : null}
      {status === 'loading' && lines.length === 0 ? (
        <Loading layout="inline" size="small" />
      ) : null}

      {looks.length > 0 ? (
        <View>
          <Text role="bodyStrong">{t('cookSheet.needsLook')}</Text>
          {looks.slice(0, looks.length - hidden).map(line => (
            <IngredientMatchRow
              key={line.ingredient.id}
              line={line}
              isOpen
              onChange={made => change(line.ingredient.id, made)}
              onEnterSize={enterSize}
              onChooseItem={
                canChoose ? () => setChoosingFor(line.ingredient.id) : undefined
              }
            />
          ))}
          {hidden > 0 ? (
            <View style={styles.linkRow}>
              <TextLink
                label={t('cookSheet.showMore', { count: hidden })}
                onPress={() => setShowsAll(true)}
              />
            </View>
          ) : null}
        </View>
      ) : null}

      {folded.length > 0 ? (
        <View>
          <CollapsibleSection
            title={
              ready > 0
                ? t('cookSheet.ready', { count: ready })
                : t('cookSheet.otherIngredients')
            }
            expanded={foldedOpen}
            onToggle={() => setFoldedOpen(shown => !shown)}
          >
            {folded.map(line => {
              const { id } = line.ingredient;
              return (
                <IngredientMatchRow
                  key={id}
                  line={line}
                  isOpen={openLine === id}
                  onToggle={() =>
                    setOpenLine(shown => (shown === id ? null : id))
                  }
                  onChange={made => change(id, made)}
                  onEnterSize={enterSize}
                  onChooseItem={
                    canChoose ? () => setChoosingFor(id) : undefined
                  }
                />
              );
            })}
          </CollapsibleSection>
        </View>
      ) : null}

      <Controller
        control={control}
        name="notes"
        render={({ field, fieldState }) => (
          <FormInput
            ref={field.ref}
            label={t('labels.notesOptional')}
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            placeholder={t('markCookedModal.notesPlaceholder')}
            multiline
            numberOfLines={2}
          />
        )}
      />

      <View style={styles.actions}>
        {/* Busy until its draws are shown, so nobody confirms one unseen. */}
        <Button
          title={t('cookSheet.cooked')}
          onPress={() => submit(cook)}
          loading={isSubmitting || status === 'loading'}
          fullWidth
          testID={recipesTestIDs.cookConfirm}
        />
        <Button
          title={t('cookSheet.recordOnly')}
          variant="ghost"
          onPress={() => submit(recordOnly)}
          disabled={isSubmitting}
          fullWidth
          testID={recipesTestIDs.cookRecordOnly}
        />
      </View>

      <PackageSizeSheet
        stack={sizing}
        onClose={() => setSizing(null)}
        onSaved={reread}
      />
      <PantryItemPickerSheet
        line={
          lines.find(({ ingredient }) => ingredient.id === choosingFor) ?? null
        }
        stacks={stacks}
        onPick={stackId => {
          if (choosingFor) change(choosingFor, { stackId });
        }}
        onClose={() => setChoosingFor(null)}
      />
    </>
  );
};

const styles = StyleSheet.create(theme => ({
  // A link in a column sits in a row, to keep its own width.
  linkRow: {
    flexDirection: 'row',
    paddingVertical: theme.spacing.sm,
  },
  actions: {
    gap: theme.spacing.xs,
  },
}));
