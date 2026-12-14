import { act } from '@testing-library/react-native';
import type { HomeListing } from '#entities/home/domain/home';
import { useDefaultHomeSyncStore } from '#features/home/store/useDefaultHomeSyncStore';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { MarkHomeAsDefaultDocument } from '#operations/home/userSettings.generated';
import { alertService } from '#services/alertService';
import { errorService } from '#services/errorService';
import { useStore } from '#store';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useHomeSelection } from '../useHomeSelection';

jest.mock('#services/errorService');

/** A home as the homes list hands it over; `pantries` the first its default. */
const aListing = (
  id: string,
  pantries: readonly string[] = [],
): HomeListing => ({
  id,
  name: `Home ${id}`,
  isDefault: false,
  myMembership: null,
  pantries: pantries.map((pantryId, index) => ({
    id: pantryId,
    homeId: id,
    name: 'Pantry',
    isDefault: index === 0,
  })),
  pantriesComplete: true,
  memberCount: 1,
});

const HOMES = [
  aListing('home-1', ['pantry-1', 'pantry-2']),
  aListing('home-2', ['pantry-3']),
];

/** Puts the selection where a test starts it. */
const selected = (homeId: string | null, pantryId: string | null = null) =>
  useStore.setState({
    selectedHomeId: homeId,
    selectedPantryId: pantryId,
    isHomeSelectionReady: true,
  });

/** The selection as the store holds it. */
const selection = () => {
  const { selectedHomeId, selectedPantryId, isHomeSelectionReady } =
    useStore.getState();
  return { selectedHomeId, selectedPantryId, isHomeSelectionReady };
};

/** The server making a home the default, naming `pantryId` its default pantry. */
const marking = (pantryId: string | null = null) =>
  new EdgeServer().answers(MarkHomeAsDefaultDocument, {
    markHomeAsDefault: {
      __typename: 'MarkHomeAsDefaultPayload',
      defaultPantry: pantryId ? { id: pantryId } : null,
    },
  });

/** `setDefaultHome(homeId)` over `homes`, answered by `server`; what it resolved. */
async function setDefault(
  server: EdgeServer,
  homeId: string,
  { homes = HOMES, remoteDefaultHomeId = null as string | null } = {},
) {
  const { result } = renderHookOnDevice(
    () => useHomeSelection({ homes, remoteDefaultHomeId }),
    { link: server.link },
  );
  let success: boolean | undefined;
  await act(async () => {
    success = await result.current.setDefaultHome(homeId);
  });
  return success;
}

beforeEach(() => {
  jest.clearAllMocks();
  selected(null);
  useDefaultHomeSyncStore.getState().clearPending();
});

describe('making a home the default', () => {
  it('sends nothing when it already is, here and on the server', async () => {
    selected('home-1');
    const server = marking();

    const success = await setDefault(server, 'home-1', {
      remoteDefaultHomeId: 'home-1',
    });

    expect(success).toBe(true);
    expect(server.requestsFor(MarkHomeAsDefaultDocument)).toEqual([]);
  });

  it('still sends when the home is default only because this device wrote it', async () => {
    // Without the pending marker, a queued-then-dropped write leaves the
    // retry skipping as already done.
    selected('home-1');
    useDefaultHomeSyncStore.getState().markPending('home-1');
    const server = marking();

    await setDefault(server, 'home-1', { remoteDefaultHomeId: 'home-1' });

    expect(server.requestsFor(MarkHomeAsDefaultDocument)).toEqual([
      { input: { id: 'home-1' } },
    ]);
  });

  it('says a blank home id is invalid', async () => {
    const success = await setDefault(marking(), '');

    expect(success).toBe(false);
    expect(alertService.alert).toHaveBeenCalledWith('Error', 'Invalid home ID');
  });

  // The list is a hint, not an authority: a home created or joined a moment
  // ago may not be in it yet.
  it('sends a home missing from the list, and selects the pantry the server names', async () => {
    const server = marking('pantry-9');

    const success = await setDefault(server, 'brand-new-home');

    expect(success).toBe(true);
    expect(server.requestsFor(MarkHomeAsDefaultDocument)).toEqual([
      { input: { id: 'brand-new-home' } },
    ]);
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(selection()).toEqual({
      selectedHomeId: 'brand-new-home',
      selectedPantryId: 'pantry-9',
      isHomeSelectionReady: true,
    });
  });

  it('switches to the home and its default pantry, closing the pantry read while it does', async () => {
    selected('home-1', 'pantry-1');
    const server = marking();
    const readiness: boolean[] = [];
    const stop = useStore.subscribe(state => {
      readiness.push(state.isHomeSelectionReady);
    });

    const success = await setDefault(server, 'home-2', {
      remoteDefaultHomeId: 'home-1',
    });
    stop();

    expect(success).toBe(true);
    expect(readiness).toContain(false);
    expect(selection()).toEqual({
      selectedHomeId: 'home-2',
      selectedPantryId: 'pantry-3',
      isHomeSelectionReady: true,
    });
  });

  // Local-first: offline, the write is queued, not refused, and replays on
  // reconnect, so the choice stands and the pantry moves with the home.
  it('keeps the switch when the write is queued', async () => {
    selected('home-1', 'pantry-1');
    const server = new EdgeServer().answers(MarkHomeAsDefaultDocument, {
      markHomeAsDefault: null,
    });

    const success = await setDefault(server, 'home-2');

    expect(success).toBe(true);
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(selection()).toEqual({
      selectedHomeId: 'home-2',
      selectedPantryId: 'pantry-3',
      isHomeSelectionReady: true,
    });
  });

  it('switches back when the write fails', async () => {
    selected('home-1', 'pantry-1');
    const server = new EdgeServer().fails(
      MarkHomeAsDefaultDocument,
      new Error('Network error'),
    );

    const success = await setDefault(server, 'home-2');

    expect(success).toBe(false);
    expect(selection()).toEqual({
      selectedHomeId: 'home-1',
      selectedPantryId: 'pantry-1',
      isHomeSelectionReady: true,
    });
  });

  it('switches back and says why, in its own words, when the server refuses', async () => {
    selected('home-1', 'pantry-1');
    const server = new EdgeServer().answers(MarkHomeAsDefaultDocument, {
      markHomeAsDefault: {
        __typename: 'NotFoundError',
        code: ErrorCode.NotFound,
        message: 'Home not found',
      },
    });

    const success = await setDefault(server, 'home-2');

    expect(success).toBe(false);
    expect(selection()).toMatchObject({
      selectedHomeId: 'home-1',
      selectedPantryId: 'pantry-1',
    });
    // Its code selects the copy, never its message.
    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(alertService.alert).toHaveBeenCalledWith(
      'Not Found',
      expect.any(String),
    );
    expect(alertService.alert).not.toHaveBeenCalledWith(
      expect.anything(),
      'Home not found',
    );
    // Reported too: `markAsDefault`'s fire-and-forget callers present nothing.
    expect(errorService.reportError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ operation: expect.any(String) }),
    );
  });
});
