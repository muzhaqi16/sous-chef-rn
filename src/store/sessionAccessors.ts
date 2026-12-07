import { useStore } from './index';
import { holdsSessionTokens as holdsSessionTokensIn } from './slices/authSlice';

// The session OUTSIDE React, by name. Read while rendering, one never
// re-renders when its value changes: a component reads `useAppStore`'s named
// hooks. Each reads when called.

/** The token requests carry; null when the session holds none. */
export const sessionAccessToken = (): string | null =>
  useStore.getState().accessToken;

/** The device holds a token of a session, access or refresh. */
export const holdsSessionTokens = (): boolean =>
  holdsSessionTokensIn(useStore.getState());
