import { holdsSomethingNew } from '../useStockCheckEntry';

const stacks = (...ids: string[]) => ids.map(id => ({ id }));

describe('Not now on the stock check entry', () => {
  it('shows the entry until Not now puts the stacks away', () => {
    expect(holdsSomethingNew(stacks('milk', 'eggs'), [])).toBe(true);
    expect(holdsSomethingNew(stacks('milk', 'eggs'), ['milk', 'eggs'])).toBe(
      false,
    );
  });

  it('brings it back when a stack joins the check', () => {
    expect(
      holdsSomethingNew(stacks('milk', 'eggs', 'bread'), ['milk', 'eggs']),
    ).toBe(true);
  });

  it('keeps it away while the check only shrinks', () => {
    expect(holdsSomethingNew(stacks('milk'), ['milk', 'eggs'])).toBe(false);
  });
});
