import React from 'react';
import { useTranslation } from '#i18n';

import { StyleSheet } from 'react-native-unistyles';
import { Icon } from '#components/atoms/Icon';
import type {
  SelectorConfig,
  SelectableItem,
} from '#components/organisms/AnimatedItemSelector/types';
import { SelectorItemContainer } from '#components/organisms/AnimatedItemSelector/SelectorItemContainer';
import { Text } from '#components/atoms/Text';

// Minimal shape the selector reads off each pantry (id + display name).
interface PantrySelectorItem extends SelectableItem {
  name?: string;
}

interface UsePantrySelectorConfigOptions {
  pantries: readonly PantrySelectorItem[];
  selectedPantryId?: string;
  loading: boolean;
  setSelectedPantryId: (id: string) => void;
  closeSelector: () => void;
  toPantrySettings: (params?: { pantryId?: string }) => void;
  toPantryAnalytics: (params: { pantryId: string }) => void;
}

export function usePantrySelectorConfig(
  options: UsePantrySelectorConfigOptions,
): SelectorConfig<PantrySelectorItem> {
  const { t } = useTranslation('pantry');
  const {
    pantries,
    selectedPantryId,
    loading,
    setSelectedPantryId,
    closeSelector,
    toPantrySettings,
    toPantryAnalytics,
  } = options;

  const renderPantryItem = (
    item: PantrySelectorItem,
    isSelected: boolean,
    onPress: () => void,
  ) => {
    return (
      <SelectorItemContainer
        state={isSelected ? 'selected' : 'default'}
        onPress={onPress}
      >
        <Text role="bodyStrong" style={styles.itemName}>
          {item.name}
        </Text>
        {!!isSelected && <Icon name="checkmark" size="sm" tone="primary" />}
      </SelectorItemContainer>
    );
  };

  return {
    title: t('labels.selectPantry'),
    data: pantries,
    selectedId: selectedPantryId,
    onSelect: (id: string) => {
      setSelectedPantryId(id);
      closeSelector();
    },
    displayProperty: 'name',
    loading,
    emptyMessage: t('pantrySelector.emptyMessage'),
    renderCustomItem: renderPantryItem,
    actions: [
      {
        icon: 'add',
        label: t('labels.create'),
        onPress: () => {
          closeSelector();
          toPantrySettings();
        },
      },
      {
        icon: 'settings-outline',
        label: t('labels.edit'),
        onPress: () => {
          closeSelector();
          if (selectedPantryId) {
            toPantrySettings({ pantryId: selectedPantryId });
          }
        },
        disabled: !selectedPantryId,
      },
      {
        icon: 'bar-chart-outline',
        label: t('pantrySelector.viewAnalytics'),
        onPress: () => {
          closeSelector();
          if (selectedPantryId) {
            toPantryAnalytics({ pantryId: selectedPantryId });
          }
        },
        disabled: !selectedPantryId,
      },
    ],
  };
}

const styles = StyleSheet.create(() => ({
  itemName: {
    flex: 1,
  },
}));
