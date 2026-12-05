import { renderHook } from '@testing-library/react-native';
import { feedEngine } from '#apollo/feed/feedEngine';
import type { ReachChange } from '#apollo/feed/types';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { toastService } from '#services/toastService';
import { useReachAnnouncements } from '../useReachAnnouncements';

const LIST = { id: 'list-1', kind: SyncScopeKind.ShoppingList };
const HOME = { id: 'home-1', kind: SyncScopeKind.Home };
const PANTRY = { id: 'pantry-1', kind: SyncScopeKind.Pantry };

/** Mounts the listener and hands it what one announced read reported. */
function announce(change: ReachChange): void {
  let listener: ((change: ReachChange) => void) | undefined;
  jest.spyOn(feedEngine, 'onReachChanged').mockImplementation(given => {
    listener = given;
    return () => undefined;
  });
  renderHook(() => useReachAnnouncements());
  listener?.(change);
}

const toasted = () => jest.mocked(toastService.info).mock.calls.map(([m]) => m);

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('useReachAnnouncements', () => {
  it('says the person was added to a shopping list', () => {
    announce({ gained: [LIST], dropped: [] });

    expect(toasted()).toEqual(['You were added to a shopping list']);
  });

  it('says a home is no longer shared, naming no one who acted', () => {
    announce({ gained: [], dropped: [HOME] });

    expect(toasted()).toEqual(['A home is no longer shared with you']);
  });

  it('says it once for several lists', () => {
    announce({ gained: [], dropped: [LIST, { ...LIST, id: 'list-2' }] });

    expect(toasted()).toEqual(['A shopping list is no longer shared with you']);
  });

  // A home's pantries come and go with it.
  it('says nothing of a pantry', () => {
    announce({ gained: [PANTRY], dropped: [] });

    expect(toasted()).toEqual([]);
  });
});
