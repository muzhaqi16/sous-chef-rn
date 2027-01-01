import { useWindowDimensions } from 'react-native';
import { COMPACT_HEIGHT } from '#constants/layout';
import { breakpoints } from '#theme/foundations/breakpoints';

/** Whether the window has a tablet's room both ways; a phone on its side is too short. */
export const useLargeWindow = (): boolean => {
  const { width, height } = useWindowDimensions();
  return width >= breakpoints.medium && height >= COMPACT_HEIGHT;
};
