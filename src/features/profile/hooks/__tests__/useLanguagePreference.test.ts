import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import { alertService } from '#services/alertService';
import { useStore } from '#store';
import { isRecord } from '#utils/isRecord';
import { useLanguagePreference } from '../useLanguagePreference';

const saving = () =>
  new EdgeServer().answers(UpdateUserPreferencesDocument, {
    updateSettings: {
      __typename: 'UpdateSettingsPayload',
      userSettings: { __typename: 'UserSettings', id: 'settings-1' },
    },
  });

/** What the offline queue resolves a held write with: no payload, no error. */
const queueing = () =>
  new EdgeServer().answers(UpdateUserPreferencesDocument, {
    updateSettings: null,
  });

const refusing = () =>
  new EdgeServer().answers(UpdateUserPreferencesDocument, {
    updateSettings: {
      __typename: 'ValidationError',
      code: 'VALIDATION_FAILED',
      issues: [{ path: 'regional.language' }],
    },
  });

/** The language a request saves. */
const languageOf = (variables: Record<string, unknown>): unknown => {
  const { input } = variables;
  return isRecord(input) && isRecord(input.regional)
    ? input.regional.language
    : undefined;
};

const renderPreference = (server: EdgeServer) =>
  renderHookOnDevice(() => useLanguagePreference(), { link: server.link })
    .result;

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({ language: 'en' });
});

describe('useLanguagePreference', () => {
  it('switches the language at once and saves it to the account', async () => {
    const server = saving();
    const result = renderPreference(server);

    await act(async () => {
      const selected = result.current.selectLanguage('fr');
      expect(useStore.getState().language).toBe('fr');
      await selected;
    });

    expect(server.requestsFor(UpdateUserPreferencesDocument)).toEqual([
      { input: { regional: { language: 'fr' } } },
    ]);
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('keeps a change the queue holds', async () => {
    const result = renderPreference(queueing());

    await act(async () => {
      await result.current.selectLanguage('fr');
    });

    expect(useStore.getState().language).toBe('fr');
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('puts back a refused language and says so', async () => {
    const result = renderPreference(refusing());

    await act(async () => {
      await result.current.selectLanguage('fr');
    });

    expect(useStore.getState().language).toBe('en');
    expect(alertService.alert).toHaveBeenCalledTimes(1);
  });

  it('goes back to following the device when a first pick is refused', async () => {
    useStore.setState({ language: undefined });
    const result = renderPreference(refusing());

    await act(async () => {
      await result.current.selectLanguage('fr');
    });

    expect(useStore.getState().language).toBeUndefined();
  });

  it('leaves a later pick standing when an earlier one is refused', async () => {
    const server = new EdgeServer()
      .answersFrom(UpdateUserPreferencesDocument, variables =>
        languageOf(variables) === 'fr'
          ? {
              updateSettings: {
                __typename: 'ValidationError',
                code: 'VALIDATION_FAILED',
                issues: [{ path: 'regional.language' }],
              },
            }
          : { updateSettings: null },
      )
      .holds(UpdateUserPreferencesDocument, {
        when: variables => languageOf(variables) === 'fr',
      });
    const result = renderPreference(server);

    await act(async () => {
      const both = Promise.all([
        result.current.selectLanguage('fr'),
        result.current.selectLanguage('de'),
      ]);
      await server.release(UpdateUserPreferencesDocument);
      await both;
    });

    expect(useStore.getState().language).toBe('de');
  });
});
