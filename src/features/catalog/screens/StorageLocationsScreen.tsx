import React, { useState } from 'react';
import { DataStateView } from '#components/organisms/DataStateView';
import { View } from 'react-native';
import type { StaticScreenProps } from '@react-navigation/native';
import { alertService } from '#services/alertService';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useTranslation } from '#i18n';
import { DetailTemplate } from '#components/templates/DetailTemplate';
import { useStorageLocationManagement } from '#features/catalog/hooks/useStorageLocationManagement';
import { StorageLocationCard } from '#features/catalog/ui/StorageLocationCard';
import {
  StorageLocationSheet,
  type StorageLocationInitialData,
} from '#features/catalog/ui/StorageLocationSheet/StorageLocationSheet';
import type { StorageLocationFormValues } from '#features/catalog/ui/StorageLocationForm';
import type { StorageLocation } from '#entities/storageLocation/domain/storageLocation';
import { StyleSheet } from 'react-native-unistyles';
import { useScreenTransition } from '#hooks/performance/useScreenTransition';
import { executeRefreshWithFinally } from '#utils/finallyHelpers';
import { ModeTabs } from '#components/molecules/ModeTabs';
import { destructiveConfirm } from '#services/destructiveConfirm';
import { HeldDataGate } from '#components/templates/HeldDataGate';
import { catalogTestIDs } from '#features/catalog/testIDs';

const VIEW_MODES: ('flat' | 'tree')[] = ['flat', 'tree'];

type RouteParams = {
  homeId: string;
};

/** Flat storage-location node, as the replica holds it — the richest shape. */
type FlatStorageLocationNode = StorageLocation;

/**
 * What the render/edit/delete handlers take: flat rows and the derived tree
 * share one location shape, so `childLocations` is optional, and
 * inherited field types keep enums intact into `StorageLocationInitialData`.
 */
type StorageNode = Partial<FlatStorageLocationNode> &
  Pick<FlatStorageLocationNode, 'id' | 'name' | 'type'> & {
    childLocations?: StorageNode[] | null;
  };

const StorageLocationsScreenContent: React.FC<
  StaticScreenProps<RouteParams>
> = ({ route }) => {
  const { t } = useTranslation();
  useScreenTransition('StorageLocationsScreen');
  const { homeId } = route.params;
  const { goBack } = useAppNavigation();
  const [sheetVisible, setSheetVisible] = useState(false);
  const [editingLocation, setEditingLocation] =
    useState<StorageLocationInitialData | null>(null);
  const [viewMode, setViewMode] = useState<'flat' | 'tree'>('flat');
  const [refreshing, setRefreshing] = useState(false);

  const {
    locations,
    tree,
    creating,
    updating,
    updateLocation,
    deleteLocation,
    setDefaultLocation,
    createLocation,
    state: locationsState,
    refetch,
  } = useStorageLocationManagement(homeId);

  // Open sheet for editing — map nested parentLocation to flat parentLocationId.
  const handleOpenEdit = (location: StorageNode) => {
    setEditingLocation({
      ...location,
      parentLocationId: location.parentLocation?.id ?? null,
    });
    setSheetVisible(true);
  };

  // Close sheet
  const handleCloseSheet = () => {
    setSheetVisible(false);
    setEditingLocation(null);
  };

  // Recursive component to render tree structure
  const renderTreeNode = (
    node: StorageNode,
    depth: number = 0,
  ): React.ReactElement => {
    return (
      <View key={node.id} style={styles.treeNode(depth)}>
        <StorageLocationCard
          location={node}
          isDefault={node.isDefault ?? false}
          onEdit={() => handleOpenEdit(node)}
          onDelete={() => handleDelete(node)}
          onSetDefault={() => handleSetDefault(node.id)}
        />
        {node.childLocations?.map(child => renderTreeNode(child, depth + 1))}
      </View>
    );
  };

  const handleCreate = async (formData: StorageLocationFormValues) => {
    const result = await createLocation(formData);
    return !!result;
  };

  const handleUpdate = async (
    id: string,
    formData: StorageLocationFormValues,
  ) => {
    const result = await updateLocation(id, formData);
    return !!result;
  };

  const handleSubmit = async (formData: StorageLocationFormValues) => {
    if (editingLocation) {
      return handleUpdate(editingLocation.id, formData);
    }
    return handleCreate(formData);
  };

  const handleDelete = (location: StorageNode) => {
    // Default location cannot be deleted
    if (location.isDefault) {
      alertService.alert(
        t('storageLocations.cantDeleteDefaultTitle'),
        t('storageLocations.cantDeleteDefaultMessage'),
        [{ text: t('labels.ok') }],
      );
      return;
    }

    // Check for items or child locations
    const childCount = locations.filter(
      loc => loc.parentLocation?.id === location.id,
    ).length;
    const itemCount = location.itemCount ?? 0;

    if (itemCount > 0 || childCount > 0) {
      const parts: string[] = [];
      if (itemCount > 0) {
        parts.push(
          // `t` picks the plural form from `count`; a ternary over two keys
          // cannot, and is wrong in every locale with more than two forms.
          t('labels.itemCount', { count: itemCount }),
        );
      }
      if (childCount > 0) {
        parts.push(
          t(
            childCount === 1
              ? 'storageLocations.subLocationSingular'
              : 'storageLocations.subLocationPlural',
            { count: childCount },
          ),
        );
      }
      alertService.alert(
        t('storageLocations.cantDeleteTitle'),
        t('storageLocations.cantDeleteWithItems', {
          name: location.name,
          description: parts.join(' & '),
        }),
        [{ text: t('storageLocations.gotIt') }],
      );
      return;
    }

    // Empty, non-default — normal confirmation
    alertService.alert(
      t('storageLocations.deleteTitle'),
      t('labels.areYouSureYouWantToDeleteThisCannotBeUndone', {
        name: location.name,
      }),
      destructiveConfirm(t('labels.delete'), () => {
        void deleteLocation(location.id);
      }),
    );
  };

  const handleSetDefault = async (id: string) => {
    await setDefaultLocation(id);
  };

  const handleRefresh = () => {
    void executeRefreshWithFinally(() => refetch(), setRefreshing);
  };

  const isEmpty = locationsState !== 'ready';
  const sections = [
    {
      transparent: true,
      fill: isEmpty,
      content: (
        <View style={styles.stack}>
          {/* View Mode Toggle */}
          {locationsState === 'ready' && (
            <ModeTabs
              options={VIEW_MODES}
              value={viewMode}
              onChange={setViewMode}
              formatLabel={v =>
                v === 'flat'
                  ? t('storageLocations.listView')
                  : t('storageLocations.treeView')
              }
            />
          )}

          {locationsState !== 'ready' ? (
            <DataStateView
              state={locationsState}
              onRetry={handleRefresh}
              empty={{
                icon: 'server-outline',
                title: t('storageLocations.noLocations'),
                description: t('storageLocations.noLocationsDesc'),
                action: {
                  label: t('labels.addLocation'),
                  onPress: () => {
                    setEditingLocation(null);
                    setSheetVisible(true);
                  },
                },
              }}
            />
          ) : viewMode === 'tree' ? (
            // Tree view: render hierarchical structure
            tree.map(node => renderTreeNode(node, 0))
          ) : (
            // Flat view: render all locations as flat list
            locations.map(location => (
              <StorageLocationCard
                key={location.id}
                location={location}
                isDefault={location.isDefault}
                onEdit={() => handleOpenEdit(location)}
                onDelete={() => handleDelete(location)}
                onSetDefault={() => handleSetDefault(location.id)}
              />
            ))
          )}
        </View>
      ),
    },
  ];

  return (
    <>
      <DetailTemplate
        title={t('labels.storageLocations')}
        onBack={goBack}
        headerActions={[
          {
            icon: 'add',
            accessibilityLabel: t('labels.addLocation'),
            onPress: () => {
              setEditingLocation(null);
              setSheetVisible(true);
            },
          },
        ]}
        sections={sections}
        refreshing={refreshing}
        onRefresh={handleRefresh}
        scrollTestID={catalogTestIDs.storageLocationsScroll}
      />
      <StorageLocationSheet
        visible={sheetVisible}
        onClose={handleCloseSheet}
        onSubmit={handleSubmit}
        initialData={editingLocation}
        availableLocations={locations}
        isSubmitting={creating || updating}
      />
    </>
  );
};

// A dynamic style so the nesting indent tracks the density setting; a raw 16 at
// the call site would not.
const styles = StyleSheet.create(theme => ({
  // Grows so the empty state still fills the section.
  stack: {
    flexGrow: 1,
    gap: theme.layout.stackGap,
  },
  treeNode: (depth: number) => ({
    marginLeft: theme.spacing.md * depth,
    gap: theme.layout.stackGap,
  }),
}));

export const StorageLocationsScreen: typeof StorageLocationsScreenContent =
  props => {
    const { t } = useTranslation();
    const { goBack } = useAppNavigation();
    return (
      <HeldDataGate
        header={{ title: t('labels.storageLocations'), back: goBack }}
      >
        <StorageLocationsScreenContent {...props} />
      </HeldDataGate>
    );
  };
