import { pantryMatch } from '../recipeCoverage';

describe('pantryMatch', () => {
  it.each([
    {
      name: 'half held, six short',
      evidence: { usesHeld: true, missingIngredientCount: 6 },
      match: { kind: 'shortfall', missing: 6 },
    },
    {
      name: 'little held, two short',
      evidence: { usesHeld: true, missingIngredientCount: 2 },
      match: { kind: 'shortfall', missing: 2 },
    },
    {
      name: 'every counted ingredient held, in amounts nobody compared',
      evidence: { usesHeld: true, missingIngredientCount: 0 },
      match: { kind: 'trackedOnHand' },
    },
    {
      name: 'held ingredients with no word on what is missing',
      evidence: { usesHeld: true, missingIngredientCount: null },
      match: { kind: 'needsChecking' },
    },
    {
      name: 'others needed that nobody looked for in the pantry',
      evidence: {
        usesHeld: true,
        missingIngredientCount: null,
        otherIngredientCount: 4,
      },
      match: { kind: 'needsOthers', others: 4 },
    },
    {
      name: 'no others needed besides the held ones it was looked up by',
      evidence: {
        usesHeld: true,
        missingIngredientCount: null,
        otherIngredientCount: 0,
      },
      match: { kind: 'trackedOnHand' },
    },
    {
      name: 'nothing held, with a count to buy',
      evidence: { usesHeld: false, missingIngredientCount: 2 },
      match: { kind: 'idea', missing: 2 },
    },
    {
      name: 'nothing held and nothing counted, as a recipe of basics alone',
      evidence: { usesHeld: false, missingIngredientCount: 0 },
      match: { kind: 'idea', missing: 0 },
    },
  ])('reads $name as $match.kind', ({ evidence, match }) => {
    expect(pantryMatch(evidence)).toEqual(match);
  });
});
