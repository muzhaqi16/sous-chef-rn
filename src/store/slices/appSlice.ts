import type { StateCreator } from 'zustand';
import type { RootState } from '../index';

// Navigation state machine for explicit flow control
export type NavigationState =
  | 'loading' // App is loading/hydrating
  | 'auth' // User needs to authenticate
  | 'verification' // Email verification needed
  | 'biometric_setup' // Post-login biometric setup
  | 'device_upload' // The phone's own data on its way to the account signed in
  | 'onboarding' // User onboarding flow
  | 'main_app'; // Fully authenticated main app

export interface AppState {
  isHydrated: boolean;
  // NOTE: isLoading, isError, isFetching are owned by uiSlice — do NOT duplicate here

  // Navigation state machine
  navigationState: NavigationState;

  // Who the post-login set-up step is for, and what it offers: biometrics, or,
  // on a device without them, remembering the sign-in. The password is
  // deliberately absent: enrolment authorises off the live session, so nothing
  // downstream needs it and holding it would be the only copy in app memory.
  postLoginCredentials: PostLoginCredentials | null;

  setHydrated: (flag: boolean) => void;

  // Navigation state actions
  setNavigationState: (state: NavigationState) => void;
  setPostLoginCredentials: (credentials: PostLoginCredentials | null) => void;
}

/** What the post-login set-up step offers the account it names. */
export interface PostLoginCredentials {
  email: string;
  offer: 'biometrics' | 'rememberSignIn';
}

export const initialAppState = {
  isHydrated: false,

  // Navigation state machine
  navigationState: 'loading' as NavigationState,
  postLoginCredentials: null,
};

export const createAppSlice: StateCreator<
  RootState,
  [['zustand/immer', never]],
  [],
  AppState
> = set => ({
  ...initialAppState,

  setHydrated: flag => set({ isHydrated: flag }),

  // Navigation state actions
  setNavigationState: (state: NavigationState) => {
    set({ navigationState: state });
  },
  setPostLoginCredentials: credentials => {
    set({ postLoginCredentials: credentials });
  },
});
