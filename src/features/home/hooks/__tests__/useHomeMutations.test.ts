import type { DocumentNode } from 'graphql';
import { act } from '@testing-library/react-native';
import { CreatePantryDocument } from '#entities/pantryItem/pantryWrites.generated';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { translateIn } from '#i18n';
import { CreateHomeDocument } from '#operations/home/home.generated';
import { alertService } from '#services/alertService';
import { isRecord } from '#utils/isRecord';
import { anAccount } from '#/test-utils/builders/account';
import { noHomes } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useHomeMutations } from '../useHomeMutations';

const t = translateIn('home');

/** A server that creates what it is asked to, under the ids the device mints. */
const creating = () =>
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
    }));

/** The id each request for `document` was sent under, oldest first. */
const sentIds = (server: EdgeServer, document: DocumentNode) =>
  server
    .requestsFor(document)
    .map(({ input }) => (isRecord(input) ? input.id : undefined));

/** The person with no home yet, signed in under a verified email unless said. */
const withNoHome = (server: EdgeServer, { isEmailVerified = true } = {}) =>
  renderHookOnDevice(
    () => useHomeMutations({ setSelectedPantryId: jest.fn() }),
    {
      seed: [anAccount({ id: 'user-1', isEmailVerified }), noHomes],
      link: server.link,
    },
  );

describe('creating a home', () => {
  beforeEach(() => jest.mocked(alertService.alert).mockClear());

  it('sends it under the id it mints, opening its join code and asking for no pantry', async () => {
    const server = creating();
    const { result } = withNoHome(server);

    await act(() => result.current.createHome('My Home'));

    expect(server.requestsFor(CreateHomeDocument)).toEqual([
      {
        input: expect.objectContaining({
          id: expect.any(String),
          name: 'My Home',
          isJoinLinkEnabled: true,
          shouldCreateDefaultPantry: false,
        }),
      },
    ]);
  });

  it.each([
    [
      'as asked',
      { isEmailVerified: true },
      { name: 'Test', isJoinLinkEnabled: false },
    ],
    ['for an unverified email', { isEmailVerified: false }, 'Test'],
  ])('opens no join code %s', async (_, account, home) => {
    const server = creating();
    const { result } = withNoHome(server, account);

    await act(() => result.current.createHome(home));

    expect(server.requestsFor(CreateHomeDocument)).toEqual([
      {
        input: expect.objectContaining({
          name: 'Test',
          isJoinLinkEnabled: false,
        }),
      },
    ]);
  });

  it('mints it a default pantry, since the create asks for none', async () => {
    const server = creating();
    const { result } = withNoHome(server);

    await act(() => result.current.createHome('My Home'));

    const [homeId] = sentIds(server, CreateHomeDocument);
    expect(homeId).toEqual(expect.any(String));
    expect(server.requestsFor(CreatePantryDocument)).toEqual([
      {
        input: expect.objectContaining({
          homeId,
          name: t('onBoarding.defaultPantryName'),
          isDefault: true,
        }),
      },
    ]);
  });

  it('stays creating until the default pantry has settled', async () => {
    // The submit control reads `creating`; a second tap while the pantry is
    // on its way would create a second home.
    const server = creating().holds(CreatePantryDocument);
    const { result } = withNoHome(server);

    let settled = false;
    let created: Promise<boolean> = Promise.resolve(false);
    act(() => {
      created = result.current.createHome('My Home');
      void created.then(() => {
        settled = true;
      });
    });
    await server.receives(CreatePantryDocument);

    expect(settled).toBe(false);
    expect(result.current.creating).toBe(true);

    await server.release(CreatePantryDocument);
    await act(() => created);

    expect(settled).toBe(true);
    expect(result.current.creating).toBe(false);
  });

  it('keeps the home when its pantry is refused, and says so in its own words', async () => {
    const server = creating().answers(CreatePantryDocument, {
      createPantry: {
        __typename: 'ForbiddenError',
        code: ErrorCode.Forbidden,
        message: 'Pantries are capped on this plan',
      },
    });
    const { result } = withNoHome(server);

    let created: boolean | undefined;
    await act(async () => {
      created = await result.current.createHome('My Home');
    });

    expect(created).toBe(true);
    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(alertService.alert).toHaveBeenCalledWith(
      expect.any(String),
      t('errors.codes.forbidden'),
    );
  });
});
