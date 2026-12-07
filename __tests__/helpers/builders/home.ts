/** The homes the person is in, in the app's terms. */
import { useStore } from '#store';
import { holdHomes } from '../fixtures/homeRows';
import type { Seed } from './seed';

export interface HomeSeed {
  id: string;
  name?: string;
  /** Its pantries, the first its default. */
  pantries?: readonly string[];
}

type StoreState = ReturnType<typeof useStore.getState>;

let before: Pick<StoreState, 'selectedHomeId' | 'isHomeSelectionReady'> | null =
  null;

/**
 * A home the signed-in person (`anAccount({ id: 'user-1' })`) owns, held whole
 * and selected; the selection goes after the test.
 */
export const aHome = ({
  id,
  name = 'Home',
  pantries = [],
}: HomeSeed): Seed => ({
  land() {
    const { selectedHomeId, isHomeSelectionReady } = useStore.getState();
    before ??= { selectedHomeId, isHomeSelectionReady };
    holdHomes([{ id, name, pantries }]);
    useStore.setState({ selectedHomeId: id, isHomeSelectionReady: true });
  },
});

afterEach(() => {
  if (!before) return;
  useStore.setState(before);
  before = null;
});
