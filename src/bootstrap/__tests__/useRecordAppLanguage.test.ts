import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { changeLanguage } from '#i18n';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import { useRecordAppLanguage } from '../useRecordAppLanguage';

const saving = () =>
  new EdgeServer().answers(UpdateUserPreferencesDocument, {
    updateSettings: {
      __typename: 'UpdateSettingsPayload',
      userSettings: { __typename: 'UserSettings', id: 'settings-1' },
    },
  });

/** The session, over an account whose settings record `locale`. */
const renderSession = (server: EdgeServer, language: string) =>
  renderHookOnDevice(() => useRecordAppLanguage(), {
    seed: [anAccount({ id: 'user-1', settings: { locale: language } })],
    link: server.link,
  });

/** The languages the session recorded, in order. */
const recorded = (server: EdgeServer) =>
  server
    .requestsFor(UpdateUserPreferencesDocument)
    .map(variables => variables.input);

afterEach(async () => {
  await act(() => changeLanguage('en'));
});

describe('useRecordAppLanguage', () => {
  it.each([
    ['it', 'en'],
    ['es-US', 'en-US'],
    ['zh-Hant-TW', 'en-TW'],
    ['es-US-u-ms-metric', 'en-US-u-ms-metric'],
  ])(
    "records the app's language on an account that holds %s as %s, its region kept",
    async (held, locale) => {
      const server = saving();
      renderSession(server, held);

      await server.receives(UpdateUserPreferencesDocument);

      expect(recorded(server)).toEqual([{ regional: { locale } }]);
    },
  );

  it("records the app's language as a tag whenever it changes", async () => {
    const server = saving();
    renderSession(server, 'en');

    await act(() => changeLanguage('es'));
    await server.receives(UpdateUserPreferencesDocument);

    expect(recorded(server)).toEqual([{ regional: { locale: 'es' } }]);
  });

  it("sends nothing while the account's tag names the app's language", async () => {
    const server = saving();
    renderSession(server, 'en-US');
    await act(async () => undefined);

    expect(recorded(server)).toEqual([]);
  });

  // Each device keeps its own language: the last one changed is recorded.
  it('leaves a language recorded from another device as it is', async () => {
    const server = saving();
    renderSession(server, 'en');

    await act(async () =>
      anAccount({ settings: { locale: 'it' }, mirrored: false }).land(),
    );

    expect(recorded(server)).toEqual([]);
  });
});
