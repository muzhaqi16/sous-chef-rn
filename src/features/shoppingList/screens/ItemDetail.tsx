import React, { useState } from 'react';
import { View } from 'react-native';
import type { StaticScreenProps } from '@react-navigation/native';
import { StyleSheet } from 'react-native-unistyles';
import { useCurrencyDecimals, useMoney } from '#hooks/settings/useMoney';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import { useTranslation } from '#i18n';
import { formatNetWeightDisplay, unitLabel } from '#utils/formatQuantity';
import { useShoppingListItemDetail } from '#features/shoppingList/hooks/useShoppingListItemDetail';
import { useTypicalForLabel } from '#hooks/settings/useTypicalForLabel';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { Icon } from '#components/atoms/Icon';
import { CollapsingHeroDetail } from '#components/templates/CollapsingHeroDetail';
import { ClickableInfoPanel } from '#components/molecules/ClickableInfoPanel';
import { NutritionSummary } from '#features/catalog/ui/NutritionSummary';
import { GalleryHero } from '#features/catalog/ui/GalleryHero';
import { ItemPhotoViewer } from '#features/catalog/ui/ItemPhotoViewer/ItemPhotoViewer';
import { FormattedItemSubtitle } from '#components/molecules/FormattedItemSubtitle';
import { resolveImageUrl } from '#utils/imageUtils';
import { entryGallery } from '#features/catalog/domain/entryGallery';
import { hasNutritionData } from '#domain/nutrition';
import { useScreenTransition } from '#hooks/performance/useScreenTransition';
import { useShoppingListDetails } from '#features/shoppingList/hooks/useShoppingListDetails';
import { useEditRefusal } from '#features/shoppingList/hooks/useAddRefusal';
import { useShoppingListPermissions } from '#features/shoppingList/hooks/useShoppingListPermissions';
import { useStoreCorrection } from '#features/shoppingList/hooks/useStoreCorrection';
import { useShowShoppingListImages } from '#features/shoppingList/hooks/useShowShoppingListImages';
import { CachedImage } from '#components/atoms/CachedImage';
import {
  hasShelfPrices,
  useStoreShelfPrices,
} from '#features/catalog/hooks/useStoreShelfPrices';
import { StoreShelfPriceList } from '#features/catalog/ui/StoreShelfPriceList';
import { Text } from '#components/atoms/Text';
import { DetailSection } from '#components/molecules/DetailSection';
import { InfoRow } from '#components/atoms/InfoRow';
import { DetailTitleRow } from '#components/atoms/DetailTitleRow';
import {
  priorityOptionOf,
  priorityLabelKey,
} from '#features/shoppingList/utils/priority';
import { totalFromUnitPrice } from '#entities/shoppingList/domain/purchasePrice';
import { BoughtAtLine } from '#features/catalog/ui/BoughtAtLine';
import { PerUnitHint } from '#features/shoppingList/components/PerUnitHint';
import { formatMonthDayYear } from '#utils/formatters/date';
import { purchaseDay } from '#domain/dateKey';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { useUserId, useUsesWithoutAccount } from '#store/useAppStore';
import { useReportPhotoHeaderAction } from '#features/catalog/ui/useReportPhotoHeaderAction';
import { firstNonBlank } from '#domain/firstNonBlank';
import { personName } from '#utils/formatters/memberFormatters';
import type { LineOrigin } from '#entities/shoppingList/domain/listLine';
import type { TranslationKey } from '#i18n';
import { HeldDataGate } from '#components/templates/HeldDataGate';

/**
 * The flow that put a line on the list. Null for a line someone typed, for a
 * meal-plan line (its own row says so) and for a context this build predates.
 */
function addedFromSourceKey(
  context: LineOrigin,
): TranslationKey<'shoppingList'> | null {
  switch (context) {
    case 'EXPIRING':
      return 'shoppingListScreens.addedFromSource.expiring';
    case 'LOW_STOCK':
      return 'shoppingListScreens.addedFromSource.lowStock';
    case 'PANTRY_MISSING':
      return 'shoppingListScreens.addedFromSource.pantryMissing';
    case 'FROM_RECIPE':
      return 'shoppingListScreens.addedFromSource.recipe';
    case 'RECURRING':
      return 'shoppingListScreens.addedFromSource.recurring';
    case 'SUGGESTED':
      return 'shoppingListScreens.addedFromSource.suggested';
    case 'FROM_MEAL_PLAN':
    case 'MANUAL':
    default:
      return null;
  }
}

type RouteParams = {
  listId: string;
  itemId: string;
};

/** InfoRow preset for the detail cards — the same treatment PantryDetailInfo
 *  uses (secondary label, md vertical padding, divider, no colon), so the
 *  two item-detail screens render label/value rows identically. */
const DetailRow: React.FC<{ label: string; children: React.ReactNode }> = ({
  label,
  children,
}) => (
  <InfoRow
    label={label}
    value={null}
    showColon={false}
    labelStyle={styles.detailLabel}
    containerStyle={styles.detailRow}
  >
    {children}
  </InfoRow>
);

const ShoppingListItemDetailContent: React.FC<
  StaticScreenProps<RouteParams>
> = ({ route }) => {
  const { t } = useTranslation('shoppingList');
  const typicalForLabel = useTypicalForLabel();
  const money = useMoney();
  const decimalsOf = useCurrencyDecimals();
  // Off, the line reads with no estimate or amount paid.
  const showPrices = useBudgetAndPricesEnabled();
  const withoutAccount = useUsesWithoutAccount();
  useScreenTransition('ShoppingListItemDetail');
  const { toEditItem, toPurchaseHistory, goBack } = useAppNavigation();
  const { listId, itemId } = route.params;

  // Honor the user's "show shopping list images" setting. When off, the hero is
  // dropped everywhere images are optional — see AppSettingsScreen.
  const showShoppingListImages = useShowShoppingListImages();

  // Collapse the hero if its image fails to load (broken/unreachable URL) so the
  // screen falls back to a clean no-hero header instead of a broken-image
  // placeholder. Keyed by URI so it resets automatically for a different image.
  const [failedHeroUri, setFailedHeroUri] = useState<string | null>(null);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  const { item, notFound, state, retry } = useShoppingListItemDetail(
    itemId,
    listId,
  );
  const { shoppingList } = useShoppingListDetails(listId);
  const editRefusal = useEditRefusal(
    useShoppingListPermissions(shoppingList, useUserId()),
  );
  const boughtAt = useStoreCorrection(listId);
  const shelfPrices = useStoreShelfPrices(item?.item?.id, listId, {
    storeId: shoppingList?.targetStore?.id,
    as: 'listStore',
  });

  const handleEdit = () => {
    toEditItem({ listId, itemId });
  };

  const formatDate = (dateString?: string | null) => {
    if (!dateString) return t('labels.never');
    const date = new Date(dateString);
    return formatMonthDayYear(date);
  };

  // The shared formatter, not a local template: it upscales g→kg and ml→L, so a
  // 1500 g package reads the same here as it does in the pantry.
  const netWeightDisplay = formatNetWeightDisplay(
    item?.netWeight,
    item?.netWeightUnit,
  );

  const gallery = entryGallery(item?.image, item?.item?.photos);
  const reportPhoto = useReportPhotoHeaderAction(
    item?.item,
    item?.image,
    gallery,
    shoppingListTestIDs.itemDetailReportPhotoButton,
  );
  const itemPhotos = gallery.photos;
  const nutrition = item?.item?.nutrition ?? null;
  const nutritionFacts = nutrition?.facts ?? null;
  // A concept's typical values, titled as such and making no health claim.
  const typicalOf = nutrition?.typicalOf ?? null;
  const showImages = itemPhotos.length > 0 || !!gallery.leadImageUrl;
  const showNutrition = hasNutritionData(nutritionFacts);

  if (notFound || !item) {
    return (
      <CollapsingHeroDetail
        testID={shoppingListTestIDs.itemDetail}
        onBack={() => goBack()}
        title={t('shoppingListScreens.itemDetailsTitle')}
        state={
          notFound
            ? {
                value: 'empty',
                onRetry: retry,
                empty: {
                  icon: 'help-circle-outline',
                  title: t('errors.itemNotFound'),
                },
              }
            : { value: state, onRetry: retry }
        }
      >
        {null}
      </CollapsingHeroDetail>
    );
  }

  // SIZE_512 is the minimum acceptable resolution for a full-height hero.
  // Thumbnails are excluded from hasHero to avoid stretching a ~100px image
  // to 280px; the fallback is kept only as a CachedImage uri guard.
  const largeImageUrl = resolveImageUrl(item, 'large');
  const imageUrl = largeImageUrl ?? resolveImageUrl(item);
  // Images are optional for shopping items: only show the hero when the user
  // hasn't disabled images, a usable image actually resolves, and it didn't
  // fail to load. Otherwise CollapsingHeroDetail renders a plain solid header.
  const heroFailed = !!imageUrl && failedHeroUri === imageUrl;
  const hasHero =
    showShoppingListImages && (showImages || !!largeImageUrl) && !heroFailed;

  // Purchase History — the lightweight summary (count / last date); the full
  // list is fetched on demand by the PurchaseHistory screen.
  const purchaseHistory = item.purchaseHistory;
  const addedFromKey = addedFromSourceKey(item.origin);

  const handleViewHistory = () => {
    toPurchaseHistory({
      itemId,
      itemName: item.itemName ?? '',
    });
  };

  const purchaseHistoryItems = purchaseHistory.wasPreviouslyPurchased
    ? [
        {
          label: t('shoppingListScreens.timesPurchased'),
          value: purchaseHistory.purchaseCount,
        },
        {
          label: t('shoppingListScreens.mostRecentPurchase'),
          value: purchaseHistory.lastPurchasedAt
            ? formatMonthDayYear(purchaseDay(purchaseHistory.lastPurchasedAt))
            : 'N/A',
        },
      ]
    : [];

  // The line's own label first: a counted line reads "3 cans" of pieces.
  const lineLabel = firstNonBlank(item.unitLabel);
  const lineUnit = lineLabel ? { symbol: lineLabel } : item.item?.displayUnit;

  // Priority is stored as an Int (0 low, 1 medium, 2 high); map it back to the
  // localized label so the detail matches the form's segmented control instead
  // of showing the raw number.
  const priorityOption = priorityOptionOf(item.priority);
  const priorityLabel = priorityOption
    ? t(priorityLabelKey(priorityOption))
    : null;

  const estimatedPrice = showPrices ? item.estimatedPrice : null;
  const preferredStoreName = item.preferredStore?.name;

  // The API stores the price PER UNIT; the shopper entered the total. Show the
  // total they paid, with the split beneath it when it is not the same number.
  const purchaseInfo = item.purchaseInfo;
  const purchasedQuantity = purchaseInfo.purchasedQuantity;
  const paid = purchaseInfo.isPurchased ? purchaseInfo.purchasedPrice : null;
  const perUnitPaid = paid?.amount ?? null;
  const purchasedTotal =
    showPrices && purchasedQuantity != null
      ? totalFromUnitPrice(
          perUnitPaid,
          purchasedQuantity,
          paid ? decimalsOf(paid.currencyCode) : undefined,
        )
      : null;
  // At quantity 1 the per-unit price IS the total; repeating it reads as noise.
  const perUnitSubline =
    purchasedQuantity != null && purchasedQuantity !== 1 ? perUnitPaid : null;
  const lastEditorName = personName(item.lastEditedBy);

  return (
    <>
      <CollapsingHeroDetail
        testID={shoppingListTestIDs.itemDetail}
        onBack={() => goBack()}
        title={item.itemName ?? ''}
        actions={[
          {
            icon: 'create-outline',
            accessibilityLabel: t('labels.edit'),
            onPress: handleEdit,
            disabledReason: editRefusal,
            testID: shoppingListTestIDs.itemDetailEditButton,
          },
          ...reportPhoto.actions,
        ]}
        renderHero={
          hasHero
            ? heroHeight =>
                showImages ? (
                  <GalleryHero
                    photos={itemPhotos}
                    fallbackImageUrl={imageUrl}
                    leadImageUrl={gallery.leadImageUrl}
                    height={heroHeight}
                    onPhotoPress={setViewerIndex}
                    onPageChange={reportPhoto.onPageChange}
                    // The collapse guard for the gallery branch: a dead CDN url
                    // collapses the hero, as on the CachedImage path below.
                    onUnrenderable={() => setFailedHeroUri(imageUrl)}
                  />
                ) : (
                  <CachedImage
                    testID={shoppingListTestIDs.itemDetailHeroImage}
                    uri={imageUrl ?? ''}
                    style={[styles.heroFull, { height: heroHeight }]}
                    displaySize={heroHeight}
                    resizeMode="cover"
                    onError={() => setFailedHeroUri(imageUrl)}
                  />
                )
            : undefined
        }
      >
        <DetailTitleRow title={item.itemName ?? ''} numberOfLines={2} />

        {!!purchaseInfo.isPurchased && (
          <View style={styles.statusBadge}>
            <Icon name="checkmark-circle" size="xsPlus" tone="success" />
            <Text role="label" tone="success" style={styles.statusBadgeText}>
              {t('labels.purchased')}
            </Text>
          </View>
        )}

        <DetailSection dividedRows title={t('labels.information')}>
          <DetailRow label={t('labels.quantity')}>
            <FormattedItemSubtitle
              quantity={item.quantity}
              quantityInput={item.quantityInput}
              unit={lineUnit}
            />
          </DetailRow>
          {!!item.categoryName && (
            <DetailRow label={t('labels.category')}>
              <Text role="label">{item.categoryName}</Text>
            </DetailRow>
          )}
          {!!item.brand?.name && (
            <DetailRow label={t('labels.brand')}>
              <Text role="label">{item.brand.name}</Text>
            </DetailRow>
          )}
          {!!netWeightDisplay && (
            <DetailRow label={t('labels.netWeight')}>
              <Text role="label">{netWeightDisplay}</Text>
            </DetailRow>
          )}
          {estimatedPrice?.amount != null && (
            <DetailRow label={t('shoppingListScreens.estimatedPrice')}>
              <Text role="label">
                {money(estimatedPrice.amount, estimatedPrice.currencyCode)}
              </Text>
            </DetailRow>
          )}
          {!!purchaseInfo.isPurchased && purchasedQuantity != null && (
            <DetailRow label={t('labels.purchased')}>
              <FormattedItemSubtitle
                quantity={purchasedQuantity}
                unit={lineUnit}
              />
            </DetailRow>
          )}
          {purchasedTotal != null && (
            <DetailRow label={t('labels.totalPaid')}>
              <View style={styles.paidCell}>
                <Text role="label">
                  {money(purchasedTotal, paid?.currencyCode)}
                </Text>
                {perUnitSubline != null && (
                  <PerUnitHint
                    price={money(perUnitSubline, paid?.currencyCode)}
                    unit={unitLabel(lineUnit)}
                  />
                )}
              </View>
            </DetailRow>
          )}
          {boughtAt.showsStore(item) && (
            <View style={styles.storeRow}>
              <BoughtAtLine
                store={purchaseInfo.store}
                homeId={boughtAt.homeId}
                canChange={boughtAt.canCorrect(item)}
                onPick={store => {
                  void boughtAt.correct([itemId], store);
                }}
                testID={shoppingListTestIDs.itemDetailStore}
                fieldTestID={shoppingListTestIDs.itemDetailStoreField}
              />
            </View>
          )}
          {!!purchaseInfo.isPurchased && !!purchaseInfo.purchasedBy && (
            <DetailRow label={t('shoppingListScreens.purchasedBy')}>
              <Text role="label">
                {personName(purchaseInfo.purchasedBy) ?? t('labels.someone')}
              </Text>
            </DetailRow>
          )}
          {!!priorityLabel && (
            <DetailRow label={t('shoppingListScreens.priority')}>
              <Text role="label">{priorityLabel}</Text>
            </DetailRow>
          )}
          {!!preferredStoreName && (
            <DetailRow label={t('shoppingListScreens.store')}>
              <Text role="label">{preferredStoreName}</Text>
            </DetailRow>
          )}
          {!!item.notes && (
            <View style={styles.notesRow}>
              <Text role="caption" tone="secondary">
                {t('labels.notes')}
              </Text>
              <Text role="label">{item.notes}</Text>
            </View>
          )}
        </DetailSection>

        {hasShelfPrices(shelfPrices) && (
          <DetailSection title={t('storeShelfPrices.title')}>
            <StoreShelfPriceList {...shelfPrices} />
          </DetailSection>
        )}

        {!!showNutrition && (
          <DetailSection
            title={
              typicalOf
                ? typicalForLabel(typicalOf)
                : t('dietary.nutritionGoals')
            }
          >
            <NutritionSummary
              nutritionFacts={nutritionFacts}
              showHighlights={!typicalOf}
              compact
            />
          </DetailSection>
        )}

        {/* The server counts the purchases. */}
        {withoutAccount ? null : (
          <ClickableInfoPanel
            title={t('labels.purchaseHistory')}
            items={purchaseHistoryItems}
            onPress={handleViewHistory}
            emptyMessage={t('shoppingListScreens.noPurchaseHistory')}
          />
        )}

        <DetailSection
          dividedRows
          title={t('shoppingListScreens.additionalDetails')}
        >
          {!!item.addedBy && (
            <DetailRow label={t('shoppingListScreens.addedBy')}>
              <Text role="label">
                {personName(item.addedBy) ?? t('labels.someone')}
              </Text>
            </DetailRow>
          )}
          {!!lastEditorName && item.lastEditedBy?.id !== item.addedBy?.id && (
            <DetailRow label={t('shoppingListScreens.lastEditedBy')}>
              <Text role="label">{lastEditorName}</Text>
            </DetailRow>
          )}
          <DetailRow label={t('shoppingListScreens.addedOn')}>
            <Text role="label">{formatDate(item.createdAt)}</Text>
          </DetailRow>
          {item.updatedAt !== item.createdAt && (
            <DetailRow label={t('shoppingListScreens.lastUpdated')}>
              <Text role="label">{formatDate(item.updatedAt)}</Text>
            </DetailRow>
          )}
          {addedFromKey !== null && (
            <DetailRow label={t('shoppingListScreens.addedFrom')}>
              <Text role="label">{t(addedFromKey)}</Text>
            </DetailRow>
          )}
          {!!item.fromMealPlan && (
            <DetailRow label={t('shoppingListScreens.fromMealPlan')}>
              <Text role="label">{t('labels.yes')}</Text>
            </DetailRow>
          )}
        </DetailSection>
      </CollapsingHeroDetail>
      {itemPhotos.length > 0 && (
        <ItemPhotoViewer
          visible={viewerIndex !== null}
          photos={itemPhotos}
          initialIndex={viewerIndex ?? 0}
          onClose={() => setViewerIndex(null)}
          item={item.item}
        />
      )}
    </>
  );
};

export const ShoppingListItemDetail: typeof ShoppingListItemDetailContent =
  props => {
    const { t } = useTranslation('shoppingList');
    const { goBack } = useAppNavigation();
    return (
      <HeldDataGate
        hero={{
          title: t('shoppingListScreens.itemDetailsTitle'),
          onBack: goBack,
        }}
        testID={shoppingListTestIDs.itemDetail}
      >
        <ShoppingListItemDetailContent {...props} />
      </HeldDataGate>
    );
  };

const styles = StyleSheet.create(theme => ({
  heroFull: {
    width: '100%',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: theme.spacing.xs,
    paddingVertical: theme.spacing.xs,
    paddingHorizontal: theme.spacing.sm,
    backgroundColor: theme.colors.successLight,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
  },
  statusBadgeText: {
    marginLeft: theme.spacing.xs,
  },
  // Overrides on top of InfoRow's defaults (border/structure come from there).
  paidCell: {
    alignItems: 'flex-end',
  },
  detailRow: {
    paddingVertical: theme.spacing.md,
  },
  detailLabel: {
    color: theme.colors.textSecondary,
  },
  storeRow: {
    paddingVertical: theme.spacing.md,
    borderBottomWidth: theme.borderWidth.hairline,
    borderBottomColor: theme.colors.divider,
  },
  notesRow: {
    flexDirection: 'column',
    paddingVertical: theme.spacing.md,
    gap: theme.spacing.xs,
  },
}));
