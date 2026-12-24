import { useWindowDimensions } from 'react-native';

/** Material 3's compact height class (dp): a phone on its side. */
const COMPACT_HEIGHT = 480;

/** Whether the window is too short to hold fixed chrome over a list. */
export const useShortWindow = (): boolean =>
  useWindowDimensions().height < COMPACT_HEIGHT;
