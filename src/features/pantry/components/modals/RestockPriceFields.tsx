import React from 'react';
import { View } from 'react-native';
import { useController, type Control } from 'react-hook-form';
import { StyleSheet } from 'react-native-unistyles';
import { FormInput } from '#components/atoms/FormInput';
import { Link } from '#components/atoms/Link';
import { Reveal } from '#components/atoms/Reveal';
import type { PurchaseStore } from '#entities/shoppingList/domain/purchase';
import { BoughtAtLine } from '#features/catalog/ui/BoughtAtLine';
import { pantryTestIDs } from '#features/pantry/testIDs';
import {
  useFormatCurrency,
  usePreferredCurrency,
} from '#hooks/settings/useMoney';
import { useTranslation } from '#i18n';
import { useSelectedHomeId } from '#store/useAppStore';
import {
  formatNumberForInput,
  localizeNumericHint,
} from '#utils/formatters/number';
import { parseMoneyInput } from '#utils/validation/common';
import type {
  RestockFormContext,
  RestockFormValues,
} from '#features/pantry/utils/restockFormConfig';

interface RestockPriceFieldsProps {
  control: Control<RestockFormValues, RestockFormContext>;
  /** What this amount costs at the price last paid; null where none is known. */
  asLastTime: number | null;
  /** Where the last purchase was made, which a price is taken to be from too. */
  lastStore: PurchaseStore | null;
}

/** What it all cost, if the person says, and then where it was bought. */
export const RestockPriceFields: React.FC<RestockPriceFieldsProps> = ({
  control,
  asLastTime,
  lastStore,
}) => {
  const { t } = useTranslation('pantry');
  const money = useFormatCurrency();
  const currency = usePreferredCurrency();
  const homeId = useSelectedHomeId();
  const {
    field: { ref, ...price },
    fieldState,
  } = useController({ control, name: 'totalCostInput' });
  const { field: store } = useController({ control, name: 'store' });
  const paid = parseMoneyInput(price.value) ?? null;

  // No gap: the line that slides open brings its own space with it.
  return (
    <View>
      <FormInput
        ref={ref}
        label={t('labels.totalPaid')}
        value={price.value}
        onChangeText={price.onChange}
        placeholder={localizeNumericHint('0.00')}
        keyboardType="decimal-pad"
        error={fieldState.error?.message}
        testID={pantryTestIDs.restockPrice}
      />
      {asLastTime !== null && asLastTime !== paid ? (
        <Link
          onPress={() => price.onChange(formatNumberForInput(asLastTime))}
          testID={pantryTestIDs.restockLastPrice}
        >
          {t('restockItem.asLastTime', { price: money(asLastTime, currency) })}
        </Link>
      ) : null}
      <Reveal open={paid !== null}>
        <View style={styles.store}>
          <BoughtAtLine
            store={store.value ?? lastStore}
            homeId={homeId}
            canChange
            onPick={store.onChange}
            testID={pantryTestIDs.restockStore}
            fieldTestID={pantryTestIDs.restockStoreField}
          />
        </View>
      </Reveal>
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  store: {
    paddingTop: theme.spacing.md,
  },
}));
