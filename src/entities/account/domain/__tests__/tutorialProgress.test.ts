import {
  GETTING_STARTED_HIDDEN,
  GETTING_STARTED_RETIRED,
  RECIPE_OPENED,
  hintKey,
  replayChange,
  stepKey,
} from '../tutorialProgress';

describe('replayChange', () => {
  it('brings back every hint and a hidden card, and clears the unasked clock', () => {
    const keys = new Set([
      hintKey('first_shop'),
      hintKey('pantry_swipe'),
      GETTING_STARTED_HIDDEN,
      stepKey('stock'),
      RECIPE_OPENED,
    ]);

    expect(replayChange(keys)).toEqual({
      remove: [
        hintKey('first_shop'),
        hintKey('pantry_swipe'),
        GETTING_STARTED_HIDDEN,
      ],
      lastUnpromptedAt: null,
    });
  });

  it('leaves a card whose every item is done put away', () => {
    const keys = new Set([GETTING_STARTED_HIDDEN, GETTING_STARTED_RETIRED]);

    expect(replayChange(keys).remove).toEqual([]);
  });
});
