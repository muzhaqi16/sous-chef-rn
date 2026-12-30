'use no memo';

import React from 'react';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import {
  aPantry,
  aPantryItem,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { usePantryItemMutations } from '#features/pantry/hooks/mutations/usePantryItemMutations';
import { useRowPantry } from '#features/pantry/offline/useRowPantry';
import { translateIn } from '#i18n';

import {
  PantrySortDirection,
  PantrySortOption,
} from '#features/pantry/domain/pantrySort';
import { kitTestIDs } from '#components/testIDs';
import {
  OverlayBackdropProvider,
  useBackdropClaim,
} from '#components/providers/OverlayBackdropProvider';

import { pantryTestIDs } from '#features/pantry/testIDs';
import type { PantryContentProps } from '../pantryDisplay/types';
import { sortOptionLabelKey } from '../PantrySortModal';
import { PantryContent } from '../PantryContent';
import { addPackage, EMPTY_SCAN_LIST } from '#features/pantry/domain/scanList';
import { changeScanList } from '#features/pantry/store/scanListStore';
import { useStore } from '#store/index';
import { pullToRefresh } from '#/test-utils/pullToRefresh';

const t = translateIn('pantry');

/** A sheet's claim on the backdrop, as every sheet makes it. */
function Sheet({ open }: { open: boolean }) {
  useBackdropClaim(open);
  return null;
}

const props = (over: Partial<PantryContentProps> = {}): PantryContentProps => ({
  pantryId: 'p1',
  items: [],
  locationFilter: 'all',
  onLocationFilterChange: jest.fn(),
  locationCounts: { all: 0 },
  searchQuery: '',
  onSearchChange: jest.fn(),
  onItemPress: jest.fn(),
  ...over,
});

interface ContentProps {
  over: Partial<PantryContentProps>;
  /** The held stacks the screen hands over, by id; all of them unless said. */
  shown?: readonly string[];
  sheetOpen: boolean;
}

/** The content as the pantry tab mounts it, under the app's backdrop. */
function Content({ over, shown, sheetOpen }: ContentProps) {
  const { data } = useRowPantry({
    pantryId: 'p1',
    filters: null,
    today: '2026-12-01',
    offline: false,
  });
  const held = data?.items ?? [];
  const items = shown ? held.filter(({ id }) => shown.includes(id)) : held;
  return (
    <OverlayBackdropProvider>
      <Sheet open={sheetOpen} />
      <PantryContent {...props({ items, ...over })} />
    </OverlayBackdropProvider>
  );
}

/** The content with the pantry's own delete, as the screen wires it. */
function DeletingContent() {
  const { removeItem } = usePantryItemMutations({ pantryId: 'p1' });
  const onItemDelete = (id: string) => {
    removeItem(id).catch(() => undefined);
  };
  return <Content over={{ onItemDelete }} sheetOpen={false} />;
}

function renderContent(
  over: Partial<PantryContentProps> = {},
  stacks: readonly PantryItemSeed[] = [],
) {
  const ui = (
    next: Partial<PantryContentProps>,
    sheetOpen = false,
    shown?: readonly string[],
  ) => (
    <Content over={{ ...over, ...next }} shown={shown} sheetOpen={sheetOpen} />
  );
  const view = renderOnDevice(ui({}), {
    seed: [aPantry({ id: 'p1', items: stacks })],
  });
  return {
    /** The same content with props the screen has since changed. */
    update: (
      next: Partial<PantryContentProps>,
      sheetOpen = false,
      shown?: readonly string[],
    ) => {
      view.rerender(ui(next, sheetOpen, shown));
    },
  };
}

const MILK = [aPantryItem({ id: 'i1', name: 'Milk' })];

const shownNames = () =>
  screen
    .queryAllByText(/^(Milk|Rice|Beans|Apples)$/)
    .map(node => node.props.children);

const skeletonShown = () =>
  screen.queryByTestId(pantryTestIDs.listSkeletonOverlay) !== null ||
  screen.queryByTestId(pantryTestIDs.loading) !== null;

const tab = (id: string) =>
  screen.getByTestId(kitTestIDs.filterTab(pantryTestIDs.locationTabPrefix, id));

describe('waiting on rows', () => {
  // Offline-first: the stats survive a cold read whose rows have not arrived.
  it('holds skeletons while the stats say rows are coming', () => {
    const { update } = renderContent({ locationCounts: { all: 1 } }, MILK);

    update({ loading: true, items: [] });

    expect(skeletonShown()).toBe(true);
    expect(screen.queryByTestId(pantryTestIDs.emptyState)).toBeNull();
  });

  it('draws one skeleton, the overlay, while it is up', () => {
    const { update } = renderContent({ locationCounts: { all: 1 } }, MILK);

    update({ loading: true, items: [] });

    expect(screen.getByTestId(pantryTestIDs.listSkeletonOverlay)).toBeTruthy();
    expect(screen.queryByTestId(pantryTestIDs.loading)).toBeNull();
  });

  it('settles on the empty state once the read lands, whatever stale stats say', () => {
    const { update } = renderContent({ locationCounts: { all: 1 } }, MILK);

    update({ loading: false, items: [] });

    expect(skeletonShown()).toBe(false);
    expect(screen.getByTestId(pantryTestIDs.emptyState)).toBeTruthy();
  });

  it('says a search found nothing rather than waiting on rows', () => {
    const { update } = renderContent({ locationCounts: { all: 1 } }, MILK);

    update({ loading: true, items: [], searchQuery: 'zzz' });

    expect(skeletonShown()).toBe(false);
    expect(screen.getByTestId(pantryTestIDs.emptyState)).toBeTruthy();
  });
});

describe('the order of the rows', () => {
  const unsorted = [
    aPantryItem({ id: 'i1', name: 'Rice' }),
    aPantryItem({ id: 'i2', name: 'Beans' }),
    aPantryItem({ id: 'i3', name: 'Apples' }),
  ];
  const byName = {
    sortOption: PantrySortOption.NAME,
    sortDirection: PantrySortDirection.ASC,
  };

  it('sorts the loaded rows itself', () => {
    renderContent(byName, unsorted);

    expect(shownNames()).toEqual(['Apples', 'Beans', 'Rice']);
  });

  it('names the sort on the sort button', () => {
    renderContent(byName, unsorted);

    expect(
      screen.getByLabelText(
        t('pantryScreen.sortedBy', {
          field: t(sortOptionLabelKey(PantrySortOption.NAME)),
        }),
      ),
    ).toBeTruthy();
  });
});

// A tab arrives from its data hook with its own rows, never the tab it left,
// so the list shows what it is handed.
describe('switching what the list shows', () => {
  const counts = { all: 1, fridge: 1, freezer: 0, pantry: 0 };

  it('shows a tab it holds rows for at once, never a skeleton over them', () => {
    const { update } = renderContent({ locationCounts: counts }, MILK);

    fireEvent.press(tab('fridge'));
    update({ locationFilter: 'fridge' });

    expect(shownNames()).toEqual(['Milk']);
    expect(screen.queryByTestId(pantryTestIDs.loading)).toBeNull();
  });

  it('holds skeletons for a tab whose rows are still coming', () => {
    const { update } = renderContent({ locationCounts: counts }, MILK);

    fireEvent.press(tab('fridge'));
    update({ locationFilter: 'fridge', loading: true, items: [] });

    expect(skeletonShown()).toBe(true);
    expect(shownNames()).toEqual([]);
  });
});

// Each write behind a sheet would re-render every mounted row unseen.
describe('rows behind a sheet', () => {
  const twoRows = [
    aPantryItem({ id: 'i1', name: 'Milk' }),
    aPantryItem({ id: 'i2', name: 'Rice' }),
  ];

  it('hold still while a sheet covers them, and catch up once it closes', () => {
    const { update } = renderContent({}, twoRows);

    update({}, true);
    update({}, true, ['i1']);
    expect(shownNames()).toEqual(['Milk', 'Rice']);

    update({}, false, ['i1']);
    expect(shownNames()).toEqual(['Milk']);

    update({}, true, ['i1']);
    expect(shownNames()).toEqual(['Milk']);
  });

  it('are the pantry’s a sheet chose as soon as it is chosen', () => {
    const { update } = renderContent({}, twoRows);

    update({}, true);
    update({}, true, ['i1']);
    expect(shownNames()).toEqual(['Milk', 'Rice']);

    update({ pantryId: 'p2' }, true, ['i2']);
    expect(shownNames()).toEqual(['Rice']);

    update({ pantryId: 'p2' }, true, ['i1', 'i2']);
    expect(shownNames()).toEqual(['Rice']);
  });
});

describe('the chrome', () => {
  it("shows each tab's count", () => {
    renderContent({ locationCounts: { all: 3, fridge: 2 } }, MILK);

    expect(screen.getByText('3')).toBeTruthy();
  });

  it.each([
    ['fridge', 'Fridge'],
    ['freezer', 'Freezer'],
    ['pantry', 'Dry pantry'],
  ])('names the %s tab as the pickers name it: %s', (id, name) => {
    renderContent({}, MILK);

    expect(within(tab(id)).getByText(name)).toBeTruthy();
  });

  // A failed read holds no rows: its zeros are unknown, not counts.
  it('counts nothing on the tabs when the read failed', () => {
    renderContent({
      locationCounts: { all: 3, fridge: 2 },
      itemsFailure: { state: 'error', onRetry: jest.fn() },
    });

    expect(screen.queryByText('3')).toBeNull();
  });

  it('offers adding a location after the locations', () => {
    const onAddLocation = jest.fn();
    renderContent({ onAddLocation }, MILK);

    fireEvent.press(
      screen.getByTestId(
        kitTestIDs.filterTabAction(pantryTestIDs.locationTabPrefix),
      ),
    );

    expect(onAddLocation).toHaveBeenCalledTimes(1);
  });

  it('refreshes on a pull', async () => {
    const onRefresh = jest.fn();
    renderContent({ onRefresh }, MILK);

    await pullToRefresh(screen.getByTestId(pantryTestIDs.list));

    expect(onRefresh).toHaveBeenCalledTimes(1);
  });
});

describe('packages scanned and not saved', () => {
  const counts = { all: 1, fridge: 1 };
  const card = () => screen.queryByTestId(pantryTestIDs.unsavedScansEntry);
  const scannedFor = (pantryId: string) =>
    changeScanList(pantryId, list =>
      addPackage(list, { value: '051500255162', format: 'ean-13' }, 'row-1'),
    );
  beforeEach(() => {
    useStore.setState({ selectedPantryId: 'p1' });
  });
  afterEach(() => {
    changeScanList('p1', () => EMPTY_SCAN_LIST);
    changeScanList('p2', () => EMPTY_SCAN_LIST);
    useStore.setState({ selectedPantryId: null });
  });

  it('head the whole pantry they were scanned for, never a narrowed list', () => {
    scannedFor('p1');
    const { update } = renderContent({ locationCounts: counts }, MILK);
    expect(card()).toBeVisible();
    expect(
      screen.getByText(t('pantryScreen.unsavedScans', { count: 1 })),
    ).toBeVisible();

    update({ locationFilter: 'fridge' });
    expect(card()).toBeNull();
    update({ searchQuery: 'mil' });
    expect(card()).toBeNull();
  });

  it('stay out of another pantry', () => {
    scannedFor('p2');
    renderContent({ locationCounts: counts }, MILK);

    expect(card()).toBeNull();
  });
});

// A slide still running, as when its cell is recycled or the screen leaves.
const { withTiming } = jest.requireMock<{
  withTiming: jest.Mock<unknown, [unknown, unknown, unknown]>;
}>('react-native-reanimated');

describe('the rows', () => {
  const finishes = withTiming.getMockImplementation();
  afterEach(() => {
    withTiming.mockImplementation(finishes);
  });

  it('draws a deleted stack as it was until its row has slid away', () => {
    const slides: Array<(finished: boolean) => void> = [];
    withTiming.mockImplementation((toValue, _config, finish) => {
      if (typeof finish === 'function') slides.push(finish as never);
      return toValue;
    });
    renderOnDevice(<DeletingContent />, {
      seed: [aPantry({ id: 'p1', items: MILK })],
    });
    let node = screen.getByText('Milk').parent;
    while (node && !node.props.accessibilityActions) node = node.parent;
    if (!node) throw new Error('the row offers no actions');

    fireEvent(node, 'accessibilityAction', {
      nativeEvent: { actionName: 'delete' },
    });

    expect(screen.getByText('Milk')).toBeTruthy();
    act(() => {
      for (const finish of slides.splice(0)) finish(true);
    });
    expect(screen.queryByText('Milk')).toBeNull();
  });

  it('deletes a stack at the tap, while its row slides away', () => {
    withTiming.mockImplementation(toValue => toValue);
    const onItemDelete = jest.fn();
    renderContent({ onItemDelete }, MILK);
    let node = screen.getByText('Milk').parent;
    while (node && !node.props.accessibilityActions) node = node.parent;
    if (!node) throw new Error('the row offers no actions');

    fireEvent(node, 'accessibilityAction', {
      nativeEvent: { actionName: 'delete' },
    });

    expect(onItemDelete).toHaveBeenCalledWith('i1');
    expect(screen.getByText('Milk')).toBeTruthy();
  });
});
