import type { ApolloClient } from '@apollo/client';
import { createApolloClient } from '#apollo/client';
import { requireApolloClient } from '#apollo/clientRegistry';
import { createNativeWebSocketTransport } from '#native/webSocketTransport';

/** Builds the app's Apollo client, which registers itself; `startApp` calls it once. */
export const buildAppClient = (): ApolloClient =>
  createApolloClient({ webSocket: createNativeWebSocketTransport() });

/** The client the app started with. */
export const appClient = (): ApolloClient => requireApolloClient();
