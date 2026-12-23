import React from 'react';
import { knownEntry } from '#utils/closedEnum';
import { useTranslation, type TranslationKey } from '#i18n';
import { View } from 'react-native';
import { Pressable } from '#components/atoms/themedComponents';
import { AppPressable } from '#components/atoms/AppPressable';
import { StyleSheet } from 'react-native-unistyles';
import { Icon } from '#components/atoms/Icon';
import { StorageLocationIcon } from '#features/catalog/ui/StorageLocationIcon';
import { commonStyles } from '#styles/commonStyles';
import { Badge } from '#components/atoms/Badge';
import { Text } from '#components/atoms/Text';
import { STORAGE_TYPE_LABEL_KEYS } from '#features/catalog/components/storageLocationFormConfig';
import type { StorageState } from '#entities/pantryItem/domain/pantryItem';
import type { StorageType } from '#entities/storageLocation/domain/storageLocation';
import { firstNonBlank } from '#domain/firstNonBlank';

/** Key paths, not resolved strings — `t` is only available inside the
 *  component, and resolving at module load would freeze the language. */
const TEMPERATURE_LABEL_KEYS: Record<StorageState, TranslationKey | null> = {
  REFRIGERATED: 'storageLocationForm.temperatures.REFRIGERATED',
  FROZEN: 'storageLocationForm.temperatures.FROZEN',
  AMBIENT: 'storageLocationForm.temperatures.AMBIENT',
  NONE: null,
};

/** The storage-location fields this card renders. */
interface StorageLocationCardLocation {
  type: StorageType;
  name: string;
  color?: string | null;
  storageState?: StorageState | null;
  capacity?: number | null;
  capacityUnitText?: string | null;
  itemCount?: number;
  description?: string | null;
  parentLocation?: { id: string } | null;
  parentName?: string | null;
}

interface StorageLocationCardProps {
  location: StorageLocationCardLocation;
  isDefault: boolean;
  onPress?: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onSetDefault: () => void;
  /**
   * Editing a location is online-only — these mutations are not local-first
   * writes, so a queued replay carries no `Idempotency-Key` and has no
   * at-most-once guarantee. Disable rather than let the tap through to a
   * failure. Creating one is unaffected: the server links-or-creates by name.
   */
  actionsDisabled?: boolean;
}

export const StorageLocationCard: React.FC<StorageLocationCardProps> = ({
  location,
  isDefault,
  onPress,
  onEdit,
  onDelete,
  onSetDefault,
  actionsDisabled = false,
}) => {
  const { t } = useTranslation();

  const hasColor = !!location.color;
  // A type added server-side after this build reads as the catch-all, not as
  // the raw `storageLocationForm.undefined` key.
  const typeKey =
    knownEntry(STORAGE_TYPE_LABEL_KEYS, location.type) ??
    STORAGE_TYPE_LABEL_KEYS.CUSTOM;
  const typeLabel = t(`storageLocationForm.${typeKey}`);
  const temperatureLabelKey = location.storageState
    ? TEMPERATURE_LABEL_KEYS[location.storageState]
    : null;
  const { capacity } = location;
  const capacityUnitText = firstNonBlank(location.capacityUnitText);
  let capacityText: string | null = null;
  if (capacity != null && capacity > 0) {
    capacityText = capacityUnitText
      ? t('storageLocationCard.capacityWithUnit', {
          capacity,
          unit: capacityUnitText,
        })
      : t('storageLocationCard.capacity', { count: capacity });
  }

  return (
    <View style={[commonStyles.shadow, styles.card]}>
      <View style={styles.cardContent}>
        {hasColor ? (
          <View
            style={[
              styles.colorStrip,
              { backgroundColor: location.color ?? undefined },
            ]}
          />
        ) : null}
        <View style={styles.cardBody}>
          <Pressable
            onPress={onPress}
            style={({ pressed }) => [
              styles.cardHeader,
              pressed && onPress && styles.pressed,
            ]}
            disabled={!onPress}
          >
            <View style={styles.headerRow}>
              <StorageLocationIcon type={location.type} size="sm" />
              <View style={styles.info}>
                <View style={commonStyles.rowSpaceBetween}>
                  <Text role="heading">{location.name}</Text>
                  <View style={styles.badges}>
                    {!!isDefault && (
                      <Badge variant="primary">
                        {t('labels.defaultBadge')}
                      </Badge>
                    )}
                    {!!temperatureLabelKey && (
                      <Badge variant="primary">{t(temperatureLabelKey)}</Badge>
                    )}
                  </View>
                </View>
                <Text role="caption" tone="secondary" style={styles.subtitle}>
                  {!location.parentLocation && (
                    <Text role="caption" tone="secondary">
                      {typeLabel} •{' '}
                    </Text>
                  )}
                  {t('labels.itemCount', {
                    // i18next selects the plural form from `count`, and a
                    // non-number silently lands on the wrong one.
                    count: location.itemCount ?? 0,
                  })}
                  {capacityText ? (
                    <Text role="caption" tone="secondary">
                      {' '}
                      {capacityText}
                    </Text>
                  ) : null}
                  {!!location.parentName && (
                    <Text
                      role="caption"
                      tone="secondary"
                      style={styles.parentInfo}
                    >
                      {' • '}
                      {t('storageLocationCard.insideParent', {
                        parent: location.parentName,
                      })}
                    </Text>
                  )}
                </Text>
                {!!location.description && (
                  <Text
                    role="caption"
                    tone="secondary"
                    style={styles.description}
                    numberOfLines={1}
                  >
                    {location.description}
                  </Text>
                )}
              </View>
            </View>
          </Pressable>

          <View style={[commonStyles.row, styles.actions]}>
            {!isDefault && (
              <AppPressable
                style={[commonStyles.row, styles.actionButton]}
                onPress={onSetDefault}
                disabled={actionsDisabled}
              >
                <Icon
                  name="star-outline"
                  size="xsPlus"
                  tone={actionsDisabled ? 'textSecondary' : undefined}
                />
                <Text
                  role="label"
                  tone={actionsDisabled ? 'tertiary' : undefined}
                >
                  {t('labels.setDefault')}
                </Text>
              </AppPressable>
            )}
            <AppPressable
              style={[commonStyles.row, styles.actionButton]}
              onPress={onEdit}
              disabled={actionsDisabled}
            >
              <Icon
                name="create-outline"
                size="xsPlus"
                tone={actionsDisabled ? 'textSecondary' : undefined}
              />
              <Text
                role="label"
                tone={actionsDisabled ? 'tertiary' : undefined}
              >
                {t('labels.edit')}
              </Text>
            </AppPressable>
            <AppPressable
              style={[commonStyles.row, styles.deleteActionButton]}
              onPress={onDelete}
              disabled={actionsDisabled}
            >
              <Icon
                name="trash-outline"
                size="xsPlus"
                tone={actionsDisabled ? 'textSecondary' : 'error'}
              />
              <Text role="label" tone={actionsDisabled ? 'tertiary' : 'danger'}>
                {t('labels.delete')}
              </Text>
            </AppPressable>
          </View>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radii.lg,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  cardContent: {
    flexDirection: 'row',
  },
  colorStrip: {
    width: 4,
  },
  cardBody: {
    flex: 1,
    padding: theme.spacing.md,
  },
  cardHeader: {
    paddingBottom: theme.spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing.sm,
  },
  info: {
    flex: 1,
  },
  badges: {
    flexDirection: 'row',
    gap: theme.spacing.xs,
  },
  subtitle: {
    marginTop: theme.spacing.sm,
  },
  description: {
    marginTop: theme.spacing.xs,
    fontStyle: 'italic',
  },
  parentInfo: {
    fontStyle: 'italic',
  },
  actions: {
    gap: theme.spacing.sm,
    paddingTop: theme.spacing.sm,
    borderTopWidth: theme.borderWidth.hairline,
    borderTopColor: theme.colors.border,
  },
  actionButton: {
    flex: 1,
    paddingVertical: theme.spacing.sm,
    paddingHorizontal: theme.spacing.xs,
    borderRadius: theme.radii.sm,
    borderCurve: 'continuous',
    backgroundColor: theme.colors.surface,
    justifyContent: 'center',
    gap: theme.spacing.xs,
  },
  deleteActionButton: {
    flex: 1,
    paddingVertical: theme.spacing.sm,
    paddingHorizontal: theme.spacing.xs,
    borderRadius: theme.radii.sm,
    borderCurve: 'continuous',
    backgroundColor: 'transparent',
    justifyContent: 'center',
    gap: theme.spacing.xs,
  },
  pressed: {
    opacity: theme.opacity.pressed,
  },
}));
