import { Dimensions } from 'react-native';

// The ONLY bound on how many cells FlashList mounts, and the mounted count sets
// the sustained frame time. 0.5x is the least janky on device that still
// survives hard flings without blanks.
export const DRAW_DISTANCE = Math.round(Dimensions.get('window').height * 0.5);

// Minimum height for structural empty states (no home / no home selected)
// so EmptyState's justifyContent:'center' works inside FlashList footer
export const EMPTY_STATE_MIN_HEIGHT = Math.round(
  Dimensions.get('window').height * 0.45,
);

// How many leading items get their images warmed. A bound on preload work
// only — it does NOT limit what the list renders (that is DRAW_DISTANCE's job).
export const IMAGE_PRELOAD_COUNT = 24;
