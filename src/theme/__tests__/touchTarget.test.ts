import { TOUCH_TARGET_MIN } from '../touchTarget';
import { lightTheme } from '../themes';

it('is the floor the theme hands to styles', () => {
  expect(lightTheme.sizes.touchTarget.min).toBe(TOUCH_TARGET_MIN);
});
