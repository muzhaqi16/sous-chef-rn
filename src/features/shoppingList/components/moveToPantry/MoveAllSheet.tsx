import React, { useState } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Text } from '#components/atoms/Text';
import { CollapsibleSection } from '#components/molecules/CollapsibleSection';
import { Sheet } from '#components/templates/Sheet';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import type { ListedLine } from '#entities/shoppingList/domain/listLine';
import type { PurchaseStore } from '#entities/shoppingList/domain/purchase';
import { BoughtAtLine } from '#features/shoppingList/components/BoughtAtLine';
import { StorePickLine } from '#features/shoppingList/components/StorePickLine';
import {
  linesByStore,
  showsStore,
  storeCorrections,
  type StoreCorrection,
  type StoreLines,
  type StorePicks,
} from '#features/shoppingList/domain/boughtByStore';
import type { StoreCorrecting } from '#features/shoppingList/hooks/useStoreCorrection';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import { useOpening } from '#hooks/ui/useOpening';
import { useTranslation } from '#i18n';

interface MoveAllSheetProps
  extends Pick<StoreCorrecting, 'homeId' | 'canCorrect'> {
  visible: boolean;
  /** The bought lines the move takes. */
  lines: readonly ListedLine[];
  onClose: () => void;
  /**
   * Saves the stores changed here, then closes the sheet and moves; resolves
   * to the change refused, which leaves it open, else null.
   */
  onConfirm: (
    corrections: readonly StoreCorrection[],
  ) => Promise<StoreCorrection | null>;
}

type MoveAllContentProps = Omit<MoveAllSheetProps, 'visible'>;

interface StoreSectionProps
  extends Pick<MoveAllContentProps, 'homeId' | 'canCorrect'> {
  group: StoreLines<ListedLine>;
  onPick: (lines: readonly ListedLine[], store: PurchaseStore) => void;
}

/** The lines bought at one store, opened to change where they were bought. */
const StoreSection: React.FC<StoreSectionProps> = ({
  group: { store, lines },
  homeId,
  canCorrect,
  onPick,
}) => {
  const { t } = useTranslation('shoppingList');
  const pricesOn = useBudgetAndPricesEnabled();
  const [open, setOpen] = useState(false);
  const items = lines.length;
  const canChange = (line: ListedLine) =>
    canCorrect(line) && showsStore(store, true, pricesOn);
  const key = store?.id ?? 'none';

  return (
    <View>
      <CollapsibleSection
        title={
          store
            ? t('moveToPantry.fromStore', { items, store: store.name })
            : t('moveToPantry.fromNoStore', { items })
        }
        expanded={open}
        onToggle={() => setOpen(shown => !shown)}
      >
        <View style={styles.lines}>
          {items > 1 && lines.every(canChange) ? (
            <StorePickLine
              storeName={store?.name ?? null}
              homeId={homeId}
              onPick={picked => onPick(lines, picked)}
              testID={shoppingListTestIDs.moveAllStore(key)}
              fieldTestID={shoppingListTestIDs.moveAllStoreField(key)}
            >
              {t('moveToPantry.changeStoreOfAll')}
            </StorePickLine>
          ) : null}
          {lines.map(line => (
            <View key={line.id} style={styles.line}>
              <Text role="body">{line.itemName}</Text>
              {canChange(line) ? (
                <BoughtAtLine
                  store={store}
                  homeId={homeId}
                  canChange
                  onPick={picked => onPick([line], picked)}
                  testID={shoppingListTestIDs.moveAllLineStore(line.id)}
                  fieldTestID={shoppingListTestIDs.moveAllLineStoreField(
                    line.id,
                  )}
                />
              ) : null}
            </View>
          ))}
        </View>
      </CollapsibleSection>
    </View>
  );
};

/** One opening: the stores picked are a draft until the move is confirmed. */
const MoveAllContent: React.FC<MoveAllContentProps> = ({
  lines,
  homeId,
  canCorrect,
  onClose,
  onConfirm,
}) => {
  const { t } = useTranslation('shoppingList');
  const pricesOn = useBudgetAndPricesEnabled();
  const [picks, setPicks] = useState<StorePicks>(new Map());
  const [saving, setSaving] = useState(false);
  const corrections = storeCorrections(lines, picks);
  useSheetUnsavedInput(corrections.length > 0);

  const groups = linesByStore(lines, picks);
  const namesStores = pricesOn || groups.some(({ store }) => store !== null);

  const pick = (picked: readonly ListedLine[], store: PurchaseStore) =>
    setPicks(before => {
      const after = new Map(before);
      picked.forEach(({ id }) => after.set(id, store));
      return after;
    });
  const confirm = async () => {
    setSaving(true);
    const refused = await onConfirm(corrections);
    setSaving(false);
    if (!refused) return;
    // Its lines show the store they had, and the next confirm moves them so.
    setPicks(
      before =>
        new Map([...before].filter(([id]) => !refused.lineIds.includes(id))),
    );
  };

  return (
    <>
      <SheetHeaderSlot>
        <SheetHeader
          title={t('shoppingListTabs.moveAllTitle')}
          onClose={onClose}
          confirm={{
            accessibilityLabel: t('shoppingListTabs.moveAll'),
            onPress: () => {
              void confirm();
            },
            loading: saving,
            testID: shoppingListTestIDs.moveAllConfirm,
          }}
        />
      </SheetHeaderSlot>
      <Text role="body">
        {t('shoppingListTabs.moveAllBody', { count: lines.length })}
      </Text>
      {namesStores ? (
        <View>
          {groups.map(group => (
            <StoreSection
              key={group.store?.id ?? 'none'}
              group={group}
              homeId={homeId}
              canCorrect={canCorrect}
              onPick={pick}
            />
          ))}
        </View>
      ) : null}
    </>
  );
};

/**
 * Asks before everything bought goes to the pantry, naming how many items came
 * from each store and letting a wrong one be corrected on the way.
 */
export const MoveAllSheet: React.FC<MoveAllSheetProps> = ({
  visible,
  lines,
  ...content
}) => {
  const opening = useOpening(visible, lines);
  // The move takes its lines off at once: while closing, the sheet keeps
  // showing those it opened on.
  const shown = visible ? lines : opening?.payload ?? lines;

  return (
    <Sheet
      mode="form"
      headerFromContent
      visible={visible}
      onDismiss={content.onClose}
    >
      {opening ? (
        <MoveAllContent key={opening.id} lines={shown} {...content} />
      ) : null}
    </Sheet>
  );
};

const styles = StyleSheet.create(theme => ({
  lines: {
    gap: theme.spacing.md,
    paddingVertical: theme.spacing.md,
  },
  line: {
    gap: theme.spacing.xs,
  },
}));
