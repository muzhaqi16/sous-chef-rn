/**
 * A subscription cancelled mid-dial, on a socket the server acks and closes at
 * once (1001 from an API instance shutting down), must not leave the close as an
 * unhandled rejection. graphql-ws handles it from 6.5.0; 6.2.1 leaked the raw
 * `CloseEvent`, which reached Loki as "Unhandled Promise Rejection".
 */

// The REAL library, not the module mock the other wsLink tests rely on.
jest.unmock('graphql-ws');

import { createClient } from 'graphql-ws';

class FakeSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static last: FakeSocket | undefined;

  readyState = FakeSocket.CONNECTING;
  onopen: ((event: object) => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: object) => void) | null = null;
  onerror: ((event: object) => void) | null = null;

  constructor() {
    FakeSocket.last = this;
  }

  send() {}

  close() {
    this.readyState = FakeSocket.CLOSING;
  }

  open() {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.({});
  }

  ackThenGoAway() {
    this.onmessage?.({ data: JSON.stringify({ type: 'connection_ack' }) });
    this.readyState = FakeSocket.CLOSED;
    this.onclose?.({ code: 1001, reason: 'Going away', wasClean: true });
  }
}

// A turn of the event loop: Node reports an unhandled rejection once the
// microtasks queued before it have run.
const nextTurn = () =>
  new Promise<void>(resolve => {
    setImmediate(resolve);
  });

it('leaves no unhandled rejection when a cancelled dial is acked and closed', async () => {
  const unhandled: unknown[] = [];
  const record = (reason: unknown) => {
    unhandled.push(reason);
  };
  process.on('unhandledRejection', record);

  const client = createClient({
    url: 'ws://fake/graphql',
    webSocketImpl: FakeSocket,
    lazy: true,
    retryAttempts: 0,
  });
  const stop = client.subscribe(
    { query: 'subscription { ping }' },
    { next: () => {}, error: () => {}, complete: () => {} },
  );
  await nextTurn();
  FakeSocket.last?.open();
  await nextTurn();
  stop();
  FakeSocket.last?.ackThenGoAway();
  await nextTurn();

  process.off('unhandledRejection', record);
  expect(unhandled).toEqual([]);
});
