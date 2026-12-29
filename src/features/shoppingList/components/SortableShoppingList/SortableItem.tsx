import React, { useEffect } from 'react';
import { IconButton } from '#components/atoms/IconButton';
import { RowCard } from '#components/atoms/RowCard';
import { useTranslation } from '#i18n';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import type { ListRenderItemInfo } from '@shopify/flash-list';
import { SwipeableItem } from '#components/organisms/SwipeableItem/SwipeableItem';
import { ListItem } from '#components/molecules/ListItem';
import { AnimatedCheckbox } from '#features/shoppingList/components/AnimatedCheckbox';
import { QuantityBadge } from '#features/shoppingList/components/QuantityBadge';
import {
  formatQuantityWithUnit,
  unitLabel,
  readingNotation,
} from '#utils/formatQuantity';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';
import { RowThumbnail } from '#components/atoms/RowThumbnail';
import { Text } from '#components/atoms/Text';
import { alertService } from '#services/alertService';
import { useIsPendingSync } from '#hooks/offline/useIsPendingSync';

import { emitTutorialEvent } from '#domain/tutorialEvents';
import { useFirstShopRowTargets } from '#features/shoppingList/context/FirstShopTourContext';
import { resolveImageUrl } from '#utils/imageUtils';
import { firstNonBlank } from '#domain/firstNonBlank';
import { shownLineReading } from '#features/shoppingList/utils/lineReading';
import { useSortableListActions } from './SortableListActionsContext';
import { useItemSwipeActions } from '#components/organisms/itemSwipeActionsContext';
import { resolveRowActions } from '#components/organisms/SwipeableItem/commonActions';
import {
  useShoppingListRowOptions,
  useSortableListTheme,
} from './SortableListThemeContext';
import type { ShoppingListRowItem } from './types';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { suggestedLineCost } from '#features/shoppingList/utils/suggestedLineCost';
import { useCurrencyDecimals } from '#hooks/settings/useMoney';
import { useMeasuredRect } from '#hooks/ui/useMeasuredRect';
import { usePreservedListedLine } from '#entities/shoppingList/shoppingListData';

/**
 * The row subscribes to its own line's row and derives display data inline —
 * there is no upstream transform pipeline.
 */
type SwipeableListItemProps = ListRenderItemInfo<ShoppingListRowItem>;

const SwipeableListItemComponent: React.FC<SwipeableListItemProps> = ({
  item: rowItem,
  index,
}) => {
  // Per-row subscription: this cell re-renders only for its own line's row.
  // A recycled cell's undefined item is dropped by the list's `renderItem`.
  const line = usePreservedListedLine(rowItem.id);

  // One list-level useUnistyles, rather than a theme subscription per row.
  const themeColors = useSortableListTheme();

  const { t } = useTranslation('shoppingList');

  const { actions, permissions } = useSortableListActions();
  const {
    onItemPress,
    onTogglePurchase,
    onMoveToPantry,
    onQuantityPress,
    onSwipeableWillOpen,
    onSwipeableClose,
    onRemoveRow,
  } = actions;

  // Both are required, so there is no absent answer to have an opinion about.
  // The swipe descriptors come from the screen rather than the actions bag, so
  // these two are gated here; every handler is withheld upstream instead.
  const { canRemoveItems, canEditItems } = permissions;

  // The List's tips point only at the first row.
  const tour = useFirstShopRowTargets();
  const registerRect = tour?.registerRect;

  // Forced to match the active tab, so a freshly toggled row paints the new
  // state before the cache propagates.
  const isPurchased = rowItem.isPurchased;
  const itemId = rowItem.id;
  // Read from its own context: the command bag publishes behind a ref children
  // see too late.
  const itemSwipeActions = useItemSwipeActions();
  const swipeActions = resolveRowActions(itemSwipeActions, itemId, onRemoveRow);

  // Already in the pantry. The bulk move filters on the same stamp, so a
  // "move to pantry" here would do nothing: its button says so and offers to
  // take the line off. Cleared server-side when the line goes unpurchased again.
  const isStocked = !!line?.purchaseInfo.movedToPantryAt;

  // The swipe's own delete, so both ways off the list run the same write.
  const removeAction = canRemoveItems
    ? swipeActions?.right?.find(action => action.key === 'delete')
    : undefined;

  // Defaults until the row is held: the hooks below run before the empty cell
  // returns.
  const itemName = line?.itemName ?? '';
  const category = line?.categoryName ?? null;
  const categoryLabel = firstNonBlank(category?.split(',')[0])?.trim();
  const quantity = line?.quantity ?? 0;
  const quantityInput = line?.quantityInput ?? null;
  const { showImages, readingSystem, showPrices } = useShoppingListRowOptions();
  const decimalsOf = useCurrencyDecimals();
  // A substitute is similar products' price, never shown as the product's own.
  const suggested = isPurchased || !showPrices ? null : line?.suggestedPrice;
  const suggestedCost = suggestedLineCost(
    suggested?.price,
    quantity,
    decimalsOf,
  );
  const estimate = suggestedCost
    ? t(
        suggested?.substitute
          ? 'shoppingListScreens.suggestedLinePriceSimilar'
          : 'shoppingListScreens.approxPrice',
        { price: suggestedCost },
      )
    : null;
  const isPendingSync = useIsPendingSync(itemId);
  // The note first: it was written for whoever shops, and the line is cut short.
  const note = firstNonBlank(line?.notes)?.trim();
  const detailText =
    [note, categoryLabel, estimate].filter(Boolean).join(' · ') || undefined;
  const subtitle = isPendingSync ? (
    <Text
      role="footnote"
      tone="secondary"
      style={styles.pendingSync}
      testID={shoppingListTestIDs.itemPendingSync(itemId)}
    >
      {t('status.syncing')}
    </Text>
  ) : (
    detailText
  );
  const shownReading = line ? shownLineReading(line, readingSystem) : null;
  const shownQuantity = shownReading ? shownReading.value : quantity;
  // 0.5 kg, not "1/2 kg": a reading takes its unit's notation, as the pantry's do.
  const shownNotation = shownReading
    ? readingNotation(shownReading)
    : undefined;
  const shownAs = { quantity: shownQuantity, notation: shownNotation };
  // The line's own word reads as its unit's copy where a unit has it: "2 cans".
  const ownWord = firstNonBlank(line?.unitLabel);
  const unitDisplay = unitLabel(
    shownReading ?? (ownWord ? { symbol: ownWord } : line?.unit),
    shownAs,
  );
  const shownQuantityInput = shownReading ? null : quantityInput;
  // `resolveImageUrl` takes a structural { item?: { images, imageUrl } }, so the
  // line feeds it directly.
  const imageUrl = resolveImageUrl(line);

  const firstToBuy = index === 0 && !isPurchased;
  const isTutorialItemCardTarget = !!tour?.wanted.itemCard && firstToBuy;
  const isTutorialCheckboxTarget = !!tour?.wanted.checkbox && firstToBuy;
  // Measured as soon as it is wanted, before the tip shows, so the tip has a
  // target to point at when it starts.
  const isTutorialArchiveTarget =
    !!tour?.wanted.archiveIcon && index === 0 && isPurchased;

  // `registerRect` only ever sets, so each rect must be cleared when this row
  // stops being the step's target (purchased, removed, step advanced, cell
  // recycled) or the coach mark spotlights a vanished element.
  // Keyed on the stable `registerRect`: a cleanup that ran on every change of
  // the context would clear the rect while its tip still shows.
  useEffect(() => {
    if (!isTutorialCheckboxTarget) return;
    return () => registerRect?.('checkbox', null);
  }, [isTutorialCheckboxTarget, registerRect]);

  useEffect(() => {
    if (!isTutorialArchiveTarget) return;
    return () => registerRect?.('archiveIcon', null);
  }, [isTutorialArchiveTarget, registerRect]);

  useEffect(() => {
    if (!isTutorialItemCardTarget) return;
    return () => registerRect?.('itemCard', null);
  }, [isTutorialItemCardTarget, registerRect]);

  const { ref: checkboxRef, measure: measureCheckbox } = useMeasuredRect(
    isTutorialCheckboxTarget
      ? rect => tour.registerRect('checkbox', rect)
      : undefined,
  );
  const { ref: archiveIconRef, measure: measureArchiveIcon } = useMeasuredRect(
    isTutorialArchiveTarget
      ? rect => tour.registerRect('archiveIcon', rect)
      : undefined,
  );
  const { ref: itemCardRef, measure: measureItemCard } = useMeasuredRect(
    isTutorialItemCardTarget
      ? rect => tour.registerRect('itemCard', rect)
      : undefined,
  );

  const explainStocked = () => {
    const title = t('shoppingList.alreadyInPantry');
    if (!removeAction) {
      alertService.alert(title);
      return;
    }
    alertService.alert(
      title,
      t('shoppingList.removeStockedBody', { name: itemName }),
      [
        { text: t('labels.cancel'), style: 'cancel' },
        {
          text: t('moveToPantry.removeFromShopping'),
          onPress: removeAction.onPress,
        },
      ],
    );
  };

  const trailingActions = (() => {
    const stockedButton = isPurchased && isStocked && (
      <IconButton
        name="archive"
        size="md"
        color={themeColors?.textSecondary}
        onPress={explainStocked}
        accessibilityLabel={t('shoppingList.alreadyInPantry')}
        testID={shoppingListTestIDs.itemStocked(itemId)}
        // Laid out as the move button it replaces, so the quantity holds still.
        pulled="end"
      />
    );

    const archiveIcon = isPurchased && !isStocked && !!onMoveToPantry && (
      <View
        ref={archiveIconRef}
        collapsable={false}
        onLayout={isTutorialArchiveTarget ? measureArchiveIcon : undefined}
      >
        <IconButton
          name="archive-outline"
          size="md"
          color={themeColors?.primary}
          onPress={() => onMoveToPantry(itemId)}
          accessibilityLabel={t('moveToPantry.title')}
          testID={shoppingListTestIDs.itemMoveToPantry(itemId)}
          // Its start stays whole beside the quantity's target.
          pulled="end"
        />
      </View>
    );

    return (
      <View style={styles.rightElementContainer}>
        <QuantityBadge
          // Keyed by item id so a test can open one specific row's sheet.
          testID={shoppingListTestIDs.itemQuantity(itemId)}
          quantity={shownQuantity}
          quantityInput={shownQuantityInput}
          notation={shownNotation}
          unit={unitDisplay}
          // The handler is withheld from a viewer who may not edit, so its
          // absence is the gate — the sheet it opens is fully interactive and
          // its Save arms as soon as the value changes. A bought line's badge
          // disables itself.
          onPress={() => onQuantityPress?.(itemId)}
          disabled={!onQuantityPress}
          isPurchased={isPurchased}
          themeColors={themeColors}
        />
        {archiveIcon}
        {stockedButton}
      </View>
    );
  })();

  const leftElement = (() => {
    if (!showImages) return null;
    return (
      <RowThumbnail
        uri={imageUrl}
        style={isPurchased ? styles.dimmed : undefined}
        testID={shoppingListTestIDs.itemPhoto(itemId)}
      />
    );
  })();

  const checkboxElement = (() => {
    if (!onTogglePurchase) return null;

    const checkbox = (
      <AnimatedCheckbox
        checked={isPurchased}
        itemId={itemId}
        accessibilityLabel={itemName}
        // A tap toggles with default values, and the row moves to the other
        // tab; recording actual qty/price is the long-press.
        onPress={() => onTogglePurchase(itemId)}
        size={28}
        testID={shoppingListTestIDs.itemCheckbox(itemId)}
      />
    );

    if (isTutorialCheckboxTarget) {
      return (
        <View ref={checkboxRef} collapsable={false} onLayout={measureCheckbox}>
          {checkbox}
        </View>
      );
    }

    return checkbox;
  })();

  // An empty cell rather than nothing, so the FlashList slot stays stable
  // until the device holds the whole row.
  if (!line) {
    return <View />;
  }

  return (
    <RowCard>
      {isTutorialItemCardTarget ? (
        <View
          ref={itemCardRef}
          collapsable={false}
          onLayout={measureItemCard}
          style={styles.measureOverlay}
          pointerEvents="none"
        />
      ) : null}
      <SwipeableItem
        itemId={itemId}
        // The checkbox is labelled with the name too: derived, it is read twice.
        accessibilityLabel={accessibilityLabelOf(
          itemName,
          isPurchased && t('labels.purchased'),
          isPendingSync ? t('status.syncing') : detailText,
          formatQuantityWithUnit(
            shownQuantity,
            { symbol: unitDisplay },
            {
              quantityInput: shownQuantityInput,
              notation: shownNotation,
            },
          ),
          isPurchased && isStocked && t('shoppingList.alreadyInPantry'),
        )}
        // Keyed by id, not index: a drag would repoint an index-keyed testID at
        // a different row. Swipe actions append `-edit` / `-delete`.
        testIDPrefix={shoppingListTestIDs.itemRow(itemId)}
        onPress={onItemPress ? () => onItemPress(itemId) : undefined}
        // Hold an unpurchased row to record actual qty/price; falls back to
        // details otherwise. The tutorial advances when that sheet CLOSES
        // (ShoppingListModalsContext), not here where it has only just opened.
        onLongPress={
          !isPurchased && onTogglePurchase
            ? () => onTogglePurchase(itemId, { withDetails: true })
            : onItemPress
            ? () => onItemPress(itemId)
            : undefined
        }
        // Edit left, delete right. The descriptors come from the screen; the
        // permission gate stays here because it is per-row.
        leftActions={canEditItems ? swipeActions?.left : undefined}
        rightActions={canRemoveItems ? swipeActions?.right : undefined}
        friction={1}
        onSwipeableWillOpen={ref => {
          onSwipeableWillOpen?.(ref);
          emitTutorialEvent('list.rowSwiped');
        }}
        onSwipeableClose={() => {
          onSwipeableClose?.();
          // Back in place, its spotlight targets moved without a layout.
          if (isTutorialCheckboxTarget) measureCheckbox();
          if (isTutorialItemCardTarget) measureItemCard();
        }}
      >
        {press => (
          <ListItem
            swipe={press}
            title={itemName}
            subtitle={subtitle}
            // A note says why it is listed; its price still shows beside it.
            subtitleNumberOfLines={note ? 2 : 1}
            trailingActions={trailingActions}
            leftElement={leftElement}
            checkboxElement={checkboxElement}
            isPurchased={isPurchased}
            themeColors={themeColors}
          />
        )}
      </SwipeableItem>
    </RowCard>
  );
};

const styles = StyleSheet.create(theme => ({
  rightElementContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
  },
  measureOverlay: {
    ...StyleSheet.absoluteFillObject,
  },
  dimmed: {
    opacity: 0.5,
  },
  pendingSync: {
    fontStyle: 'italic',
  },
}));

export const SwipeableListItem = SwipeableListItemComponent;
