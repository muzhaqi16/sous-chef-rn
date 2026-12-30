import React, { useState } from 'react';
import {
  SwipeRowList,
  type ListedRow,
} from '#components/organisms/SwipeRowList';
import { View } from 'react-native';
import type { StaticScreenProps } from '@react-navigation/native';
import { alertService } from '#services/alertService';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useTranslation } from '#i18n';
import { ListWithControls } from '#components/templates/ListWithControls';
import { SubScreen } from '#components/templates/SubScreen';
import { useStorageLocationManagement } from '#features/catalog/hooks/useStorageLocationManagement';
import {
  possibleParents,
  type NestedLocation,
} from '#features/catalog/domain/nestedLocations';
import { StorageLocationCard } from '#features/catalog/ui/StorageLocationCard';
import {
  StorageLocationSheet,
  type StorageLocationInitialData,
} from '#features/catalog/ui/StorageLocationSheet/StorageLocationSheet';
import type { StorageLocationFormValues } from '#features/catalog/ui/StorageLocationForm';
import type { StorageLocation } from '#entities/storageLocation/domain/storageLocation';
import { StyleSheet } from 'react-native-unistyles';
import { useScreenTransition } from '#hooks/performance/useScreenTransition';
import { usePullToRefresh } from '#hooks/app/usePullToRefresh';
import { ModeTabs } from '#components/molecules/ModeTabs';
import { destructiveConfirm } from '#services/destructiveConfirm';
import { HeldDataGate } from '#components/templates/HeldDataGate';
import { catalogTestIDs } from '#features/catalog/testIDs';

const VIEW_MODES: ('flat' | 'tree')[] = ['flat', 'tree'];

type RouteParams = {
  homeId: string;
};

const keyOf = ({ location }: NestedLocation) => location.id;

const StorageLocationsScreenContent: React.FC<
  StaticScreenProps<RouteParams>
> = ({ route }) => {
  const { t } = useTranslation('catalog');
  useScreenTransition('StorageLocationsScreen');
  const { homeId } = route.params;
  const [sheetVisible, setSheetVisible] = useState(false);
  const [editingLocation, setEditingLocation] =
    useState<StorageLocationInitialData | null>(null);
  const [viewMode, setViewMode] = useState<'flat' | 'tree'>('flat');

  const {
    locations,
    nested,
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
  const handleOpenEdit = (location: StorageLocation) => {
    setEditingLocation({
      ...location,
      parentLocationId: location.parentLocation?.id ?? null,
    });
    setSheetVisible(true);
  };

  const handleOpenAdd = () => {
    setEditingLocation(null);
    setSheetVisible(true);
  };

  // Close sheet
  const handleCloseSheet = () => {
    setSheetVisible(false);
    setEditingLocation(null);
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

  const handleDelete = (
    location: StorageLocation,
    onRemove: ListedRow['onRemove'],
  ) => {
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
    const { itemCount, runOutCount } = location;

    if (itemCount > 0 || runOutCount > 0 || childCount > 0) {
      const parts: string[] = [];
      if (itemCount > 0) {
        parts.push(
          // `t` picks the plural form from `count`; a ternary over two keys
          // cannot, and is wrong in every locale with more than two forms.
          t('labels.itemCount', { count: itemCount }),
        );
      }
      if (runOutCount > 0) {
        parts.push(t('storageLocations.runOutCount', { count: runOutCount }));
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
        onRemove(() => {
          void deleteLocation(location.id);
        });
      }),
    );
  };

  const { refreshing, onRefresh: handleRefresh } = usePullToRefresh(refetch);

  const renderRow = (
    { location, depth }: NestedLocation,
    { onRemove, onSwipeableWillOpen }: ListedRow,
  ) => (
    <View style={styles.nested(depth)}>
      <StorageLocationCard
        location={location}
        nested={depth > 0}
        onEdit={() => handleOpenEdit(location)}
        onDelete={() => handleDelete(location, onRemove)}
        onSetDefault={() => {
          void setDefaultLocation(location.id);
        }}
        onSwipeableWillOpen={onSwipeableWillOpen}
      />
    </View>
  );

  return (
    <>
      <SubScreen
        title={t('labels.storageLocations')}
        actions={[
          {
            icon: 'add',
            accessibilityLabel: t('labels.addLocation'),
            onPress: handleOpenAdd,
          },
        ]}
        scroll="list"
        gutter="none"
        state={{
          value: locationsState,
          onRetry: handleRefresh,
          empty: {
            icon: 'server-outline',
            title: t('storageLocations.noLocations'),
            description: t('storageLocations.noLocationsDesc'),
            action: { label: t('labels.addLocation'), onPress: handleOpenAdd },
          },
        }}
      >
        <ListWithControls
          controls={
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
          }
        >
          <SwipeRowList
            name="StorageLocations"
            rows={
              viewMode === 'tree'
                ? nested
                : locations.map(location => ({ location, depth: 0 }))
            }
            keyOf={keyOf}
            renderRow={renderRow}
            refreshing={refreshing}
            onRefresh={handleRefresh}
            testID={catalogTestIDs.storageLocationsScroll}
          />
        </ListWithControls>
      </SubScreen>
      <StorageLocationSheet
        visible={sheetVisible}
        onClose={handleCloseSheet}
        onSubmit={handleSubmit}
        initialData={editingLocation}
        availableLocations={
          editingLocation
            ? possibleParents(locations, editingLocation.id)
            : locations
        }
        isSubmitting={creating || updating}
      />
    </>
  );
};

const styles = StyleSheet.create(theme => ({
  nested: (depth: number) => ({
    marginLeft: theme.spacing.md * depth,
  }),
}));

export const StorageLocationsScreen: typeof StorageLocationsScreenContent =
  props => {
    const { t } = useTranslation('catalog');
    const { goBack } = useAppNavigation();
    return (
      <HeldDataGate
        header={{ title: t('labels.storageLocations'), back: goBack }}
      >
        <StorageLocationsScreenContent {...props} />
      </HeldDataGate>
    );
  };
