import { useWindowDimensions } from 'react-native';
import { COMPACT_HEIGHT } from '#constants/layout';

/** Whether the window is too short to hold fixed chrome over a list. */
export const useShortWindow = (): boolean =>
  useWindowDimensions().height < COMPACT_HEIGHT;
