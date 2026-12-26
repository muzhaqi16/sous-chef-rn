import React, { useState } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { AppPressable } from '#components/atoms/AppPressable';
import { Reveal } from '#components/atoms/Reveal';
import { StoreAutocompleteField } from '#features/catalog/ui/autocomplete/StoreAutocompleteField';
import { DetailLine } from '#features/shoppingList/components/DetailLine';
import { useTranslation } from '#i18n';

interface StorePickLineProps {
  /** What the line reads: the store, or the offer to choose one. */
  children: string;
  storeName: string | null;
  /** The household whose usual stores the field lists first. */
  homeId: string | null;
  onPick: (store: { id: string; name: string }) => void;
  testID: string;
  fieldTestID: string;
}

/**
 * The store something is bought at, on a line that opens the field to pick
 * another. Only a pick counts: typed text alone is no store.
 */
export const StorePickLine: React.FC<StorePickLineProps> = ({
  children,
  storeName,
  homeId,
  onPick,
  testID,
  fieldTestID,
}) => {
  const { t } = useTranslation('shoppingList');
  const [choosing, setChoosing] = useState(false);
  const [text, setText] = useState<string | null>(null);

  return (
    // The field carries its own spacing: a column's gap would pop in as it
    // opens.
    <View>
      <AppPressable
        onPress={() => setChoosing(open => !open)}
        accessibilityRole="button"
        accessibilityState={{ expanded: choosing }}
        testID={testID}
      >
        <DetailLine icon="storefront-outline" accent={!storeName}>
          {children}
        </DetailLine>
      </AppPressable>
      <Reveal open={choosing}>
        <View style={styles.field}>
          <StoreAutocompleteField
            variant="modal"
            opensOnFocus
            homeId={homeId}
            label={t('labels.store')}
            value={text ?? storeName ?? ''}
            onChangeText={setText}
            onStoreSelected={(id, name) => {
              if (!id || !name) return;
              onPick({ id, name });
              setText(null);
              setChoosing(false);
            }}
            placeholder={t('shoppingListScreens.storePlaceholder')}
            helperText={t('labels.storeSelectHint')}
            testID={fieldTestID}
          />
        </View>
      </Reveal>
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  field: {
    paddingTop: theme.spacing.xsPlus,
  },
}));
