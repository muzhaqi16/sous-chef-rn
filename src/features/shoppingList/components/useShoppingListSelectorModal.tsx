import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import { StyleSheet } from 'react-native-unistyles';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useTabBarSetters } from '#context/TabBarActionsContext';
import { Icon } from '#components/atoms/Icon';
import { ShoppingListAvatar } from '#features/shoppingList/components/ShoppingListAvatar';
import { PendingListInvites } from '#features/shoppingList/components/PendingListInvites';
import { SelectorSectionHeader } from '#features/shoppingList/components/SelectorSectionHeader';
import { useSelectorManagement } from '#hooks/ui/useSelectorManagement';
import { useVerifiedEmailGate } from '#hooks/auth/useEmailVerification';
import { toastService } from '#services/toastService';
import { useDeleteShoppingList } from '#features/shoppingList/hooks/mutations/useDeleteShoppingList';
import type { SelectorConfig } from '#components/organisms/AnimatedItemSelector/types';
import { SelectorItemContainer } from '#components/organisms/AnimatedItemSelector/SelectorItemContainer';
import {
  isInArchive,
  type ListSummary,
} from '#entities/shoppingList/domain/shoppingList';
import { Text } from '#components/atoms/Text';
import type { BarAction } from '#components/molecules/BarActions';
import { personName } from '#utils/formatters/memberFormatters';
import { formatMonthDayYear } from '#utils/formatters/date';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { destructiveConfirm } from '#services/destructiveConfirm';

export type ShoppingListSelectorItem = ListSummary & {
  _isOwner: boolean;
  /** The API lets the viewer delete it: its owner, or the home's OWNER/ADMIN. */
  _canDelete: boolean;
};

interface UseShoppingListSelectorOptions {
  listDataWithOwnership: ShoppingListSelectorItem[];
  /** Completed and archived, in a group of their own below the rest. */
  archivedLists: ShoppingListSelectorItem[];
  currentListId: string | undefined;
  setSelectedShoppingListId: (id: string) => void;
}

interface SectionHeader {
  _isHeader: true;
  id: string;
  title: string;
}

const ARCHIVE_HEADER = 'header-archived';

type ListItemOrHeader = ShoppingListSelectorItem | SectionHeader;

export function useShoppingListSelectorModal({
  listDataWithOwnership,
  archivedLists,
  currentListId,
  setSelectedShoppingListId,
}: UseShoppingListSelectorOptions) {
  const { t } = useTranslation('shoppingList');
  const { toListSettings, toShareList } = useAppNavigation();
  const { requireVerifiedEmail } = useVerifiedEmailGate();
  const { setOverlayOpen } = useTabBarSetters();

  const {
    selectorVisible,
    handleOpenSelector: baseOpenSelector,
    closeSelector,
    handleOverlayOpen,
    handleOverlayClose: baseOverlayClose,
  } = useSelectorManagement({ setOverlayOpen });

  const [isDeleteMode, setIsDeleteMode] = useState(false);
  const [selectedForDeletion, setSelectedForDeletion] = useState<Set<string>>(
    () => new Set(),
  );

  // As the person left it while the selector is open; until they press it, the
  // archived lists show when one is on screen or there is nothing else to show.
  const [archiveToggled, setArchiveToggled] = useState<boolean | null>(null);
  const archiveOpen =
    archiveToggled ??
    (listDataWithOwnership.length === 0 ||
      archivedLists.some(list => list.id === currentListId));

  const everyList = [...listDataWithOwnership, ...archivedLists];

  const longPressItemRef = useRef<string | null>(null);
  const { deleteShoppingList } = useDeleteShoppingList();

  const exitDeleteMode = () => {
    setIsDeleteMode(false);
    setSelectedForDeletion(new Set());
  };

  const handleLongPress = (item: ShoppingListSelectorItem) => {
    if (!item._canDelete) return;
    longPressItemRef.current = item.id;
    setIsDeleteMode(true);
    setSelectedForDeletion(new Set([item.id]));
  };

  // A list nobody may delete has its row disabled, so it never reaches here.
  const toggleDeleteSelection = (item: ShoppingListSelectorItem) => {
    if (longPressItemRef.current === item.id) {
      longPressItemRef.current = null;
      return;
    }
    setSelectedForDeletion(prev => {
      const next = new Set(prev);
      if (next.has(item.id)) {
        next.delete(item.id);
      } else {
        next.add(item.id);
      }
      return next;
    });
  };

  const deleteSelected = async () => {
    const idsToDelete = Array.from(selectedForDeletion);

    let outcomes: boolean[] = [];
    try {
      outcomes = await Promise.all(
        idsToDelete.map(id => deleteShoppingList(id)),
      );
    } catch {
      toastService.error(t('shoppingListSelector.deleteFailed'));
      return;
    }

    const deletedIds = idsToDelete.filter((_, index) => outcomes[index]);

    if (deletedIds.length === 0) {
      exitDeleteMode();
      return;
    }

    // The removal has already moved the List off a deleted current list.
    // The hook already toasted each refusal, so this counts what actually went.
    toastService.success(
      t('shoppingListSelector.deletedToast', { count: deletedIds.length }),
    );
    exitDeleteMode();
  };

  const handleDeleteSelected = () => {
    const count = selectedForDeletion.size;
    if (count === 0) return;
    const [onlyId] = selectedForDeletion;
    const only =
      count === 1 ? everyList.find(list => list.id === onlyId) : undefined;

    alertService.alert(
      only
        ? t('labels.deleteNamed', { name: only.name })
        : t('shoppingListSelector.deleteAlertTitle', { count }),
      t('shoppingListSelector.deleteAlertMessage', { count }),
      destructiveConfirm(t('labels.delete'), () => {
        void deleteSelected();
      }),
    );
  };

  const handleOverlayClose = () => {
    baseOverlayClose();
    exitDeleteMode();
    setArchiveToggled(null);
  };

  // Picking starts from the bin, or from a long-press with that list picked.
  const headerActions: BarAction[] | undefined = isDeleteMode
    ? [
        {
          icon: 'trash-outline',
          variant: 'error',
          disabled: selectedForDeletion.size === 0,
          onPress: handleDeleteSelected,
          accessibilityLabel: t('labels.delete'),
        },
        {
          label: t('labels.cancel'),
          variant: 'primary',
          onPress: exitDeleteMode,
        },
      ]
    : everyList.length > 0
    ? [
        {
          icon: 'trash-outline',
          onPress: () => setIsDeleteMode(true),
          disabledReason: everyList.some(list => list._canDelete)
            ? undefined
            : t('shoppingListSelector.noneDeletable'),
          accessibilityLabel: t('shoppingListSelector.deleteLists'),
          testID: shoppingListTestIDs.deleteListsButton,
        },
      ]
    : undefined;

  // Group lists by home with section headers
  const groupedData = (() => {
    const result: ListItemOrHeader[] = [];

    // Personal lists (no home)
    const personalLists = listDataWithOwnership.filter(l => !l.homeId);
    if (personalLists.length > 0) {
      result.push({
        _isHeader: true,
        id: 'header-personal',
        title: t('shoppingListSelector.personalLists'),
      });
      result.push(...personalLists);
    }

    // Group by home
    const homeGroups = new Map<string, ShoppingListSelectorItem[]>();
    listDataWithOwnership.forEach(list => {
      const { homeId } = list;
      if (!homeId) return;
      const group = homeGroups.get(homeId);
      if (group) {
        group.push(list);
      } else {
        homeGroups.set(homeId, [list]);
      }
    });

    homeGroups.forEach((lists, homeId) => {
      const homeName = lists[0]?.home?.name ?? t('labels.unknownHome');
      result.push({
        _isHeader: true,
        id: `header-${homeId}`,
        title: homeName,
      });
      result.push(...lists);
    });

    if (archivedLists.length > 0) {
      result.push({
        _isHeader: true,
        id: ARCHIVE_HEADER,
        title: t('shoppingListSelector.archivedLists', {
          count: archivedLists.length,
        }),
      });
      if (archiveOpen) result.push(...archivedLists);
    }

    return result;
  })();

  // Render function depends on isDeleteMode/selectedForDeletion so its identity
  // changes when delete state toggles, forcing SelectorItem to re-render.
  const renderListItem = (
    item: ListItemOrHeader,
    isSelected: boolean,
    onPress: () => void,
  ) => {
    if ('_isHeader' in item) {
      if (item.id === ARCHIVE_HEADER) {
        return (
          <SelectorSectionHeader
            icon="archive-outline"
            title={item.title}
            toggle={{
              expanded: archiveOpen,
              onPress: () => setArchiveToggled(!archiveOpen),
              testID: shoppingListTestIDs.archivedListsToggle,
            }}
          />
        );
      }
      return (
        <SelectorSectionHeader
          icon={item.id === 'header-personal' ? 'person' : 'home'}
          title={item.title}
        />
      );
    }

    const list = item;
    const [ownership] = list.ownerships;
    const ownerName = personName(ownership?.user);
    const inArchive = isInArchive(list);
    const caption = inArchive
      ? list.completedAt && list.status === 'COMPLETED'
        ? t('shoppingListSelector.completedOn', {
            date: formatMonthDayYear(new Date(list.completedAt)),
          })
        : t(
            list.status === 'COMPLETED'
              ? 'shoppingListScreens.listStatusCompleted'
              : 'shoppingListScreens.listStatusArchived',
          )
      : list._isOwner
      ? null
      : t('shoppingListSelector.sharedBy', {
          name: ownerName ?? t('shoppingListSelector.sharedBySomeone'),
        });

    if (isDeleteMode) {
      const isSelectedForDelete = selectedForDeletion.has(list.id);
      const canDelete = list._canDelete;

      return (
        <SelectorItemContainer
          state={
            isSelectedForDelete
              ? 'delete-selected'
              : !canDelete
              ? 'disabled'
              : 'default'
          }
          compact
          onPress={() => toggleDeleteSelection(list)}
          disabled={!canDelete}
        >
          <Icon
            name={isSelectedForDelete ? 'checkbox' : 'square-outline'}
            size="sm"
            tone={isSelectedForDelete ? 'error' : 'textSecondary'}
          />
          <ShoppingListAvatar list={list} size={32} />
          <View style={styles.selectorItemInfo}>
            <Text role="bodyStrong" numberOfLines={1}>
              {list.name}
            </Text>
            {!canDelete && (
              <Text role="caption" tone="secondary" numberOfLines={1}>
                {t('shoppingListSelector.cannotDeleteShared')}
              </Text>
            )}
          </View>
        </SelectorItemContainer>
      );
    }

    return (
      <SelectorItemContainer
        state={isSelected ? 'selected' : 'default'}
        compact
        onPress={onPress}
        onLongPress={() => handleLongPress(list)}
      >
        <ShoppingListAvatar list={list} size={32} />
        <View style={styles.selectorItemInfo}>
          <Text role="bodyStrong" numberOfLines={1}>
            {list.name}
          </Text>
          {!!caption && (
            <Text role="caption" tone="secondary" numberOfLines={1}>
              {caption}
            </Text>
          )}
        </View>
        {!inArchive && list.totalItems > 0 && (
          <Text role="caption" tone="secondary">
            {t('shoppingListSelector.itemsRemaining', {
              remaining: list.totalItems - list.completedItems,
              total: list.totalItems,
            })}
          </Text>
        )}
        {!!isSelected && <Icon name="checkmark" size="sm" tone="primary" />}
      </SelectorItemContainer>
    );
  };

  // `setOverlayOpen(false)` runs before navigating, so the overlay closes at once.
  const listActions = [
    {
      icon: 'add',
      label: t('labels.create'),
      onPress: () => {
        setOverlayOpen(false);
        closeSelector();
        toListSettings();
      },
    },
    ...(currentListId
      ? [
          {
            icon: 'share-outline',
            label: t('shoppingListSelector.shareCurrentList'),
            onPress: () => {
              setOverlayOpen(false);
              closeSelector();
              toShareList({ listId: currentListId });
            },
          },
          {
            icon: 'settings-outline',
            label: t('shoppingListSelector.listSettings'),
            onPress: () => {
              setOverlayOpen(false);
              closeSelector();
              toListSettings({ listId: currentListId });
            },
          },
        ]
      : []),
  ];

  // extraData signals FlashList to re-render items when delete state changes
  const selectorExtraData = { isDeleteMode, selectedForDeletion };

  // Reached only from a list's own row: a header takes no press, and in delete
  // mode a row toggles its pick instead.
  const onSelect = (id: string) => {
    setSelectedShoppingListId(id);
    closeSelector();
  };

  const listConfig: SelectorConfig<ListItemOrHeader> = {
    title: !isDeleteMode
      ? t('shoppingListSelector.title')
      : selectedForDeletion.size > 0
      ? t('shoppingListSelector.deleteModeTitle', {
          count: selectedForDeletion.size,
        })
      : t('shoppingListSelector.chooseLists'),
    data: groupedData,
    selectedId: currentListId,
    onSelect,
    displayProperty: 'id', // unused — renderCustomItem handles all rendering
    loading: false,
    emptyMessage: t('shoppingListSelector.emptyMessage'),
    // Above Personal Lists; an accepted list lands among them, selected.
    listHeader: isDeleteMode ? undefined : (
      <PendingListInvites
        onAccepted={setSelectedShoppingListId}
        requireVerifiedEmail={requireVerifiedEmail}
      />
    ),
    // Invites show first; an invitee with invite notifications off has no
    // other way to them.
    listHeaderLeads: true,
    renderCustomItem: renderListItem,
    actions: listActions,
    headerActions,
    extraData: selectorExtraData,
  };

  return {
    selectorVisible,
    listConfig,
    handleOpenSelector: baseOpenSelector,
    handleOverlayOpen,
    handleOverlayClose,
  };
}

const styles = StyleSheet.create({
  selectorItemInfo: {
    flex: 1,
  },
});
