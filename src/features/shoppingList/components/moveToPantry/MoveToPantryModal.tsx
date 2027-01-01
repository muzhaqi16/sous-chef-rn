import React from 'react';
import { View } from 'react-native';
import { useMoney } from '#hooks/settings/useMoney';
import { useTranslation } from '#i18n';
import { DropdownStack } from '#components/atoms/DropdownStack';
import { StyleSheet } from 'react-native-unistyles';
import { BaseSwitch } from '#components/atoms/BaseSwitch';
import { AmountInput } from '#components/molecules/AmountInput';
import { FormInput } from '#components/atoms/FormInput';
import { DatePickerField } from '#components/molecules/DatePickerField';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import { useOpening } from '#hooks/ui/useOpening';
import { UnitAutocompleteField } from '#features/catalog/ui/autocomplete/UnitAutocompleteField';
import { useExpiryPlaceholder } from '#features/catalog/hooks/useExpiryPlaceholder';
import { PackageContentsFields } from '#features/catalog/ui/PackageContentsFields';
import { formatQuantityForDisplay, unitLabel } from '#utils/formatQuantity';
import { Text } from '#components/atoms/Text';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';
import type { MoveToPantryInput } from '#features/shoppingList/domain/moveToPantry';
import { useMoveToPantryItem } from '#features/shoppingList/hooks/useMoveToPantryItem';
import { PantrySelector } from './PantrySelector';
import { StorageStateControl } from '#features/catalog/ui/StorageStateControl';
import { localizeNumericHint } from '#utils/formatters/number';
import { BoughtAtLine } from '#features/catalog/ui/BoughtAtLine';
import { PerUnitHint } from '#features/shoppingList/components/PerUnitHint';
import type { StoreCorrecting } from '#features/shoppingList/hooks/useStoreCorrection';
import { Sheet } from '#components/templates/Sheet';
import { Controller } from 'react-hook-form';
import type { MoveTarget } from '#features/shoppingList/domain/moveTargets';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import {
  useMoveToPantryForm,
  type LoadedMoveItem,
} from '#features/shoppingList/hooks/useMoveToPantryForm';

interface MoveToPantryModalProps {
  visible: boolean;
  shoppingListItemId: string | null;
  pantries: readonly MoveTarget[];
  /** Stands in for the pantry choice when the read behind it failed. */
  pantriesUnavailable?: React.ReactNode;
  selectedPantryId: string | null;
  onClose: () => void;
  /** Resolves true once the move is applied or queued; a refusal keeps the sheet open. */
  onConfirm: (input: MoveToPantryInput) => Promise<boolean>;
  /** Server unreachable (offline / API down) — disables the confirm action. */
  confirmDisabled?: boolean;
  /** False leaves out the amount paid, and the move records no price. */
  askPrice?: boolean;
  /** The list's, which a price paid is in; null while the list is not held. */
  currency: string | null;
  /** Who may correct where the line was bought, and whether that shows. */
  storeCorrection: Pick<
    StoreCorrecting,
    'homeId' | 'canCorrect' | 'showsStore'
  >;
  /** Why the moved line can't come off its list, which then keeps it. */
  staysOnListReason?: string;
}

type MoveToPantryFormProps = Omit<
  MoveToPantryModalProps,
  'visible' | 'shoppingListItemId'
> & { moveItem: LoadedMoveItem };

/** One opening of the move, its fields driven by `useMoveToPantryForm`. */
const MoveToPantryForm: React.FC<MoveToPantryFormProps> = ({
  moveItem,
  pantries,
  pantriesUnavailable,
  selectedPantryId,
  onClose,
  onConfirm,
  confirmDisabled = false,
  askPrice = true,
  currency,
  storeCorrection,
  staysOnListReason,
}) => {
  const { t } = useTranslation('shoppingList');
  const expiryPlaceholder = useExpiryPlaceholder();
  const money = useMoney();
  const { shoppingListItem, purchasedQuantity } = moveItem;
  const form = useMoveToPantryForm({
    moveItem,
    selectedPantryId,
    askPrice,
    currency,
    staysOnList: !!staysOnListReason,
    onConfirm,
    onClose,
  });
  const { control } = form;
  useSheetUnsavedInput(form.isDirty);
  // A missing or zero requested quantity reads as one.
  const lineQuantity =
    purchasedQuantity ?? ((shoppingListItem.quantity ?? 0) || 1);

  return (
    <>
      <SheetHeaderSlot>
        <SheetHeader
          title={t('moveToPantry.title')}
          onClose={onClose}
          confirm={{
            accessibilityLabel: t('moveToPantry.title'),
            onPress: form.submit,
            disabled: confirmDisabled,
            loading: form.isMoving,
            testID: shoppingListTestIDs.moveToPantryConfirm,
          }}
        />
      </SheetHeaderSlot>
      {/* Item Info */}
      <View style={styles.itemInfo}>
        <Text role="heading" style={styles.itemName}>
          {shoppingListItem.itemName}
        </Text>
        <Text role="body" tone="secondary">
          {t(
            purchasedQuantity != null
              ? 'moveToPantry.purchasedAmount'
              : 'moveToPantry.requestedAmount',
            {
              amount: formatQuantityForDisplay(lineQuantity),
              unit: unitLabel(form.lineUnit, { quantity: lineQuantity }),
            },
          )}
        </Text>
      </View>

      {/* Pantry Selector */}
      {pantriesUnavailable}
      <PantrySelector
        pantries={pantries}
        selectedPantryId={form.pantryId}
        onSelect={form.selectPantry}
        error={form.pantryError}
      />

      {/* Quantity and Unit Input */}
      <DropdownStack>
        <Controller
          control={control}
          name="quantityInput"
          // The size's count rule reads the quantity.
          rules={{ deps: ['packageSizeInput'] }}
          render={({ field: quantity, fieldState: quantityState }) => (
            <AmountInput
              ref={quantity.ref}
              label={t('labels.quantity')}
              value={quantity.value}
              onChangeText={text => {
                quantity.onChange(text);
                form.quantityTyped(text);
              }}
              required
              error={quantityState.error?.message}
              testID={shoppingListTestIDs.moveToPantryQuantity}
              unit={form.amountUnit}
              wholeOne={form.isSized ? 1 : null}
              unitField={
                <Controller
                  control={control}
                  name="unitValue"
                  render={({ field, fieldState }) => (
                    <UnitAutocompleteField
                      chaining={{ inputRef: field.ref }}
                      variant="inline"
                      label={t('labels.unit')}
                      value={field.value}
                      onChangeText={field.onChange}
                      placeholder={t('moveToPantry.unitPlaceholder')}
                      required
                      error={fieldState.error?.message}
                      onUnitSelected={(picked, _name, pickedType) =>
                        form.selectUnit(picked, pickedType)
                      }
                    />
                  )}
                />
              }
            />
          )}
        />

        {/* Remove from List Toggle */}
        <View style={styles.toggleSection}>
          <View style={styles.toggleInfo}>
            <Text role="bodyStrong">
              {t('moveToPantry.removeFromShopping')}
            </Text>
            <Text
              role="caption"
              tone="secondary"
              style={styles.toggleDescription}
            >
              {staysOnListReason ?? t('moveToPantry.removeFromShoppingDesc')}
            </Text>
          </View>
          <Controller
            control={control}
            name="shouldRemoveFromList"
            render={({ field }) => (
              <BaseSwitch
                accessibilityLabel={accessibilityLabelOf(
                  t('moveToPantry.removeFromShopping'),
                  staysOnListReason,
                )}
                value={!staysOnListReason && field.value}
                onValueChange={field.onChange}
                disabled={!!staysOnListReason}
              />
            )}
          />
        </View>

        {storeCorrection.showsStore(shoppingListItem) ? (
          <BoughtAtLine
            store={form.boughtAt}
            homeId={storeCorrection.homeId}
            canChange={storeCorrection.canCorrect(shoppingListItem)}
            onPick={form.pickStore}
            testID={shoppingListTestIDs.moveToPantryStore}
            fieldTestID={shoppingListTestIDs.moveToPantryStoreField}
          />
        ) : null}

        {/* Package size (Optional) */}
        <View>
          <Controller
            control={control}
            name="packageSizeInput"
            // The size's unit rule reads the size.
            rules={{ deps: ['packageSizeUnitValue'] }}
            render={({ field: size, fieldState: sizeState }) => (
              <Controller
                control={control}
                name="packageSizeUnitValue"
                render={({ field: unit, fieldState: unitState }) => (
                  <PackageContentsFields
                    variant="inline"
                    sizeRef={size.ref}
                    unitRef={unit.ref}
                    size={size.value}
                    onSizeChange={size.onChange}
                    sizeError={sizeState.error?.message}
                    unit={unit.value}
                    onUnitChange={unit.onChange}
                    unitError={unitState.error?.message}
                    unitTestID={shoppingListTestIDs.moveToPantryPackageSizeUnit}
                    onUnitSelected={(picked, _name, pickedType) =>
                      form.selectSizeUnit(picked, pickedType)
                    }
                  />
                )}
              />
            )}
          />
          <Text role="caption" tone="secondary" style={styles.perUnitHint}>
            {t('moveToPantry.packageSizeHint')}
          </Text>
        </View>

        {/* Storage State */}
        <Controller
          control={control}
          name="storageState"
          render={({ field }) => (
            <StorageStateControl
              label={t('moveToPantry.storageType')}
              value={field.value}
              onChange={field.onChange}
              offersUsual
            />
          )}
        />

        <DatePickerField
          label={t('labels.expirationDate')}
          value={form.expirationDate ?? null}
          onChange={form.changeExpiry}
          placeholder={expiryPlaceholder}
          minimumDate={new Date()}
          clearable
        />

        {/* Total paid (Optional) */}
        {askPrice ? (
          <View>
            <Controller
              control={control}
              name="actualPriceInput"
              render={({ field, fieldState }) => (
                <FormInput
                  ref={field.ref}
                  label={t('labels.totalPaid')}
                  value={field.value}
                  onChangeText={text => {
                    field.onChange(text);
                    form.priceTyped();
                  }}
                  placeholder={localizeNumericHint('0.00')}
                  keyboardType="decimal-pad"
                  error={fieldState.error?.message}
                />
              )}
            />
            {form.perUnitPrice != null ? (
              <PerUnitHint
                price={money(form.perUnitPrice, currency)}
                unit={form.unitValue.trim()}
                style={styles.perUnitHint}
              />
            ) : null}
          </View>
        ) : null}

        {/* Notes (Optional) */}
        <Controller
          control={control}
          name="notes"
          render={({ field }) => (
            <FormInput
              ref={field.ref}
              label={t('labels.notesOptional')}
              value={field.value}
              onChangeText={field.onChange}
              placeholder={t('moveToPantry.notesPlaceholder')}
              multiline
              numberOfLines={2}
            />
          )}
        />
      </DropdownStack>
    </>
  );
};

export const MoveToPantryModal: React.FC<MoveToPantryModalProps> = ({
  visible,
  shoppingListItemId,
  ...form
}) => {
  const moveItem = useMoveToPantryItem(shoppingListItemId);
  const { shoppingListItem } = moveItem;
  const open = visible && !!shoppingListItem;
  const opening = useOpening(open);

  return (
    <Sheet
      mode="form"
      headerFromContent
      visible={open}
      onDismiss={form.onClose}
      contentContainerStyle={styles.contentContainer}
      style={styles.scrollView}
    >
      {opening && shoppingListItem ? (
        <MoveToPantryForm
          // A new line or pantry seeds afresh, as a new opening does.
          key={`${opening.id}:${shoppingListItem.id}:${form.selectedPantryId}`}
          moveItem={{ ...moveItem, shoppingListItem }}
          {...form}
        />
      ) : null}
    </Sheet>
  );
};

const styles = StyleSheet.create(theme => ({
  scrollView: {
    flex: 1,
  },
  perUnitHint: {
    marginTop: theme.spacing.xs,
  },
  contentContainer: {
    paddingBottom: theme.spacing.md,
  },
  itemInfo: {
    padding: theme.spacing.md,
    backgroundColor: theme.colors.surfaceVariant,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
  },
  itemName: {
    marginBottom: theme.spacing.xs,
  },
  toggleSection: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: theme.spacing.md,
  },
  toggleInfo: {
    flex: 1,
    marginRight: theme.spacing.md,
  },
  toggleDescription: {
    marginTop: theme.spacing.xs,
  },
}));
