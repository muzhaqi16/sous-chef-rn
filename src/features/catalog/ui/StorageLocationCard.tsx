import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { knownEntry } from '#utils/closedEnum';
import { useTranslation, type TranslationKey } from '#i18n';
import { IconButton } from '#components/atoms/IconButton';
import { ItemCard } from '#components/organisms/ItemCard';
import {
  deleteAction,
  editAction,
} from '#components/organisms/SwipeableItem/commonActions';
import type { SwipeableRef } from '#components/organisms/SwipeableItem/types';
import { StorageLocationIcon } from '#features/catalog/ui/StorageLocationIcon';
import { STORAGE_TYPE_LABEL_KEYS } from '#features/catalog/utils/storageLocationFormConfig';
import type { StorageState } from '#entities/pantryItem/domain/pantryItem';
import type { StorageLocation } from '#entities/storageLocation/domain/storageLocation';
import { firstNonBlank } from '#domain/firstNonBlank';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';

/** Key paths, not resolved strings — `t` is only available inside the
 *  component, and resolving at module load would freeze the language. */
const TEMPERATURE_LABEL_KEYS: Record<
  StorageState,
  TranslationKey<'catalog'> | null
> = {
  REFRIGERATED: 'storageLocationForm.temperatures.REFRIGERATED',
  FROZEN: 'storageLocationForm.temperatures.FROZEN',
  AMBIENT: 'storageLocationForm.temperatures.AMBIENT',
  NONE: null,
};

interface StorageLocationCardProps {
  location: StorageLocation;
  /** Drawn right under the location it is in, so it doesn't write that again. */
  nested?: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onSetDefault: () => void;
  onSwipeableWillOpen?: (ref: SwipeableRef) => void;
}

/** One storage location in the home's list; a tap opens it in its sheet. */
export const StorageLocationCard: React.FC<StorageLocationCardProps> = ({
  location,
  nested = false,
  onEdit,
  onDelete,
  onSetDefault,
  onSwipeableWillOpen,
}) => {
  const { t } = useTranslation('catalog');
  const { name, color, capacity, storageState, parentName, isDefault } =
    location;

  // A type added server-side after this build reads as the catch-all, not as
  // the raw `storageLocationForm.undefined` key.
  const typeKey =
    knownEntry(STORAGE_TYPE_LABEL_KEYS, location.type) ??
    STORAGE_TYPE_LABEL_KEYS.CUSTOM;
  const temperatureKey = storageState
    ? TEMPERATURE_LABEL_KEYS[storageState]
    : null;
  const capacityUnit = firstNonBlank(location.capacityUnitText);
  const capacityText =
    capacity === null || capacity <= 0
      ? null
      : capacityUnit
      ? t('storageLocationCard.capacityWithUnit', {
          capacity,
          unit: capacityUnit,
        })
      : t('storageLocationCard.capacity', { count: capacity });

  const details = [
    t(`storageLocationForm.${typeKey}`),
    temperatureKey ? t(temperatureKey) : null,
    [t('labels.itemCount', { count: location.itemCount }), capacityText]
      .filter(part => part !== null)
      .join(' '),
  ]
    .filter(part => part !== null)
    .join(' • ');
  const inside = parentName
    ? t('storageLocationCard.insideParent', { parent: parentName })
    : null;
  const description = firstNonBlank(location.description);
  const note = [nested ? null : inside, description]
    .filter(part => !!part)
    .join(' • ');
  const defaultLabel = isDefault ? t('labels.defaultBadge') : undefined;

  return (
    <ItemCard
      id={location.id}
      title={name}
      subtitle={details}
      note={note}
      accessibilityLabel={accessibilityLabelOf(
        name,
        details,
        inside,
        description,
        defaultLabel,
      )}
      badge={
        defaultLabel ? { text: defaultLabel, variant: 'primary' } : undefined
      }
      leftElement={
        <View>
          {color ? (
            <View style={[styles.color, { backgroundColor: color }]} />
          ) : null}
          <StorageLocationIcon type={location.type} />
        </View>
      }
      trailingActions={
        isDefault ? undefined : (
          <IconButton
            name="star-outline"
            tone="textSecondary"
            pulled
            onPress={onSetDefault}
            accessibilityLabel={t('labels.setDefault')}
          />
        )
      }
      onPress={onEdit}
      rightActions={[
        editAction(t('labels.edit'), onEdit),
        { ...deleteAction(t('labels.delete'), onDelete), haptic: false },
      ]}
      onSwipeableWillOpen={onSwipeableWillOpen}
    />
  );
};

const styles = StyleSheet.create(theme => ({
  // In the row's inset, so names line up whether or not a location has one.
  color: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: -theme.spacing.sm,
    width: 4,
    borderRadius: theme.radii.full,
  },
}));
