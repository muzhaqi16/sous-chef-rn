import { useSyncExternalStore } from 'react';
import { requirePlatform } from '#platform/install';
import {
  useChangeTutorialProgress,
  useTutorialProgress,
} from '#entities/account/tutorialProgressData';
import { useUserId } from '#store/useAppStore';

/** A session runs from launch until a resume after this long in the background. */
const SESSION_GAP_MS = 30 * 60 * 1000;

interface TutorialSessionState {
  /** When this session began: an unasked prompt after it takes the session's one. */
  startedAt: number;
  /** Tours "Not now" put away until the next session. */
  pausedTours: ReadonlySet<string>;
  /** Guides the user started from the Getting started card, until each ends. */
  startedGuides: ReadonlySet<string>;
  /** The user started a guide in this session, ended or not. */
  guided: boolean;
  /** The prompt, a tour or an ask, that took the session's unasked slot. */
  unprompted: { userId: string | undefined; prompt: string } | null;
  /** Onboarding finished in this session, which then shows nothing unasked. */
  onboardingFinished: boolean;
  /** The app is in the foreground. */
  active: boolean;
}

const fresh = (active: boolean): TutorialSessionState => ({
  startedAt: Date.now(),
  pausedTours: new Set(),
  startedGuides: new Set(),
  guided: false,
  unprompted: null,
  onboardingFinished: false,
  active,
});

let state: TutorialSessionState | null = null;
const subscribers = new Set<() => void>();

const set = (next: TutorialSessionState) => {
  state = next;
  for (const notify of [...subscribers]) notify();
};

// Read where it is used, never while the module loads: the port is installed
// by then.
const current = (): TutorialSessionState => {
  if (state) return state;
  const lifecycle = requirePlatform('appLifecycle');
  state = fresh(lifecycle.current() === 'active');
  let backgroundSince: number | null = null;
  lifecycle.subscribe(next => {
    const now = Date.now();
    if (next !== 'active') {
      backgroundSince ??= now;
      if (state?.active) set({ ...state, active: false });
      return;
    }
    const away = backgroundSince === null ? 0 : now - backgroundSince;
    backgroundSince = null;
    set(
      away >= SESSION_GAP_MS
        ? fresh(true)
        : { ...(state ?? fresh(true)), active: true },
    );
  });
  return state;
};

/**
 * Interruption rationing for this session: every tour, and every ask nobody
 * made (`useUnpromptedSlot`), share one unasked slot per account.
 */
export const tutorialSession = {
  /** "Not now": the tour stays away until the next session. */
  pause(tour: string) {
    const now = current();
    set({ ...now, pausedTours: new Set(now.pausedTours).add(tour) });
  },
  /** Takes this account's one unasked slot for the session for this prompt. */
  claimUnprompted(userId: string | undefined, prompt: string) {
    const now = current();
    if (now.unprompted?.userId === userId) return;
    set({ ...now, unprompted: { userId, prompt } });
  },
  /** The user asked for this guide: it runs as one they started. */
  startGuide(tour: string) {
    const now = current();
    set({
      ...now,
      startedGuides: new Set(now.startedGuides).add(tour),
      guided: true,
    });
  },
  /** The guide ended, finished or put away; the card starts it again. */
  endGuide(tour: string) {
    const now = current();
    if (!now.startedGuides.has(tour)) return;
    const startedGuides = new Set(now.startedGuides);
    startedGuides.delete(tour);
    set({ ...now, startedGuides });
  },
  /** "Replay tips": what this session held back may show again now. */
  replay() {
    set(fresh(current().active));
  },
  /** Onboarding is done: nothing shows unasked for the rest of the session. */
  noteOnboardingFinished() {
    set({ ...current(), onboardingFinished: true });
  },
};

/** This session's tour state, re-read whenever it changes. */
export function useTutorialSession(): TutorialSessionState {
  return useSyncExternalStore(notify => {
    subscribers.add(notify);
    return () => {
      subscribers.delete(notify);
    };
  }, current);
}

/**
 * The account's one unasked interruption this session, a tour or an ask: free
 * until one shows, then that one's alone, so two never stack. First to show
 * takes it; the rest wait for a later session. The account keeps when it last
 * showed, so it outlives a sign-out and holds on every device; the session
 * that finished onboarding has none.
 */
export function useUnpromptedSlot(prompt: string) {
  const userId = useUserId();
  const session = useTutorialSession();
  const lastUnaskedAt = useTutorialProgress().lastUnpromptedAt;
  const changeProgress = useChangeTutorialProgress();
  const { unprompted } = session;
  const holder =
    unprompted && unprompted.userId === userId ? unprompted.prompt : null;
  const free =
    !session.onboardingFinished &&
    (holder === null
      ? (lastUnaskedAt ?? 0) < session.startedAt
      : holder === prompt);
  return {
    free,
    /** Call as it shows. */
    claim: () => {
      tutorialSession.claimUnprompted(userId, prompt);
      changeProgress({ lastUnpromptedAt: Date.now() });
    },
  };
}

/**
 * Starts a fresh session, as a resume after a long absence does.
 * @internal Tests only.
 */
export function startTutorialSession(): void {
  set(fresh(true));
}
