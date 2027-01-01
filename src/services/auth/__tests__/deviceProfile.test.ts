// What the app keeps for a person with no account, from the first tap to the
// last: it goes to an account they sign in to, or with a delete, and nothing
// else takes it.

jest.mock('#native/storage/keychain', () =>
  jest.requireActual('#/test-utils/memoryKeychain').memoryKeychainModule(),
);

import { act, renderHook, waitFor } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { providingClient } from '#/test-utils/builders/clientProvider';
import {
  deviceClient,
  deviceStore,
  relaunch,
} from '#/test-utils/builders/deviceClient';
import {
  aDeviceProfile,
  signedInFromThePhone,
} from '#/test-utils/builders/deviceProfile';
import { takingUploads } from '#/test-utils/builders/deviceUpload';
import { EdgeServer, type AnswerOf } from '#/test-utils/builders/edgeServer';
import type { Seed } from '#/test-utils/builders/seed';
import { aListLine, aShoppingList } from '#/test-utils/builders/shoppingList';
import { memoryKeychain } from '#/test-utils/memoryKeychain';
import { registerMobileSessionHost } from '#app/mobileSessionHost';
import { prepareRowsOnceOpen } from '#bootstrap/deviceProfileRows';
import { AccountRowDocument } from '#entities/account/account.generated';
import { useAccount, useUpdateSettings } from '#entities/account/accountData';
import { CreateShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { useShoppingList } from '#entities/shoppingList/shoppingListData';
import { ErrorCode, ErrorDisposition } from '#graphql/generated/schemaTypes';
import {
  LoginDocument,
  RegisterDocument,
} from '#operations/auth/auth.generated';
import {
  UpdateUserPreferencesDocument,
  UpdateUserProfileDocument,
} from '#operations/auth/user.generated';
import { useCreateShoppingList } from '#features/shoppingList/hooks/useCreateShoppingList';
import { useShoppingListsLite } from '#features/shoppingList/hooks/useShoppingListsLite';
import { usePendingMutationCount } from '#hooks/offline/usePendingMutationCount';
import { requirePlatform } from '#platform/install';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { authService } from '#services/authService';
import { Telemetry } from '#services/telemetry';
import { handleStoreRehydration, useStore } from '#store';
import {
  markDeviceProfileLeaving,
  recordSignUpOnPhone,
  storedDeviceProfile,
} from '#store/deviceProfile';
import { currentViewer } from '#store/sessionAccessors';
import type { DeepLinkAction } from '#store/slices/navigationSlice';
import {
  addPhoneData,
  finishDeviceUpload,
  finishLeavingDeviceProfile,
  leaveDeviceProfile,
  leavePhoneData,
  openWithoutAccount,
  phoneKeepsData,
  sendPhoneData,
  startWithoutAccount,
  takeBackPhoneData,
} from '../deviceProfile';
import { isRecord } from '#utils/isRecord';

registerMobileSessionHost();

const LIST_ID = 'list-1';
const CREDENTIALS = { email: 'ada@example.com', password: 'pw-12345' };

const aPhoneWithAList: readonly Seed[] = [
  aDeviceProfile({ id: 'device-1' }),
  aShoppingList({
    id: LIST_ID,
    name: 'Weekend',
    lines: [aListLine({ id: 'line-1', name: 'Milk' })],
  }),
];

const signedIn = (isEmailVerified = true): AnswerOf<typeof LoginDocument> => ({
  login: {
    __typename: 'AuthPayload',
    session: { accessToken: 'at', refreshToken: 'rt' },
    user: {
      __typename: 'User',
      id: 'user-1',
      email: CREDENTIALS.email,
      isEmailVerified,
      isOnboarded: isEmailVerified,
    },
  },
});

const heldLists = () => {
  const { result, unmount } = renderHook(useShoppingListsLite);
  const names = result.current.lists.map(({ name }) => name);
  // Its reader goes with it: no screen outlives the process a relaunch ends.
  unmount();
  return names;
};
const heldList = () =>
  renderHook(() => useShoppingList(LIST_ID)).result.current?.name ?? null;
const waitingChanges = () => renderHook(usePendingMutationCount).result.current;
const stage = () => useStore.getState().navigationState;
const eventsSent = () =>
  jest
    .mocked(Telemetry.trackEvent)
    .mock.calls.filter(([name]) => name.startsWith('device_profile_'));

/** The phone's region, as its locale names it. */
const inRegion = (locale: string) => {
  const own = Intl.DateTimeFormat.prototype.resolvedOptions;
  jest
    .spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
    .mockImplementation(function (this: Intl.DateTimeFormat) {
      return { ...own.call(this), locale };
    });
};

let server: EdgeServer;
let stopPreparing: () => void;

beforeEach(() => {
  jest.clearAllMocks();
  memoryKeychain.reset();
  useStore.setState({ userNavigationStates: {} });
  server = new EdgeServer();
  stopPreparing = prepareRowsOnceOpen();
});

afterEach(() => {
  stopPreparing();
  jest.restoreAllMocks();
});

describe('starting without an account', () => {
  it('opens onboarding for a person with the region’s currency and units', async () => {
    inRegion('en-GB');
    deviceClient({ server });

    await startWithoutAccount();

    expect(stage()).toBe('onboarding');
    const { account } = renderHook(useAccount).result.current;
    expect(account?.settings).toMatchObject({
      preferredCurrency: 'GBP',
      deviceUnitSystem: 'METRIC',
    });
    expect(server.received).toEqual([]);
  });

  it('keeps a change of currency on the phone', async () => {
    inRegion('en-US');
    const client = deviceClient({ server });
    await startWithoutAccount();
    const { result } = renderHook(
      () => ({ account: useAccount().account, ...useUpdateSettings() }),
      { wrapper: ({ children }) => providingClient(client, children) },
    );
    expect(result.current.account?.settings?.preferredCurrency).toBe('USD');

    await act(() =>
      result.current.updateSettings({ preferredCurrency: 'CAD' }),
    );

    expect(result.current.account?.settings?.preferredCurrency).toBe('CAD');
    await relaunch();
    expect(
      renderHook(useAccount).result.current.account?.settings
        ?.preferredCurrency,
    ).toBe('CAD');
    expect(server.received).toEqual([]);
  });

  it('is not offered where the phone’s store did not open', () => {
    deviceClient({ server, storeOpens: false });
    expect(phoneKeepsData()).toBe(false);
  });

  it('is offered where it did', () => {
    deviceClient({ server });
    expect(phoneKeepsData()).toBe(true);
  });

  it('goes back to the app for someone who has finished onboarding', () => {
    deviceClient({ seed: aPhoneWithAList, server });
    useStore.setState({ navigationState: 'auth' });

    openWithoutAccount();

    expect(stage()).toBe('main_app');
  });
});

describe('signing in from the phone', () => {
  const sentLists = () =>
    server
      .requestsFor(CreateShoppingListDocument)
      .map(({ input }) => (isRecord(input) ? input.id : undefined));

  it('takes the phone’s data to the account it signed up, then asks to verify its email', async () => {
    deviceClient({ seed: aPhoneWithAList, server: takingUploads(server) });
    server
      .answers(RegisterDocument, {
        register: {
          __typename: 'RegisterPayload',
          message: 'A verification link was sent.',
        },
      })
      .answers(LoginDocument, signedIn(false))
      .answers(AccountRowDocument, { me: { id: 'user-1' } });

    expect(await authService.register({ ...CREDENTIALS, name: 'Ada' })).toBe(
      'signedIn',
    );

    expect(stage()).toBe('device_upload');
    expect(useStore.getState().deviceUpload).toEqual({
      account: 'new',
      stage: 'sending',
    });
    expect(heldList()).toBe('Weekend');

    await sendPhoneData(jest.fn());

    expect(sentLists()).toEqual([LIST_ID]);
    expect(useStore.getState().deviceUpload?.stage).toBe('sent');
    expect(heldList()).toBe('Weekend');

    await finishDeviceUpload();

    expect(heldList()).toBeNull();
    expect(storedDeviceProfile()).toBeNull();
    expect(stage()).toBe('verification');
    expect(useStore.getState().user?.id).toBe('user-1');
    expect(eventsSent()).toEqual([
      ['device_profile_left', { to: 'uploaded', sent: 3, refused: 0 }],
    ]);
  });

  it('skips onboarding once the account holds that it was finished, whatever else it refused', async () => {
    deviceClient({
      seed: [
        aDeviceProfile({ id: 'device-1' }),
        anAccount({ id: 'device-1', profile: { firstName: 'Ada' } }),
        signedInFromThePhone(),
      ],
      server: takingUploads(server),
    });
    useStore.setState(state => ({
      user: state.user && { ...state.user, isOnboarded: false },
    }));
    server
      .answers(UpdateUserProfileDocument, {
        updateProfile: {
          __typename: 'ValidationError',
          code: 'VALIDATION_FAILED',
          disposition: 'FAIL',
        },
      })
      .answers(AccountRowDocument, { me: { id: 'user-1', isOnboarded: true } });

    await sendPhoneData(jest.fn());
    await finishDeviceUpload();

    expect(stage()).toBe('main_app');
  });

  it('asks an account it didn’t sign up before sending anything', async () => {
    deviceClient({ seed: aPhoneWithAList, server: takingUploads(server) });
    server.answers(LoginDocument, signedIn());

    expect(await authService.login(CREDENTIALS)).toBe(true);

    expect(stage()).toBe('device_upload');
    expect(useStore.getState().deviceUpload).toEqual({
      account: 'existing',
      stage: 'asking',
    });
    expect(sentLists()).toEqual([]);

    addPhoneData();
    await sendPhoneData(jest.fn());

    expect(sentLists()).toEqual([LIST_ID]);
    server.answers(AccountRowDocument, { me: { id: 'user-1' } });
    await finishDeviceUpload();
    // The list and its line: the account keeps its own settings.
    expect(eventsSent()).toEqual([
      ['device_profile_left', { to: 'uploaded', sent: 2, refused: 0 }],
    ]);
  });

  it('sends nothing and keeps it all while the phone’s store does not open, then sends it once it does', async () => {
    deviceClient({ seed: aPhoneWithAList, server: takingUploads(server) });
    server.answers(LoginDocument, signedIn());
    await authService.login(CREDENTIALS);
    addPhoneData();
    const failToOpen = () => {
      throw new Error('The store did not open');
    };
    jest
      .spyOn(requirePlatform('rowDatabase'), 'open')
      .mockImplementationOnce(failToOpen)
      .mockImplementationOnce(failToOpen);
    await relaunch();

    await expect(sendPhoneData(jest.fn())).rejects.toThrow();

    expect(useStore.getState().deviceUpload?.stage).toBe('sending');
    expect(storedDeviceProfile()?.upload?.stage).toBe('sending');
    expect(deviceStore().removed).toBe(0);
    expect(sentLists()).toEqual([]);

    await sendPhoneData(jest.fn());

    expect(sentLists()).toEqual([LIST_ID]);
    expect(useStore.getState().deviceUpload?.stage).toBe('sent');
  });

  it('keeps what an account left waiting apart from it, for that account to send once it holds the phone’s data', async () => {
    const client = deviceClient({
      seed: [anAccount({ id: 'user-1' })],
      server: takingUploads(server),
    });
    server.fails(
      CreateShoppingListDocument,
      new NetworkRequestError('Network request failed'),
      { times: 1 },
    );
    const { result } = renderHook(() => useCreateShoppingList('Not made'), {
      wrapper: ({ children }) => providingClient(client, children),
    });
    await act(async () => {
      await result.current.createShoppingList({ name: 'Left waiting' });
    });
    const [waiting] = sentLists();
    expect(waitingChanges()).toBe(1);
    await useStore.getState().endSession('refresh_rejected');

    await startWithoutAccount();
    act(() => aShoppingList({ id: LIST_ID, name: 'Weekend' }).land());
    await relaunch();

    expect(waitingChanges()).toBe(0);
    expect(heldLists()).toEqual(['Weekend']);

    server.answers(LoginDocument, signedIn()).answers(AccountRowDocument, {
      me: { id: 'user-1' },
    });
    await authService.login(CREDENTIALS);
    await relaunch();
    expect(heldLists()).toEqual(['Weekend']);
    const sentBefore = sentLists().length;
    addPhoneData();
    await sendPhoneData(jest.fn());
    expect(sentLists().slice(sentBefore)).toEqual([LIST_ID]);
    await finishDeviceUpload();

    await waitFor(() =>
      expect(sentLists().slice(sentBefore)).toEqual([LIST_ID, waiting]),
    );
  });

  it('denominates an account that chose no currency in the phone’s region once it holds the data', async () => {
    inRegion('en-GB');
    deviceClient({ seed: aPhoneWithAList, server: takingUploads(server) });
    server
      .answers(LoginDocument, signedIn())
      .answers(AccountRowDocument, { me: { id: 'user-1', settings: null } });
    await authService.login(CREDENTIALS);
    addPhoneData();
    await sendPhoneData(jest.fn());
    expect(server.requestsFor(UpdateUserPreferencesDocument)).toEqual([]);

    await finishDeviceUpload();
    await server.receives(UpdateUserPreferencesDocument);

    expect(server.requestsFor(UpdateUserPreferencesDocument)).toEqual([
      { input: { regional: { preferredCurrency: 'GBP' } } },
    ]);
  });

  it('asks again at the next launch while the question is unanswered', async () => {
    deviceClient({ seed: aPhoneWithAList, server: takingUploads(server) });
    server.answers(LoginDocument, signedIn());
    await authService.login(CREDENTIALS);

    await relaunch();
    useStore.setState({ deviceUpload: null });
    handleStoreRehydration(useStore.getState(), undefined);

    expect(useStore.getState().deviceUpload).toEqual({
      account: 'existing',
      stage: 'asking',
    });
    expect(heldList()).toBe('Weekend');
    expect(sentLists()).toEqual([]);
  });

  it('goes back to the phone’s person when the session ends before any of it is sent', async () => {
    deviceClient({ seed: aPhoneWithAList, server: takingUploads(server) });
    server.answers(LoginDocument, signedIn());
    await authService.login(CREDENTIALS);

    await useStore.getState().endSession('refresh_rejected');

    expect(currentViewer()?.id).toBe('device-1');
    expect(stage()).toBe('auth');
    openWithoutAccount();
    expect(stage()).toBe('main_app');
    expect(heldList()).toBe('Weekend');
  });

  it('keeps an upload cut short for its account, or sends it all as a copy once the person has gone on without one', async () => {
    deviceClient({ seed: aPhoneWithAList, server: takingUploads(server) });
    server
      .answers(LoginDocument, signedIn())
      .holds(CreateShoppingListDocument, { times: 1 });
    await authService.login(CREDENTIALS);
    addPhoneData();
    const cutShort = sendPhoneData(jest.fn()).catch(String);
    await server.receives(CreateShoppingListDocument);
    await useStore.getState().endSession('refresh_rejected');

    // No one changes the rows meanwhile, a relaunch later either.
    expect(currentViewer()).toBeNull();
    await relaunch();
    handleStoreRehydration(useStore.getState(), undefined);
    expect(currentViewer()).toBeNull();
    expect(heldList()).toBe('Weekend');

    act(takeBackPhoneData);
    expect(currentViewer()?.id).toBe('device-1');
    expect(stage()).toBe('main_app');
    act(() => aShoppingList({ id: 'list-2', name: 'Party' }).land());

    await authService.login(CREDENTIALS);
    expect(useStore.getState().deviceUpload).toEqual({
      account: 'existing',
      stage: 'asking',
    });
    addPhoneData();
    await sendPhoneData(jest.fn());
    await server.release();
    expect(await cutShort).toContain('The upload stopped');
    expect(useStore.getState().deviceUpload?.stage).toBe('sent');

    const lists = server
      .requestsFor(CreateShoppingListDocument)
      .map(({ input }) => (isRecord(input) ? input : {}));
    expect(lists.map(({ name }) => name).sort()).toEqual([
      'Party',
      'Weekend',
      'Weekend',
    ]);
    expect(new Set(sentLists()).size).toBe(3);
    expect(sentLists()).not.toContain('list-2');
  });

  it('asks the account it signed up before a copy, once that account holds part of it', async () => {
    deviceClient({ seed: aPhoneWithAList, server: takingUploads(server) });
    server.answers(LoginDocument, signedIn());
    recordSignUpOnPhone('user-1');
    await authService.login(CREDENTIALS);
    expect(useStore.getState().deviceUpload?.stage).toBe('sending');
    await sendPhoneData(jest.fn());
    await useStore.getState().endSession('refresh_rejected');
    act(takeBackPhoneData);

    await authService.login(CREDENTIALS);

    expect(useStore.getState().deviceUpload).toEqual({
      account: 'existing',
      stage: 'asking',
    });
  });

  it('deletes the phone’s data when the person leaves it out of the account', async () => {
    deviceClient({ seed: aPhoneWithAList, server: takingUploads(server) });
    server
      .answers(LoginDocument, signedIn())
      .answers(AccountRowDocument, { me: { id: 'user-1' } });
    await authService.login(CREDENTIALS);

    await leavePhoneData();

    expect(heldList()).toBeNull();
    expect(storedDeviceProfile()).toBeNull();
    expect(sentLists()).toEqual([]);
    expect(useStore.getState().user?.id).toBe('user-1');
    expect(stage()).toBe('main_app');
    expect(eventsSent()).toEqual([['device_profile_left', { to: 'account' }]]);
  });

  it('signs a person with no data of the phone’s in as before', async () => {
    deviceClient({ seed: [], server });
    server.answers(LoginDocument, signedIn());

    expect(await authService.login(CREDENTIALS)).toBe(true);

    expect(useStore.getState().deviceUpload).toBeNull();
    expect(stage()).toBe('biometric_setup');
  });

  it('keeps it when the sign-in is refused', async () => {
    deviceClient({ seed: aPhoneWithAList, server });
    server.answers(LoginDocument, {
      login: {
        __typename: 'AuthenticationError',
        code: ErrorCode.AuthCredentialsInvalid,
        disposition: ErrorDisposition.Fail,
        message: 'Refused',
      },
    });

    expect(await authService.login(CREDENTIALS)).toBe(false);

    expect(heldList()).toBe('Weekend');
    expect(storedDeviceProfile()?.leaving).toBeUndefined();
    expect(eventsSent()).toEqual([]);
  });

  it('still opens a join link followed before it', async () => {
    deviceClient({ seed: aPhoneWithAList, server });
    server.answers(LoginDocument, signedIn());
    const link: DeepLinkAction = {
      type: 'join_link',
      code: 'join-1',
      timestamp: Date.now(),
    };
    act(() => {
      useStore.setState({ pendingDeepLinkAction: link });
    });

    await authService.login(CREDENTIALS);

    expect(useStore.getState().pendingDeepLinkAction).toEqual(link);
  });
});

describe('deleting the data on the phone', () => {
  it('empties it and forgets its person', async () => {
    deviceClient({ seed: aPhoneWithAList, server });

    await leaveDeviceProfile('deleted');

    expect(heldList()).toBeNull();
    expect(storedDeviceProfile()).toBeNull();
    expect(currentViewer()).toBeNull();
    expect(eventsSent()).toEqual([['device_profile_left', { to: 'deleted' }]]);
  });

  it('is finished by the next launch when the app is killed half-way', async () => {
    deviceClient({ seed: aPhoneWithAList, server });
    markDeviceProfileLeaving('deleted');

    await relaunch();
    await finishLeavingDeviceProfile();

    expect(heldList()).toBeNull();
    expect(storedDeviceProfile()).toBeNull();
    expect(currentViewer()).toBeNull();
  });

  it('leaves a phone someone can start on again, with nothing of before', async () => {
    deviceClient({ seed: aPhoneWithAList, server });
    await leaveDeviceProfile('deleted');

    await startWithoutAccount();

    expect(stage()).toBe('onboarding');
    expect(storedDeviceProfile()?.profile.id).not.toBe('device-1');
    expect(renderHook(useAccount).result.current.account).not.toBeNull();
    expect(heldList()).toBeNull();
    expect(
      eventsSent().filter(([name]) => name === 'device_profile_started'),
    ).toEqual([['device_profile_started']]);
  });
});
