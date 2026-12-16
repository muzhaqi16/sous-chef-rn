/**
 * A host that adds no start-up steps starts the same core: in node, with every
 * React Native package unloadable, start-up completes, a sign-in asks for the
 * person's rows and opens the signed-in subscriptions, and a sign-out closes them.
 */
import { act, createElement } from 'react';
import { ApolloLink } from '@apollo/client';
import { getMainDefinition } from '@apollo/client/utilities';
import { OperationTypeNode } from 'graphql';
import { Observable } from 'rxjs';
import { CoreSubscriptionProvider } from '#bootstrap/CoreSubscriptionProvider';
import { startCore } from '#bootstrap/startCore';
import { useCoreLifecycle } from '#bootstrap/useCoreLifecycle';
import { requirePlatform } from '#platform/install';
import { authService } from '#services/authService';
import { useStore } from '#store';
import { deviceClient } from '#/test-utils/builders/deviceClient';
import { renderInNode } from './renderInNode';

/** Subscriptions the server holds open, by operation name. */
const open: string[] = [];
/** Every query the server was asked, by operation name. */
const asked: string[] = [];

// Answers nothing: a query stays in flight, a subscription stays open until
// the client lets it go.
const server = {
  link: new ApolloLink(
    operation =>
      new Observable(() => {
        const definition = getMainDefinition(operation.query);
        const isSubscription =
          'operation' in definition &&
          definition.operation === OperationTypeNode.SUBSCRIPTION;
        if (isSubscription) open.push(operation.operationName ?? '');
        else asked.push(operation.operationName ?? '');
        return () => {
          if (!isSubscription) return;
          open.splice(open.indexOf(operation.operationName ?? ''), 1);
        };
      }),
  ),
};

/** An access token the refresh scheduler can read, expiring in an hour. */
const ACCESS_TOKEN = [
  'e30',
  Buffer.from(
    JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }),
  ).toString('base64url'),
  'signature',
].join('.');

function CoreRoot() {
  useCoreLifecycle();
  return null;
}

it('starts, asks for the rows and opens subscriptions on sign-in, and closes them on sign-out', async () => {
  const client = deviceClient({ server });
  startCore({ client });
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });

  await renderInNode(
    createElement(CoreSubscriptionProvider, {
      children: createElement(CoreRoot),
    }),
    client,
  );
  await act(async () => {
    await jest.advanceTimersByTimeAsync(10);
  });

  // Start-up ran: the device has its identity.
  expect(useStore.getState().isHydrated).toBe(true);
  await expect(requirePlatform('secureStore').loadDeviceId()).resolves.toEqual(
    expect.objectContaining({ status: 'ok' }),
  );

  await act(async () => {
    useStore.getState().setAuth(
      {
        id: 'user-1',
        email: 'chef@example.com',
        isEmailVerified: true,
        isOnboarded: true,
      },
      ACCESS_TOKEN,
      'refresh-token',
    );
  });
  // The feed asks for the person's scopes as the session starts: no timer ran.
  expect(asked).toContain('FeedScopes');

  // Subscriptions open with the session.
  await act(async () => {
    await jest.advanceTimersByTimeAsync(10);
  });

  expect(open).toContain('FeedPokes');

  await act(async () => {
    await authService.logout();
    await jest.advanceTimersByTimeAsync(10);
  });

  expect(open).toEqual([]);
  jest.useRealTimers();
});
