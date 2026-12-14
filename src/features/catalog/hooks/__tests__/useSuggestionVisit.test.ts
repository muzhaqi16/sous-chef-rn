import { act, renderHook } from '@testing-library/react-native';
import { useSuggestionVisit } from '../useSuggestionVisit';

const visit = () =>
  renderHook(
    ({ fetching }: { fetching: boolean }) => useSuggestionVisit(fetching),
    { initialProps: { fetching: false } },
  );

const actedOn = (view: ReturnType<typeof visit>) => [
  ...view.result.current.actedOn,
];

describe('useSuggestionVisit', () => {
  it('leaves out what was taken, and lets a refused one back', () => {
    const view = visit();

    act(() => view.result.current.takeOut('milk'));
    expect(actedOn(view)).toEqual(['milk']);

    act(() => view.result.current.putBack('milk'));
    expect(actedOn(view)).toEqual([]);
  });

  it('keeps a write on its way out through any fetch', () => {
    const view = visit();
    act(() => view.result.current.takeOut('milk'));

    view.rerender({ fetching: true });
    view.rerender({ fetching: false });

    expect(actedOn(view)).toEqual(['milk']);
  });

  it('lets a settled one go once a fetch asked after it has answered', () => {
    const view = visit();
    act(() => view.result.current.takeOut('milk'));
    act(() => view.result.current.settle('milk'));

    view.rerender({ fetching: true });
    expect(actedOn(view)).toEqual(['milk']);
    view.rerender({ fetching: false });

    expect(actedOn(view)).toEqual([]);
  });

  it('keeps a settled one out through a fetch asked before it settled', () => {
    const view = visit();
    act(() => view.result.current.takeOut('milk'));
    view.rerender({ fetching: true });
    act(() => view.result.current.settle('milk'));

    view.rerender({ fetching: false });
    expect(actedOn(view)).toEqual(['milk']);

    view.rerender({ fetching: true });
    view.rerender({ fetching: false });
    expect(actedOn(view)).toEqual([]);
  });

  it('settles only a write still on its way', () => {
    const view = visit();

    act(() => view.result.current.settle('milk'));

    expect(actedOn(view)).toEqual([]);
  });
});
