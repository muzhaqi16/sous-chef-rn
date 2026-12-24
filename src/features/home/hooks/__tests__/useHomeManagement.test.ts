import { act } from '@testing-library/react-native';
import type { DocumentNode } from 'graphql';
import { CreatePantryDocument } from '#entities/pantryItem/pantryWrites.generated';
import {
  CreateHomeDocument,
  JoinHomeByCodeDocument,
} from '#operations/home/home.generated';
import { MarkHomeAsDefaultDocument } from '#operations/home/userSettings.generated';
import { alertService } from '#services/alertService';
import { useStore } from '#store';
import { isRecord } from '#utils/isRecord';
import { anAccount } from '#/test-utils/builders/account';
import { aHome, noHomes } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useHomeManagement } from '../useHomeManagement';

/**
 * Creates what it is asked to under the id the client minted, which keeps
 * the create idempotent, and joins home-joined.
 */
const server = () =>
  new EdgeServer()
    .answersFrom(CreateHomeDocument, ({ input }) => ({
      createHome: {
        __typename: 'CreateHomePayload',
        home: { id: isRecord(input) ? String(input.id) : '' },
      },
    }))
    .answersFrom(CreatePantryDocument, ({ input }) => ({
      createPantry: {
        __typename: 'CreatePantryPayload',
        pantry: { id: isRecord(input) ? String(input.id) : '' },
      },
    }))
    .answers(JoinHomeByCodeDocument, {
      joinHomeByCode: {
        __typename: 'JoinHomeByCodePayload',
        membership: { id: 'membership-1', home: { id: 'home-joined' } },
      },
    });

/** The id the client minted for the first `document` it sent. */
const mintedId = (edge: EdgeServer, document: DocumentNode) => {
  const [sent] = edge.requestsFor(document).map(({ input }) => input);
  return isRecord(sent) && typeof sent.id === 'string' ? sent.id : '';
};

/** A person with no homes at all. */
const withNoHome = (edge: EdgeServer) =>
  renderHookOnDevice(() => useHomeManagement(), {
    seed: [anAccount({ id: 'user-1' }), noHomes],
    link: edge.link,
  }).result;

beforeEach(() => {
  jest.mocked(alertService.alert).mockClear();
  useStore.setState({ selectedHomeId: null, selectedPantryId: null });
});

it('lists the homes the device holds, the account default among them', () => {
  const homes = renderHookOnDevice(() => useHomeManagement(), {
    seed: [
      anAccount({ id: 'user-1', defaultHomeId: 'home-1' }),
      aHome({
        id: 'home-1',
        name: 'Home 1',
        pantries: ['pantry-1'],
        members: [{ userId: 'user-2', name: 'Sam' }],
      }),
    ],
  }).result;

  expect(homes.current.homes).toEqual([
    expect.objectContaining({ id: 'home-1', name: 'Home 1', isDefault: true }),
  ]);
  expect(homes.current.remoteDefaultHomeId).toBe('home-1');
  expect(homes.current.stats).toEqual({
    totalHomes: 1,
    totalMembers: 2,
    totalPantries: 1,
  });
});

// `createHome` and `joinHomeByCode` make a first home the account default on
// the server, so neither sends `MarkHomeAsDefault`.
describe('a first home becomes the selection', () => {
  it('when created, with its own pantry, without MarkHomeAsDefault or an alert', async () => {
    const edge = server();
    const homes = withNoHome(edge);

    await act(() => homes.current.createHome('First Home'));

    expect(useStore.getState()).toMatchObject({
      selectedHomeId: mintedId(edge, CreateHomeDocument),
      selectedPantryId: mintedId(edge, CreatePantryDocument),
    });
    expect(edge.requestsFor(MarkHomeAsDefaultDocument)).toEqual([]);
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('when joined, without MarkHomeAsDefault', async () => {
    const edge = server();
    const homes = withNoHome(edge);

    await act(() => homes.current.joinHomeByCode('ABC123'));

    expect(useStore.getState().selectedHomeId).toBe('home-joined');
    expect(edge.requestsFor(MarkHomeAsDefaultDocument)).toEqual([]);
  });
});
