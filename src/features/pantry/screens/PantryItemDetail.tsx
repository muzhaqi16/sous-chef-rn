import { pantryTestIDs } from '#features/pantry/testIDs';
import React, { useEffect, useState } from 'react';
import { alertService } from '#services/alertService';
import { useDataState } from '#hooks/app/useDataState';
import { useTranslation } from '#i18n';
import {
  usePantryItemDetailData,
  type PantryItemDetailData,
} from '#features/pantry/hooks/usePantryItemDetailData';
import { pantryItemHeaderActions } from './pantryItemHeaderActions';
import {
  useSelectedShoppingListId,
  useSelectedPantryId,
  useUsesWithoutAccount,
} from '#store/useAppStore';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import type { StaticScreenProps } from '@react-navigation/native';
import { imageUrl as imageUrlOf } from '#domain/image';
import { formatAmountLeft } from '#features/pantry/hooks/usePantryItemTransformation';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import { GalleryHero } from '#features/catalog/ui/GalleryHero';
import { CollapsingHeroDetail } from '#components/templates/CollapsingHeroDetail';
import { useReportPhotoHeaderAction } from '#features/catalog/ui/useReportPhotoHeaderAction';
import { entryGallery } from '#features/catalog/domain/entryGallery';
import { useScreenTransition } from '#hooks/performance/useScreenTransition';
import { usePullToRefresh } from '#hooks/app/usePullToRefresh';
import { usePantryPermissions } from '#features/pantry/hooks/usePantryPermissions';
import { usePantryItemDetailActions } from '#features/pantry/hooks/usePantryItemDetailActions';
import { useFreezeStack } from '#features/pantry/hooks/useFreezeStack';
import { useStillGood } from '#features/pantry/hooks/useStillGood';
import { useToday } from '#hooks/app/useToday';
import { useActiveSheet } from '#hooks/ui/useActiveSheet';
import { PantryItemQuantitySection } from '#features/pantry/components/PantryItemQuantitySection';
import { PantryItemInfoSections } from '#features/pantry/components/PantryItemInfoSections';
import {
  PantryItemDetailSheets,
  type PantryItemSheet,
} from '#features/pantry/components/PantryItemDetailSheets';
import { HeldDataGate } from '#components/templates/HeldDataGate';
import { solePackage } from '#entities/pantryItem/domain/packages';
import { PantryItemJobs } from '#features/pantry/components/PantryItemJobs';
import { PantryJobSheets } from '#features/pantry/components/modals/PantryJobSheets';
import { openedLabel } from '#features/pantry/utils/openedLabel';
import { usePantryJobs } from '#features/pantry/hooks/usePantryJobs';

type PantryItemDetailProps = StaticScreenProps<{ itemId: string }> & {
  /** Recipes that use the item: a later feature's, filled in by navigation. */
  RecipesSection: React.ComponentType<{ itemName: string }>;
};

const PantryItemDetailContent: React.FC<PantryItemDetailProps> = ({
  route,
  RecipesSection,
}) => {
  const { t } = useTranslation('pantry');
  useScreenTransition('PantryItemDetail');
  const itemId = route.params.itemId;
  const {
    goBack,
    toShoppingListMain,
    toPantryItem,
    replaceWithPantryItemDetail,
  } = useAppNavigation();
  const selectedShoppingListId = useSelectedShoppingListId();
  const selectedPantryId = useSelectedPantryId();
  const today = useToday();
  const readingSystem = useReadingSystem();
  const sheets = useActiveSheet<PantryItemSheet>();

  const data = usePantryItemDetailData(itemId);
  // A deleted stack stays on screen while the screen leaves: its removal lands
  // on the device first, and an absent row would read as a failed load.
  const [deleting, setDeleting] = useState<Pick<
    PantryItemDetailData,
    'item' | 'stockedAt'
  > | null>(null);
  const {
    item: liveItem,
    deletedOnServer,
    hiddenFromViewer,
    mergedIntoId,
    itemLoading,
    loadFailed,
    isUnconfirmed,
    refreshAll,
  } = data;
  const { item, stockedAt } = liveItem ? data : deleting ?? data;

  // Merged away: the survivor takes this screen's place, so Back still leads
  // where it did.
  useEffect(() => {
    if (mergedIntoId) replaceWithPantryItemDetail({ itemId: mergedIntoId });
  }, [mergedIntoId, replaceWithPantryItemDetail]);

  const { refreshing, onRefresh: handleRefresh } = usePullToRefresh(refreshAll);

  const permissions = usePantryPermissions(item?.pantryId);
  const withoutAccount = useUsesWithoutAccount();

  const actions = usePantryItemDetailActions({
    itemId,
    item,
    selectedPantryId,
    selectedShoppingListId,
    // Only a delete leaves from here.
    goBack: () => {
      setDeleting(data);
      goBack();
    },
    onAddToShoppingListNeedsList: () =>
      alertService.alert(
        t('pantryItemDetail.noShoppingListSelectedTitle'),
        t('pantryItemDetail.noShoppingListSelectedMessage'),
        [
          { text: t('labels.cancel'), style: 'cancel' },
          {
            text: t('pantryItemDetail.goToShoppingLists'),
            onPress: toShoppingListMain,
          },
        ],
      ),
  });

  const jobs = usePantryJobs(item?.pantryId ?? selectedPantryId ?? undefined);
  const askStillGood = useStillGood();
  const freezeStack = useFreezeStack();
  const handleFreeze = () => {
    void freezeStack(itemId);
  };
  const handleEdit = () => {
    toPantryItem({ itemId });
  };

  const imageUrl = item ? imageUrlOf(item.image, 'large') : null;
  const gallery = entryGallery(item?.entryImage, item?.catalogItem.photos);
  const reportPhoto = useReportPhotoHeaderAction(
    item?.catalogItem,
    item?.entryImage,
    gallery,
    pantryTestIDs.itemReportPhotoButton,
  );
  const itemPhotos = gallery.photos;
  const showImages =
    itemPhotos.length > 0 || !!imageUrl || !!gallery.leadImageUrl;

  // Classified so an offline cache miss reports itself instead of spinning
  // forever on a bare loader.
  const itemState = useDataState({
    // An unconfirmed create IS a load in progress: the query is skipped and
    // fires the moment the create lands, so the skip must not read as empty.
    loading: itemLoading || isUnconfirmed,
    error: loadFailed,
    // "Something to show" is the cache entity, not `data`.
    hasResult: !!item,
    isEmpty: !item,
  });

  // The server answered that the stack is gone. That is an answer, not a
  // failed load: it gets its own words and a way back, never "try again".
  if (deletedOnServer && !deleting) {
    return (
      <CollapsingHeroDetail
        onBack={goBack}
        testID={pantryTestIDs.itemDetail}
        state={{
          value: 'empty',
          onRetry: handleRefresh,
          empty: {
            icon: 'trash-outline',
            title: t('pantryItemDetail.removedTitle'),
            description: t('pantryItemDetail.removedBody'),
            action: { label: t('labels.goBack'), onPress: goBack },
            testID: pantryTestIDs.itemRemoved,
          },
        }}
      >
        {null}
      </CollapsingHeroDetail>
    );
  }

  // A refusal, not a failed load: retrying cannot show it.
  if (hiddenFromViewer && !deleting) {
    return (
      <CollapsingHeroDetail
        onBack={goBack}
        testID={pantryTestIDs.itemDetail}
        state={{
          value: 'empty',
          onRetry: handleRefresh,
          empty: {
            icon: 'eye-off-outline',
            title: t('pantryItemDetail.hiddenTitle'),
            description: t('pantryItemDetail.hiddenBody'),
            action: { label: t('labels.goBack'), onPress: goBack },
            testID: pantryTestIDs.itemHidden,
          },
        }}
      >
        {null}
      </CollapsingHeroDetail>
    );
  }

  if (!item) {
    return (
      <CollapsingHeroDetail
        onBack={goBack}
        testID={pantryTestIDs.itemDetail}
        state={{ value: itemState, onRetry: handleRefresh }}
      >
        {null}
      </CollapsingHeroDetail>
    );
  }

  const quantityText = formatAmountLeft(item, readingSystem);
  const sole = solePackage(data.batches);

  return (
    <>
      <CollapsingHeroDetail
        testID={pantryTestIDs.itemDetail}
        onBack={goBack}
        actions={[
          ...pantryItemHeaderActions({
            item,
            batches: data.batches,
            today,
            permissions,
            withoutAccount,
            actions,
            onEdit: handleEdit,
            openSheet: sheets.open,
            t,
          }),
          ...reportPhoto.actions,
        ]}
        title={item.name}
        refreshing={refreshing}
        onRefresh={handleRefresh}
        parallax
        renderHero={
          showImages
            ? heroHeight => (
                <GalleryHero
                  photos={itemPhotos}
                  fallbackImageUrl={imageUrl}
                  leadImageUrl={gallery.leadImageUrl}
                  height={heroHeight}
                  onPhotoPress={index => sheets.open({ type: 'viewer', index })}
                  onPageChange={reportPhoto.onPageChange}
                />
              )
            : undefined
        }
      >
        <PantryItemQuantitySection
          item={item}
          stockedAt={stockedAt}
          quantityText={quantityText}
          opened={sole ? openedLabel(sole, t) : null}
          jobs={
            <PantryItemJobs
              item={item}
              canEdit={permissions.canEditItems}
              jobs={jobs}
            />
          }
          onFreeze={permissions.canEditItems ? handleFreeze : undefined}
          onStillGood={
            permissions.canEditItems && askStillGood
              ? () => askStillGood(itemId)
              : undefined
          }
        />
        <PantryItemInfoSections
          itemId={itemId}
          item={item}
          stockedAt={stockedAt}
          data={data}
          actions={actions}
          canEdit={permissions.canEditItems}
        />
        {withoutAccount ? null : <RecipesSection itemName={item.name} />}
      </CollapsingHeroDetail>

      <PantryItemDetailSheets
        itemId={itemId}
        item={item}
        photos={itemPhotos}
        actions={actions}
        batches={data.batches}
        sheets={sheets}
        canEdit={permissions.canEditItems}
        onConflictRefresh={handleRefresh}
      />
      <PantryJobSheets jobs={jobs} />
    </>
  );
};

export const PantryItemDetail: React.FC<PantryItemDetailProps> = props => {
  const { t } = useTranslation('pantry');
  const { goBack } = useAppNavigation();
  return (
    <HeldDataGate
      hero={{ title: t('labels.details'), onBack: goBack }}
      testID={pantryTestIDs.itemDetail}
    >
      <PantryItemDetailContent {...props} />
    </HeldDataGate>
  );
};
