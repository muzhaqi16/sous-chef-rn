import type { StaticParamList } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { stackScreenOptions } from '#navigation/stackScreenOptions';
import { receiptScreens } from '#features/receipts/screens/registration';
import { topInsetScreenLayout } from '#navigation/layouts/TopInsetLayout';

export const ReceiptsStack = createNativeStackNavigator({
  screenOptions: ({ theme }) => ({
    ...stackScreenOptions(theme),
    presentation: 'modal',
  }),
  screenLayout: topInsetScreenLayout,
  screens: { ...receiptScreens },
});

export type ReceiptsStackParams = StaticParamList<typeof ReceiptsStack>;
