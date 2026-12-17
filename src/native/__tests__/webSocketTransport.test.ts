import { LaunchArguments } from 'react-native-launch-arguments';
import { changeLanguage, getResolvedLanguage } from '#i18n';
import { requirePlatform } from '#platform/install';
import { anAccount } from '#/test-utils/builders/account';
import { listensForPokes } from '#/test-utils/builders/feed';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';

jest.mock('react-native-launch-arguments', () => ({
  LaunchArguments: { value: jest.fn(() => ({})) },
}));

type Dialled = { url: string; options?: { headers: Record<string, string> } };
const dialled: Dialled[] = [];

class RecordingWebSocket {
  constructor(
    url: string,
    _protocols?: string | string[],
    options?: { headers: Record<string, string> },
  ) {
    dialled.push({ url, options });
  }
}

const realWebSocket = global.WebSocket;
const startingLanguage = getResolvedLanguage();
// The build's client key, as the host's environment carries it.
const environment = requirePlatform('environment');
beforeAll(() => {
  Object.assign(global, { WebSocket: RecordingWebSocket });
  environment.API_KEY = 'client-key';
});
afterAll(async () => {
  Object.assign(global, { WebSocket: realWebSocket });
  delete environment.API_KEY;
  await changeLanguage(startingLanguage);
});

// Loaded once the runtime's WebSocket records, as the module reads it on load.
const transport = () =>
  (require('../webSocketTransport') as typeof import('../webSocketTransport'))
    .createNativeWebSocketTransport;

/** Dials once through the transport, as graphql-ws constructs its socket. */
const dialsThrough = () => {
  const { webSocketImpl } = transport()();
  const Impl = webSocketImpl as new (url: string) => unknown;
  return new Impl('wss://api.test/graphql');
};

describe('createNativeWebSocketTransport', () => {
  it('sends the client key and the language on the upgrade request', async () => {
    await changeLanguage('es');

    const socket = dialsThrough();

    expect(socket).toBeInstanceOf(RecordingWebSocket);
    expect(dialled.at(-1)).toEqual({
      url: 'wss://api.test/graphql',
      options: {
        headers: { 'x-api-key': 'client-key', 'accept-language': 'es' },
      },
    });
  });

  // Events carry names in the socket's language, which only a dial sets.
  it('re-dials on a language switch, and only on a real one', async () => {
    await changeLanguage('es');
    const server = new EdgeServer();
    renderHookOnDevice(() => undefined, {
      link: server.link,
      seed: [anAccount({ id: 'user-1' })],
      feed: true,
    });
    await listensForPokes(server);
    dialsThrough();

    await changeLanguage('es');
    expect(server.sockets()).toEqual([expect.objectContaining({ open: true })]);

    await changeLanguage('it');
    await listensForPokes(server, 2);
    expect(server.sockets()).toEqual([
      expect.objectContaining({ open: false }),
      expect.objectContaining({ open: true }),
    ]);
  });

  it('pings every 5 minutes under Detox, and leaves the default otherwise', () => {
    expect(transport()().keepAliveMs).toBeUndefined();

    jest
      .mocked(LaunchArguments.value)
      .mockReturnValueOnce({ detoxDisableBackgroundServices: 'true' });

    expect(transport()().keepAliveMs).toBe(300_000);
  });
});
