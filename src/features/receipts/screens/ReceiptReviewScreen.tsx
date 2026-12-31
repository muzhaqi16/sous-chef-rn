import React, { useState } from 'react';
import { useTranslation } from '#i18n';
import { SubScreen } from '#components/templates/SubScreen';
import { ItemList } from '#components/organisms/ItemList';
import { Button } from '#components/molecules/Button';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useReceiptFlowExits } from './ReceiptFlowExitsContext';
import { ReceiptLineSheet } from '../components/ReceiptLineSheet';
import { ReceiptOldFood } from '../components/ReceiptOldFood';
import { ReceiptReviewHeader } from '../components/ReceiptReviewHeader';
import { useReceiptReviewItems } from '../components/useReceiptReviewItems';
import { useReceiptReview } from '../hooks/useReceiptReview';
import { useReceiptReviewSteps } from '../hooks/useReceiptReviewSteps';
import { isLineIn } from '../utils/reviewSteps';
import { receiptsTestIDs } from '../testIDs';

export const ReceiptReviewScreen: React.FC = () => {
  const { t } = useTranslation('receipts');
  const { toPantryMain } = useAppNavigation();
  const exits = useReceiptFlowExits();
  const review = useReceiptReview();
  const {
    rows,
    merchant,
    store,
    proposedStoreName,
    storeUnrecognized,
    matchState,
    pendingCount,
    applying,
    listLoading,
    chooseLine,
    listItemNameFor,
    pickItem,
  } = review;
  const { add, addLabel, leave, finishLabel } = useReceiptReviewSteps(review, {
    onAdded: exits?.added,
    onLeave: () => (exits ? exits.finished() : toPantryMain()),
  });

  // What was read shows as text that opens its field; what wasn't is a field.
  const [changingStore, setChangingStore] = useState(false);
  // What the user types to search; a store is only what they pick.
  const [storeText, setStoreText] = useState<string | null>(null);
  const storeTitle = store?.name ?? proposedStoreName ?? merchant;
  const showStore = storeUnrecognized || changingStore;
  const toggleStore = () => setChangingStore(open => !open);

  // Kept after closing, so the sheet animates out full.
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [sheetVisible, setSheetVisible] = useState(false);
  const [opening, setOpening] = useState(0);
  const editing = rows.find(row => row.index === editingIndex);
  const openLine = (id: string) => {
    const row = rows.find(candidate => String(candidate.index) === id);
    if (!row || isLineIn(row)) return;
    setEditingIndex(row.index);
    setOpening(count => count + 1);
    setSheetVisible(true);
  };
  const closeSheet = () => {
    setSheetVisible(false);
    pickItem(null);
  };

  const items = useReceiptReviewItems(rows, matchState === 'failed');

  const footer =
    rows.length === 0 ? undefined : finishLabel ? (
      <Button
        onPress={leave}
        icon="checkmark-circle-outline"
        testID={receiptsTestIDs.reviewFinish}
      >
        {finishLabel}
      </Button>
    ) : (
      <Button
        onPress={() => {
          void add();
        }}
        disabled={pendingCount === 0}
        loading={applying || listLoading}
        icon="add-circle-outline"
        testID={receiptsTestIDs.reviewAdd}
      >
        {addLabel}
      </Button>
    );

  return (
    <SubScreen
      title={storeTitle ?? t('receipts.review.title')}
      {...(storeTitle && !storeUnrecognized
        ? { switchable: { onPress: toggleStore, open: changingStore } }
        : {})}
      scroll="list"
      // The list starts the page; its header takes the lead-in.
      leadIn={false}
      footer={footer}
      testID={receiptsTestIDs.reviewScreen}
    >
      <ReceiptOldFood review={review}>
        {oldFood => (
          <ItemList
            items={items}
            onItemPress={openLine}
            testIDPrefix={receiptsTestIDs.reviewLine}
            ListHeaderComponent={
              rows.length > 0 ? (
                <ReceiptReviewHeader
                  review={review}
                  storeOpen={showStore}
                  onToggleStore={toggleStore}
                  storeText={storeText}
                  onStoreTextChange={setStoreText}
                  oldFood={oldFood}
                />
              ) : null
            }
            emptyState={{
              icon: 'receipt-outline',
              title: t('receipts.review.emptyTitle'),
              description: t('receipts.review.emptyBody'),
            }}
          />
        )}
      </ReceiptOldFood>
      <ReceiptLineSheet
        visible={sheetVisible}
        line={editing ?? null}
        choice={editing?.choice}
        asked={editing?.asked}
        canLeaveOut={editing?.status !== 'skipped'}
        candidates={editing?.candidates ?? []}
        refusal={
          editing?.status === 'failed' && editing.failure
            ? { message: editing.failure, on: editing.failedOn }
            : undefined
        }
        listItemNameFor={key =>
          editing ? listItemNameFor(editing.index, key) : undefined
        }
        onPickItem={pickItem}
        opening={opening}
        onClose={closeSheet}
        onSave={choice => {
          if (editing) chooseLine(editing.index, choice);
        }}
        onRemove={() => {
          if (editing) chooseLine(editing.index, null);
          closeSheet();
        }}
      />
    </SubScreen>
  );
};
