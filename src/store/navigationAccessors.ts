import { useStore, type RootState } from './index';
import type { NavigationState as AppStage } from './slices/appSlice';
import type { PostLoginCredentials } from './slices/appSlice';

// Where the app stands and what it remembers of an account's way in, OUTSIDE
// React, by name. Each reads when called.

type AccountNavigationState = ReturnType<RootState['getUserNavigationState']>;

/** What an account settled on its way through sign-up and set-up; null before anything. */
export const accountNavigationState = (
  userId: string,
): AccountNavigationState => useStore.getState().getUserNavigationState(userId);

/** Records what an account settled; what it leaves out keeps its value. */
export const recordAccountNavigationState = (
  userId: string,
  settled: Partial<NonNullable<AccountNavigationState>>,
): void => {
  useStore.getState().setUserNavigationState(userId, settled);
};

/** Moves the app to `stage`: sign-in, verification, set-up or the app itself. */
export const enterAppStage = (stage: AppStage): void => {
  useStore.getState().setNavigationState(stage);
};

/** The sign-in the post-sign-in step offers to remember; null when none waits. */
export const holdPostSignInCredentials = (
  credentials: PostLoginCredentials | null,
): void => {
  useStore.getState().setPostLoginCredentials(credentials);
};

/** Shows `homeId` and `pantryId`; the other picks keep theirs. */
export const selectHomeAndPantry = (
  homeId: string | null,
  pantryId: string | null,
): void => {
  useStore.getState().setHomeAndPantry(homeId, pantryId);
};
