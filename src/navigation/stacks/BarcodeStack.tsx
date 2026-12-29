import type { StaticParamList } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { stackScreenOptions } from '#navigation/stackScreenOptions';
import { barcodeScreens } from '#features/barcode/screens/registration';
import { topInsetScreenLayout } from '#navigation/layouts/TopInsetLayout';

export const BarcodeStack = createNativeStackNavigator({
  // Every step is pushed: on iOS a screen presented over another covers the
  // app's own sheets, which would open behind it.
  screenOptions: ({ theme }) => stackScreenOptions(theme),
  // The default `inactiveBehavior: 'pause'` releases the scanner's camera once
  // SearchResults is pushed; the screens also handle blur/refocus through
  // `useFocusEffect` → `camera.unmountOnBlur`.
  screenLayout: topInsetScreenLayout,
  screens: { ...barcodeScreens },
});

export type BarcodeStackParams = StaticParamList<typeof BarcodeStack>;
