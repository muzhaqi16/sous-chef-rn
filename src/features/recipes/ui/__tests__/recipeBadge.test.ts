import { recipeBadge } from '../recipeBadge';

/** What the badge draws, as its icons and values, a muted total after "of". */
const drawn = (have: number, need: number) =>
  recipeBadge({ counts: { have, need, spoken: 'spoken' } })?.lines?.map(
    ({ icon, text, of, variant }) =>
      `${icon} ${of === undefined ? text : `${text} of ${of}`} ${variant}`,
  );

describe("a recipe's badge", () => {
  it.each([
    {
      name: 'little held',
      have: 1,
      need: 2,
      lines: ['checkmark-circle 1 of 3 success', 'cart-outline 2 warning'],
    },
    {
      name: 'everything held',
      have: 2,
      need: 0,
      lines: ['checkmark-circle 2/2 success'],
    },
    {
      name: 'nothing held',
      have: 0,
      need: 6,
      lines: ['checkmark-circle 0 of 6 neutral', 'cart-outline 6 warning'],
    },
  ])(
    'draws what is held out of all, then what is needed, with $name',
    ({ have, need, lines }) => {
      expect(drawn(have, need)).toEqual(lines);
    },
  );

  it('shows a mark where nothing is counted, a saved one in green', () => {
    expect(recipeBadge({ mark: { kind: 'saved', text: 'Saved' } })).toEqual({
      text: 'Saved',
      variant: 'success',
    });
    expect(recipeBadge({ mark: { kind: 'suggested', text: 'Idea' } })).toEqual({
      text: 'Idea',
    });
    expect(recipeBadge({})).toBeUndefined();
  });
});
