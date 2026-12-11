import { createElement, type ReactElement } from 'react';
import type { ApolloClient } from '@apollo/client';
import { ApolloProvider } from '@apollo/client/react';

/** `ui` as a host's root provides it: under the app's client (`deviceClient`). */
export const providingClient = (
  client: ApolloClient,
  ui: ReactElement,
): ReactElement => createElement(ApolloProvider, { client, children: ui });
