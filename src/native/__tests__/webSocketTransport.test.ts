import { LaunchArguments } from 'react-native-launch-arguments';
import { requirePlatform } from '#platform/install';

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
// The build's client key, as the host's environment carries it.
const environment = requirePlatform('environment');
beforeAll(() => {
  Object.assign(global, { WebSocket: RecordingWebSocket });
  environment.API_KEY = 'client-key';
});
afterAll(() => {
  Object.assign(global, { WebSocket: realWebSocket });
  delete environment.API_KEY;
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
  it('sends the client key on the upgrade request', () => {
    const socket = dialsThrough();

    expect(socket).toBeInstanceOf(RecordingWebSocket);
    expect(dialled.at(-1)).toEqual({
      url: 'wss://api.test/graphql',
      options: { headers: { 'x-api-key': 'client-key' } },
    });
  });

  it('pings every 5 minutes under Detox, and leaves the default otherwise', () => {
    expect(transport()().keepAliveMs).toBeUndefined();

    jest
      .mocked(LaunchArguments.value)
      .mockReturnValueOnce({ detoxDisableBackgroundServices: 'true' });

    expect(transport()().keepAliveMs).toBe(300_000);
  });
});
