import { Dimensions, type DisplayMetrics } from 'react-native';
import { act } from '@testing-library/react-native';

/** An upright phone's, as `jest.setup.js` sets it. */
const PHONE = Dimensions.get('window');

const report = (size: DisplayMetrics) =>
  act(() => Dimensions.set({ window: size, screen: size }));

/** The window as the system reports it after a turn, a split or a new text size. */
export const windowIs = (size: Partial<DisplayMetrics>) =>
  report({ ...PHONE, ...size });

afterEach(() => report(PHONE));
