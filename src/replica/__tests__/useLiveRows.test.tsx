import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { HOME_TABLE } from '#entities/home/homeRows.generated';
import { useRowHome } from '#features/home/offline/useRowHome';
import { heldReplicaWrites } from '../heldReplica';
import { useRow } from '../useRow';

const HOME = 'home-1';

/** A home held before an app update added columns the feed has not read yet. */
const aHomeMissingColumns: Seed = {
  land() {
    heldReplicaWrites()?.applyServer({
      rows: [
        {
          table: HOME_TABLE.name,
          row: {
            __typename: HOME_TABLE.typename,
            id: HOME,
            version: 1,
            name: 'Flat',
          },
        },
      ],
    });
  },
};

const useWholeReadFirst = () => {
  const whole = useRow(HOME_TABLE, HOME);
  const { home } = useRowHome(HOME);
  return { whole, home };
};

const useHomeReadFirst = () => {
  const { home } = useRowHome(HOME);
  const whole = useRow(HOME_TABLE, HOME);
  return { whole, home };
};

it.each([
  ['the whole-row read', useWholeReadFirst],
  ["the home's read", useHomeReadFirst],
])(
  'gives each reader of one row its own read when %s comes first',
  (_first, readers) => {
    const { result } = renderHookOnDevice(readers, {
      seed: [aHomeMissingColumns],
    });

    expect(result.current.whole).toBeNull();
    expect(result.current.home).toMatchObject({ id: HOME, name: 'Flat' });
  },
);
