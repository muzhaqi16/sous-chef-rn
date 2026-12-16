import { Platform } from 'react-native';

/** The smallest touch target each platform asks for: 48 dp (Material), 44 pt (HIG). */
export const TOUCH_TARGET_MIN = Platform.select({ android: 48, default: 44 });
