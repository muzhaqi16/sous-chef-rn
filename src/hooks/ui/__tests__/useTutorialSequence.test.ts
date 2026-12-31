import { renderHook, act } from '@testing-library/react-native';
import { useTutorialSequence, type TutorialStep } from '../useTutorialSequence';
import type { TargetRect } from '#components/organisms/SpotlightCoachMark/SpotlightCoachMark';
import type { TourId } from '#domain/guides';

import { useStore } from '#store';
import { anAccount } from '#/test-utils/builders/account';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import { hintKey } from '#entities/account/domain/tutorialProgress';
import { useReplayTips } from '#entities/account/tutorialProgressData';
import { hasFeatureHintBeenShown } from '#hooks/settings/useFeatureHint';
import { Telemetry } from '#services/telemetry';
import { emitTutorialEvent } from '#domain/tutorialEvents';
import {
  OverlayBackdropProvider,
  useBackdropClaim,
} from '#components/providers/OverlayBackdropProvider';
import {
  startTutorialSession,
  tutorialSession,
  useTutorialSession,
} from '#hooks/app/tutorialSession';

/** The session as a component reads it. */
const sessionNow = () => renderHook(useTutorialSession).result.current;

/** The signed-in account, the tour steps `shown` to it on any phone. */
const signedIn = (id = 'user-1', shown: readonly string[] = []) =>
  anAccount({ id, settings: { tutorialProgressKeys: shown.map(hintKey) } });

/** Another account the device holds, signed in again. */
const signBackIn = (id: string) =>
  act(() => {
    useStore.setState(state => ({ user: state.user && { ...state.user, id } }));
  });

/** The person turns Show tutorials off. */
const tipsSwitchedOff = () =>
  act(() => {
    useStore.getState().mirrorSettings({ isTutorialsEnabled: false });
  });

const rect: TargetRect = { x: 0, y: 0, width: 10, height: 10 };
const steps: TutorialStep[] = [
  { featureId: 'pantry_tutorial_add', title: 'A', subtitle: 'a', rectKey: 'a' },
  {
    featureId: 'pantry_tutorial_home',
    title: 'B',
    subtitle: 'b',
    rectKey: 'b',
  },
];
const targetRects: Record<string, TargetRect | null> = { a: rect, b: rect };

const renderSequence = () =>
  renderHookOnDevice(() =>
    useTutorialSequence({
      tourId: 'first_shop',
      steps,
      targetRects,
      canStart: true,
      isPaused: false,
    }),
  );

beforeEach(() => {
  seedDevice(signedIn());
  startTutorialSession();
});

afterEach(() => {
  jest.useRealTimers();
});

/** A later session: it starts after any tip recorded in this one. */
const nextSession = () => {
  jest.spyOn(Date, 'now').mockReturnValueOnce(Date.now() + 1);
  startTutorialSession();
};

/**
 * A tour as a screen mounts it, shown at once, under the app's dim; a sheet
 * open over the screen claims the dim while `sheetOpen`.
 */
const renderTour = (
  options: {
    tourId?: TourId;
    startedByUser?: boolean;
    sequence?: TutorialStep[];
    sheetOpen?: boolean;
  } = {},
) =>
  renderHookOnDevice(
    ({ sheetOpen }: { sheetOpen: boolean }) => {
      useBackdropClaim(sheetOpen);
      return useTutorialSequence({
        steps: options.sequence ?? steps,
        targetRects,
        canStart: true,
        isPaused: false,
        startDelay: 0,
        tourId: options.tourId ?? 'first_shop',
        startedByUser: options.startedByUser,
      });
    },
    {
      within: OverlayBackdropProvider,
      initialProps: { sheetOpen: options.sheetOpen ?? false },
    },
  );

describe('useTutorialSequence — per-step completion', () => {
  it('records each step on the account as it is advanced, scoped to this sequence only', () => {
    const { result } = renderSequence();

    act(() => {
      result.current.advance(); // step A → step B remains
    });

    expect(hasFeatureHintBeenShown('pantry_tutorial_add')).toBe(true);
    expect(useStore.getState().isTutorialsEnabled).toBe(true);

    act(() => {
      result.current.advance(); // step B is the last step
    });

    expect(hasFeatureHintBeenShown('pantry_tutorial_home')).toBe(true);
    // Finishing this sequence must not touch the global tutorials-enabled
    // flag — that flag is only set by the user via Settings.
    expect(useStore.getState().isTutorialsEnabled).toBe(true);
  });

  it('shows the next step a moment after its target ends one', () => {
    jest.useFakeTimers();
    const { result } = renderTour();
    expect(result.current.currentStep?.title).toBe('A');

    act(() => {
      result.current.advance();
    });
    expect(result.current.currentStep).toBeNull();

    act(() => jest.advanceTimersByTime(400));
    expect(result.current.currentStep?.title).toBe('B');
  });

  it('records every step when the user skips the whole sequence, without touching the global flag', () => {
    const { result } = renderSequence();

    act(() => {
      result.current.skipAll();
    });

    expect(hasFeatureHintBeenShown('pantry_tutorial_add')).toBe(true);
    expect(hasFeatureHintBeenShown('pantry_tutorial_home')).toBe(true);
    expect(useStore.getState().isTutorialsEnabled).toBe(true);
  });
});

describe('useTutorialSequence — order and missing targets', () => {
  type Props = { rects: Record<string, TargetRect | null> };

  // Every title the hook ever rendered, so a step shown early is caught.
  const renderObserved = (
    sequence: TutorialStep[],
    initialRects: Props['rects'],
  ) => {
    const titles: (string | null)[] = [];
    const rendered = renderHookOnDevice(
      ({ rects }: Props) => {
        const result = useTutorialSequence({
          tourId: 'first_shop',
          steps: sequence,
          targetRects: rects,
          canStart: true,
          isPaused: false,
          startDelay: 0,
        });
        titles.push(result.currentStep?.title ?? null);
        return result;
      },
      { initialProps: { rects: initialRects } },
    );
    return { ...rendered, titles };
  };

  it('shows steps in order when the second target measures first', () => {
    const { result, rerender, titles } = renderObserved(
      [{ ...steps[0]!, targetTimeoutMs: 60_000 }, steps[1]!],
      { a: null, b: rect },
    );

    rerender({ rects: { a: rect, b: rect } });

    expect(result.current.currentStep?.title).toBe('A');
    expect(titles).not.toContain('B');
  });

  it('passes over a step whose target never measures', () => {
    jest.useFakeTimers();
    const { result } = renderObserved([steps[0]!, steps[1]!], {
      a: null,
      b: rect,
    });

    act(() => jest.advanceTimersByTime(1500));

    expect(result.current.currentStep?.title).toBe('B');
    expect(result.current.currentStep).toMatchObject({
      stepIndex: 1,
      totalSteps: 2,
    });
    // Passed over, not seen: a later visit tries it again.
    expect(hasFeatureHintBeenShown('pantry_tutorial_add')).toBe(false);
  });

  it('neither shows nor counts a step that does not apply', () => {
    const { result } = renderObserved(
      [{ ...steps[0]!, when: () => false }, steps[1]!],
      { a: rect, b: rect },
    );

    expect(result.current.currentStep?.title).toBe('B');
    expect(result.current.currentStep).toMatchObject({
      stepIndex: 0,
      totalSteps: 1,
    });
  });
});

describe('useTutorialSequence — not now', () => {
  it('hides the step without marking it, so a later session shows it again', () => {
    const { result } = renderHookOnDevice(() =>
      useTutorialSequence({
        tourId: 'first_shop',
        steps,
        targetRects,
        canStart: true,
        isPaused: false,
        startDelay: 0,
      }),
    );
    expect(result.current.currentStep?.title).toBe('A');

    act(() => {
      result.current.pause();
    });

    expect(result.current.currentStep).toBeNull();
    expect(hasFeatureHintBeenShown('pantry_tutorial_add')).toBe(false);
  });
});

describe('useTutorialSequence — a tour continues on the action', () => {
  it('moves on when the awaited action happens, however it is done', () => {
    const { result } = renderTour({
      sequence: [
        {
          ...steps[0]!,
          advanceOn: { event: 'list.itemAdded' },
        },
        steps[1]!,
      ],
    });
    expect(result.current.currentStep).toMatchObject({
      title: 'A',
      waitsForAction: true,
    });

    act(() => emitTutorialEvent('list.itemAdded'));

    expect(result.current.currentStep?.title).toBe('B');
    expect(hasFeatureHintBeenShown('pantry_tutorial_add')).toBe(true);
  });

  it('ignores other actions', () => {
    const { result } = renderTour({
      sequence: [{ ...steps[0]!, advanceOn: { event: 'list.itemAdded' } }],
    });

    act(() => emitTutorialEvent('list.movedToPantry'));

    expect(result.current.currentStep?.title).toBe('A');
  });
});

describe('useTutorialSequence — done only when it finishes', () => {
  it('resumes at the step reached after the app closes mid-tour', () => {
    const first = renderTour();
    act(() => first.result.current.advance());
    first.unmount();

    const again = renderTour();

    expect(again.result.current.currentStep?.title).toBe('B');
    expect(hasFeatureHintBeenShown('pantry_tutorial_home')).toBe(false);
  });
});

describe('useTutorialSequence — Not now pauses; ending stops for good', () => {
  it('Not now: away for this session, back in the next', () => {
    const first = renderTour();
    act(() => first.result.current.pause());
    expect(first.result.current.currentStep).toBeNull();
    first.unmount();

    expect(renderTour().result.current.currentStep).toBeNull();

    act(() => nextSession());
    expect(renderTour().result.current.currentStep?.title).toBe('A');
  });

  it('Not now still lets the user start it from Getting started', () => {
    act(() => tutorialSession.pause('first_shop'));

    const started = renderTour({ startedByUser: true });

    expect(started.result.current.currentStep?.title).toBe('A');
  });

  it('ending it marks every step, so it never shows again', () => {
    const first = renderTour();
    act(() => first.result.current.skipAll());
    first.unmount();

    act(() => nextSession());
    expect(renderTour().result.current.currentStep).toBeNull();
  });
});

describe('useTutorialSequence — a guide started from Getting started', () => {
  it('A guide started with tips off: it runs', () => {
    tipsSwitchedOff();
    act(() => tutorialSession.startGuide('first_shop'));

    expect(renderTour().result.current.currentStep?.title).toBe('A');
  });

  it('Leaving mid-guide: Not now puts it away, and starting it again resumes at the step reached', () => {
    act(() => tutorialSession.startGuide('first_shop'));
    const { result } = renderTour();
    act(() => result.current.advanceInPlace());
    act(() => result.current.pause());
    expect(result.current.currentStep).toBeNull();

    act(() => tutorialSession.startGuide('first_shop'));

    expect(result.current.currentStep?.title).toBe('B');
  });

  it('ends with its last step', () => {
    act(() => tutorialSession.startGuide('first_shop'));
    const { result } = renderTour();

    act(() => result.current.skipAll());

    expect([...sessionNow().startedGuides].includes('first_shop')).toBe(false);
  });
});

describe('useTutorialSequence — measurement', () => {
  const events = () => {
    const calls: [string, Record<string, unknown>?][] = jest.mocked(
      Telemetry.trackEvent,
    ).mock.calls;
    return calls.map(([name, props]) => [name, props?.via ?? props?.reason]);
  };

  beforeEach(() => jest.mocked(Telemetry.trackEvent).mockClear());

  it('sends a view, how each step ended, and the tour finished', () => {
    const { result } = renderTour();
    act(() => result.current.advanceInPlace());
    act(() => result.current.advance());

    expect(events()).toEqual([
      ['tour_step_viewed', undefined],
      ['tour_step_completed', 'next'],
      ['tour_step_viewed', undefined],
      ['tour_step_completed', 'target'],
      ['tour_completed', undefined],
    ]);
  });

  it('sends why a tour was left: Not now, or End tour', () => {
    const first = renderTour();
    act(() => first.result.current.pause());
    first.unmount();
    act(() => nextSession());
    const second = renderTour();
    act(() => second.result.current.skipAll());

    expect(events().filter(([name]) => name === 'tour_dismissed')).toEqual([
      ['tour_dismissed', 'not_now'],
      ['tour_dismissed', 'end'],
    ]);
  });
});

describe('useTutorialSequence — a step inside a sheet', () => {
  const inSheet: TutorialStep[] = [
    {
      featureId: 'first_shop_pick',
      title: 'Tap +',
      subtitle: 'or add manually',
      rectKey: 'none',
      presentation: 'inline',
      advanceOn: { event: 'list.itemAdded' },
    },
  ];

  it('shows with no target, and its own sheet does not pause it', () => {
    const { result } = renderTour({ sequence: inSheet, sheetOpen: true });

    expect(result.current.currentStep).toBeNull();
    expect(result.current.inlineStep?.title).toBe('Tap +');
    expect(result.current.activeRectKey).toBeNull();
  });

  it('continues on its action', () => {
    const { result } = renderTour({ sequence: inSheet });

    act(() => emitTutorialEvent('list.itemAdded'));

    expect(result.current.inlineStep).toBeNull();
    expect(hasFeatureHintBeenShown('first_shop_pick')).toBe(true);
  });
});

describe('useTutorialSequence — unprompted tips are rationed', () => {
  it('shows one unasked tour a session; a second waits for the next', () => {
    const shown = renderTour({ tourId: 'stock_pantry' });
    expect(shown.result.current.currentStep?.title).toBe('A');

    const other = renderTour({
      tourId: 'cook_from_pantry',
      sequence: [
        {
          featureId: 'recipe_tutorial_saved',
          title: 'C',
          subtitle: 'c',
          rectKey: 'a',
        },
      ],
    });
    expect(other.result.current.currentStep).toBeNull();

    act(() => nextSession());
    other.rerender({ sheetOpen: false });
    expect(other.result.current.currentStep?.title).toBe('C');
  });

  it('gives each account on the phone its own; signing back in keeps the one used', () => {
    const recipes: TutorialStep[] = [
      {
        featureId: 'recipe_tutorial_saved',
        title: 'C',
        subtitle: 'c',
        rectKey: 'a',
      },
    ];
    expect(
      renderTour({ tourId: 'stock_pantry' }).result.current.currentStep?.title,
    ).toBe('A');

    act(() => {
      seedDevice(signedIn('user-2'));
    });
    expect(
      renderTour({ tourId: 'cook_from_pantry', sequence: recipes }).result
        .current.currentStep?.title,
    ).toBe('C');

    signBackIn('user-1');
    expect(
      renderTour({ tourId: 'cook_from_pantry', sequence: recipes }).result
        .current.currentStep,
    ).toBeNull();
  });

  it('waits while a sheet is open', () => {
    const { result, rerender } = renderTour({ sheetOpen: true });
    expect(result.current.currentStep).toBeNull();

    rerender({ sheetOpen: false });
    expect(result.current.currentStep?.title).toBe('A');
  });

  it('shows nothing unasked in the session onboarding finished', () => {
    act(() => tutorialSession.noteOnboardingFinished());

    expect(renderTour().result.current.currentStep).toBeNull();
    expect(
      renderTour({ startedByUser: true }).result.current.currentStep?.title,
    ).toBe('A');
  });
});

describe('useTutorialSequence — tours met on another phone', () => {
  it('a tour finished there shows none of its steps here', () => {
    act(() => {
      seedDevice(
        signedIn('user-1', ['pantry_tutorial_add', 'pantry_tutorial_home']),
      );
    });

    expect(renderTour().result.current.currentStep).toBeNull();
  });

  it('a tour left there mid-way picks up here at the step reached', () => {
    act(() => {
      seedDevice(signedIn('user-1', ['pantry_tutorial_add']));
    });

    expect(renderTour().result.current.currentStep?.title).toBe('B');
  });
});

describe('useTutorialSequence — Replay tips', () => {
  /** A tour on screen, and App Settings' Replay tips. */
  const renderWithReplay = () =>
    renderHookOnDevice(() => ({
      tour: useTutorialSequence({
        steps,
        targetRects,
        canStart: true,
        isPaused: false,
        startDelay: 0,
        tourId: 'first_shop',
      }),
      replayTips: useReplayTips(),
    }));

  const replay = (replayTips: () => void) =>
    act(() => {
      tutorialSession.replay();
      replayTips();
    });

  it('a tour put away mid-way shows again from its first step', () => {
    const { result } = renderWithReplay();
    act(() => result.current.tour.advanceInPlace());
    act(() => result.current.tour.pause());
    expect(result.current.tour.currentStep).toBeNull();

    replay(result.current.replayTips);

    expect(result.current.tour.currentStep?.title).toBe('A');
  });

  it('a tour seen to the end shows again', () => {
    act(() => {
      seedDevice(
        signedIn('user-1', ['pantry_tutorial_add', 'pantry_tutorial_home']),
      );
    });
    const { result } = renderWithReplay();
    expect(result.current.tour.currentStep).toBeNull();

    replay(result.current.replayTips);

    expect(result.current.tour.currentStep?.title).toBe('A');
  });
});

describe('useTutorialSequence — the Show tutorials switch', () => {
  it('switched off mid-tour, the tour closes', () => {
    const { result, rerender } = renderTour();
    expect(result.current.currentStep?.title).toBe('A');

    tipsSwitchedOff();
    rerender({ sheetOpen: false });

    expect(result.current.currentStep).toBeNull();
  });

  it('a guide the user starts runs with tips off, over a sheet of its own', () => {
    tipsSwitchedOff();

    const { result } = renderTour({ startedByUser: true, sheetOpen: true });

    expect(result.current.currentStep?.title).toBe('A');
  });
});

describe('useTutorialSequence — a tour never stalls', () => {
  it('reports a target that never measured as it passes over it', () => {
    jest.useFakeTimers();
    renderTour({
      sequence: [{ ...steps[0]!, rectKey: 'gone' }, steps[1]!],
    });

    act(() => jest.advanceTimersByTime(1500));

    expect(Telemetry.trackEvent).toHaveBeenCalledWith(
      'tour_target_timeout',
      expect.objectContaining({ feature_id: 'pantry_tutorial_add' }),
    );
  });
});
