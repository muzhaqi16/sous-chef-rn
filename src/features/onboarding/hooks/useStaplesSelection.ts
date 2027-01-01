import { useState } from 'react';
import { useTranslation, type TranslationKey } from '#i18n';
import type { StorageState } from '#entities/pantryItem/domain/pantryItem';
import { stockAmountOf } from '#domain/stockAmount';
import { alertService } from '#services/alertService';
import { errorService } from '#services/errorService';
import { refusedNames } from '#utils/errors/refusedNames';
import { executeWriteWithFinally } from '#utils/finallyHelpers';
import { useSelectedPantryId } from '#store/useAppStore';
import { usePantryItemSelection } from '#features/pantry/hooks/usePantryItemSelection';
import { useRecordOnboardingProgress } from '#features/onboarding/store/onboardingProgressStore';
import { useOnboardingItems } from './useOnboardingItems';
import { useSelectableItems } from './useSelectableItems';

/** Where a staple is kept, each a group of its own; the rest is the pantry. */
const STAPLE_GROUPS: readonly {
  state: StorageState;
  labelKey: TranslationKey<'onboarding'>;
}[] = [
  { state: 'REFRIGERATED', labelKey: 'storageState.REFRIGERATED' },
  { state: 'FROZEN', labelKey: 'storageState.FROZEN' },
  { state: 'AMBIENT', labelKey: 'storageState.AMBIENT' },
];

const groupOf = (state: StorageState): StorageState =>
  state === 'REFRIGERATED' || state === 'FROZEN' ? state : 'AMBIENT';

/** What the staples can show: their list, or why it is not there yet. */
export type StaplesState = 'loading' | 'failed' | 'unread' | 'ready';

/**
 * The staples the kitchen step offers and the pantry's picks among them. A
 * food the pantry already holds starts picked; `save` adds the new picks,
 * takes out the ones unpicked, and counts what landed for the summary.
 */
export function useStaplesSelection() {
  const { t } = useTranslation();
  const pantryId = useSelectedPantryId();
  const { recordStapleItems } = useRecordOnboardingProgress();
  const staples = useOnboardingItems();
  const pantry = usePantryItemSelection(pantryId);
  const [saving, setSaving] = useState(false);

  const { items, selectedItems, toggleItem, isMaxReached } = useSelectableItems(
    {
      initialItems: staples.items.map(item => ({
        ...item,
        selected: pantry.existingCatalogIds.has(item.id),
      })),
      maxSelection: 100,
    },
  );

  // Gate on the absence of data, never `loading`, which is true on every
  // mount. Unread, a held food would show unpicked and be added twice.
  const state: StaplesState =
    (staples.loading && !staples.hasLoaded) ||
    (pantry.loading && !pantry.hasLoaded)
      ? 'loading'
      : staples.failed
      ? 'failed'
      : pantry.state === 'error' || pantry.state === 'offline'
      ? 'unread'
      : 'ready';

  // Only a staple shown here may be taken out: the pantry also holds a
  // receipt's items and foods the list leaves out. Until both reads answer,
  // nothing is a change.
  const ready = state === 'ready';
  const selectedIds = new Set(selectedItems.map(item => item.id));
  const heldStaples = items.flatMap(item =>
    pantry.existingCatalogIds.has(item.id) ? [item.id] : [],
  );
  const toAdd = ready
    ? selectedItems.filter(item => !pantry.existingCatalogIds.has(item.id))
    : [];
  const toRemove = ready ? heldStaples.filter(id => !selectedIds.has(id)) : [];

  const save = (): Promise<void> =>
    executeWriteWithFinally(
      async () => {
        const [added, removed] = await Promise.all([
          pantry.addItems(
            toAdd.map(item => ({
              name: item.name,
              // One package, as the server read a staple naming no unit: eggs
              // land as 1 piece, milk as its recorded pack, else as one counted.
              stack: {
                item: { id: item.id },
                amount: stockAmountOf(1, { asPackages: true }),
                storage: {
                  storageState: groupOf(item.storageState),
                  condition: 'GOOD',
                },
                purchase: { acquisitionMethod: 'PURCHASED' },
              },
            })),
          ),
          pantry.removeItems(
            toRemove.flatMap(id => pantry.existingItemMap.get(id) ?? []),
          ),
        ]);
        // A refused staple never joins the summary's count; one taken out
        // leaves it.
        recordStapleItems(
          added.filter(({ status }) => status === 'added').length - removed,
        );
        const refused = new Map<number, { body: string }>();
        added.forEach((outcome, at) => {
          if (outcome.status === 'rejected') {
            refused.set(at, { body: outcome.reason });
          }
        });
        const why = refusedNames(refused, at => toAdd[at]?.name);
        if (why) alertService.alert(t('labels.error'), why);
      },
      setSaving,
      error => {
        errorService.reportError(error, {
          operation: 'useStaplesSelection.save',
        });
      },
    );

  return {
    state,
    groups: STAPLE_GROUPS.map(group => ({
      ...group,
      items: items.filter(item => groupOf(item.storageState) === group.state),
    })),
    selectedCount: selectedItems.length,
    toggle: toggleItem,
    isMaxReached,
    /** New picks to add, or held ones to take out. */
    hasChanges: toAdd.length > 0 || toRemove.length > 0,
    /** Nothing from the staples is in the pantry yet. */
    isFirstVisit: heldStaples.length === 0,
    saving,
    save,
    retry: () => {
      if (staples.failed) staples.refetch();
      else void pantry.refetch();
    },
  };
}
