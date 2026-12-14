import {
  visibleInAlert,
  visibleInCatalog,
  type LeftOut,
} from '#domain/visibleSuggestions';

const row = (itemId: string) => ({ id: `sug-${itemId}`, itemId });
const ids = (rows: readonly { itemId: string }[]) =>
  rows.map(({ itemId }) => itemId);

const leftOut = (
  notSuggested: string[] = [],
  actedOn: string[] = [],
): LeftOut => ({
  notSuggested: new Set(notSuggested),
  actedOn: new Set(actedOn),
});

const answer = [row('a'), row('b'), row('c'), row('d')];

describe('a catalog section', () => {
  it('shows the server answer in its order when nothing has changed', () => {
    expect(ids(visibleInCatalog(answer, leftOut()))).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
  });

  it('leaves out what the target holds or the person dismissed, and moves nothing else', () => {
    expect(ids(visibleInCatalog(answer, leftOut(['b', 'd'])))).toEqual([
      'a',
      'c',
    ]);
  });

  it('leaves out what the sheet acted on', () => {
    expect(ids(visibleInCatalog(answer, leftOut([], ['a'])))).toEqual([
      'b',
      'c',
      'd',
    ]);
  });

  it('puts a suggestion back at its place once its dismissal is gone', () => {
    const before = visibleInCatalog(answer, leftOut(['b']));
    const after = visibleInCatalog(answer, leftOut());

    expect(ids(before)).toEqual(['a', 'c', 'd']);
    expect(ids(after)).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('an alert section', () => {
  it('keeps an item the target holds, as the server does', () => {
    expect(ids(visibleInAlert(answer, leftOut(['a', 'b'])))).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
  });

  it('leaves out what the sheet acted on', () => {
    expect(ids(visibleInAlert(answer, leftOut([], ['c'])))).toEqual([
      'a',
      'b',
      'd',
    ]);
  });
});
