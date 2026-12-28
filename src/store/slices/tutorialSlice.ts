// ============================================
// Per-account install facts: its sign-ins here, the weeks it planned here, the
// push ask's answer and when the pantry check was last asked.
// Keyed by user so a shared device keeps them apart, and kept through
// sign-out. Tours and tips the account has seen are on the account's row.
// ============================================

import type { StateCreator } from 'zustand';
import type { PantryCheckMoments } from '#domain/pantryCheck';
import type { RootState } from '../index';

export interface TutorialState {
  loginCounts: Record<string, number>;
  /** Weeks of dinners accepted in the planner. */
  plannedWeekCounts: Record<string, number>;
  /** Per account: the push ask was answered, yes or no. */
  pushAskAnswered: Record<string, boolean>;
  /** Per account: the last pantry check. */
  pantryChecks: Record<string, PantryCheckMoments>;

  /** A sign-in here. */
  recordSignIn: (userId: string) => void;
  /** A week of dinners was put on the plan here. */
  recordPlannedWeek: (userId: string) => void;
  /** The notification ask was answered here, yes or no: it is not made again. */
  answerPushAsk: (userId: string) => void;
  /** The pantry check was shown at `at`, and waits for an answer. */
  recordPantryCheckShown: (userId: string, at: number) => void;
  /** The pantry check was answered or put away at `at`. */
  recordPantryCheckSettled: (userId: string, at: number) => void;
}

export const initialTutorialState = {
  loginCounts: {},
  plannedWeekCounts: {},
  pushAskAnswered: {},
  pantryChecks: {},
};

export const createTutorialSlice: StateCreator<
  RootState,
  [['zustand/immer', never]],
  [],
  TutorialState
> = set => ({
  ...initialTutorialState,

  recordSignIn: userId => {
    set(state => {
      state.loginCounts[userId] = (state.loginCounts[userId] ?? 0) + 1;
    });
  },

  recordPlannedWeek: userId => {
    set(state => {
      state.plannedWeekCounts[userId] =
        (state.plannedWeekCounts[userId] ?? 0) + 1;
    });
  },

  answerPushAsk: userId => {
    set(state => {
      state.pushAskAnswered[userId] = true;
    });
  },

  recordPantryCheckShown: (userId, at) => {
    set(state => {
      state.pantryChecks[userId] = { shownAt: at, settledAt: null };
    });
  },

  recordPantryCheckSettled: (userId, at) => {
    set(state => {
      const shownAt = state.pantryChecks[userId]?.shownAt ?? at;
      state.pantryChecks[userId] = { shownAt, settledAt: at };
    });
  },
});
