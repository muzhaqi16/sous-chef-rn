// ============================================
// Per-account install facts: its sign-ins here, the weeks it planned here and
// the push ask's answer.
// Keyed by user so a shared device keeps them apart, and kept through
// sign-out. Tours and tips the account has seen are on the account's row.
// ============================================

import type { StateCreator } from 'zustand';
import type { RootState } from '../index';

export interface TutorialState {
  loginCounts: Record<string, number>;
  /** Weeks of dinners accepted in the planner. */
  plannedWeekCounts: Record<string, number>;
  /** Per account: the push ask was answered, yes or no. */
  pushAskAnswered: Record<string, boolean>;

  /** A sign-in here. */
  recordSignIn: (userId: string) => void;
  /** A week of dinners was put on the plan here. */
  recordPlannedWeek: (userId: string) => void;
  /** The notification ask was answered here, yes or no: it is not made again. */
  answerPushAsk: (userId: string) => void;
}

export const initialTutorialState = {
  loginCounts: {},
  plannedWeekCounts: {},
  pushAskAnswered: {},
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
});
