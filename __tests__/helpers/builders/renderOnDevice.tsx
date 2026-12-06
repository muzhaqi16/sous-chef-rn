import React, { type ReactElement, type ReactNode } from 'react';
import { ApolloClient, ApolloLink } from '@apollo/client';
import { ApolloProvider } from '@apollo/client/react';
import {
  act,
  render,
  renderHook,
  type RenderOptions,
} from '@testing-library/react-native';
import type { DocumentNode } from 'graphql';
import { Observable } from 'rxjs';
import { makeCache } from '#apollo/cache';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { attachReplicaForSeeds } from '../listRowSeed';
import { operationLog } from '../operationLog';
import { seedDevice, type Seed } from './seed';

/** A request that reached the server. */
export interface Received {
  operation: string;
  variables: Record<string, unknown>;
}

/**
 * The API at the network's edge. It receives every request and answers none,
 * so the device shows each write as it made it; a test asserts what the server
 * received.
 */
export class EdgeServer {
  readonly received: Received[] = [];

  private readonly log = operationLog();

  readonly link = ApolloLink.from([
    this.log.link,
    new ApolloLink(
      operation =>
        new Observable(() => {
          this.received.push({
            operation: operation.operationName ?? '',
            variables: operation.variables,
          });
        }),
    ),
  ]);

  /** Waits, inside `act`, until `document` has been received `nth` times. */
  async receives(document: DocumentNode, nth = 1): Promise<void> {
    await act(async () => {
      await this.log.requested(document, nth);
    });
  }

  /** The variables of each request for `document`, oldest first. */
  requestsFor(document: DocumentNode): Record<string, unknown>[] {
    const name = operationNameOf(document);
    return this.received
      .filter(request => request.operation === name)
      .map(request => request.variables);
  }
}

interface DeviceOptions extends Omit<RenderOptions, 'wrapper'> {
  /** What the device holds before the render. */
  seed?: readonly Seed[];
  /** Where requests go: an `EdgeServer`'s link, or another fake's. */
  link?: ApolloLink;
}

/** The device's providers over `link`, its replica holding `seed`. */
function deviceWrapper(seed: readonly Seed[], link: ApolloLink) {
  seedDevice(...seed);
  const cache = makeCache();
  attachReplicaForSeeds(cache);
  const client = new ApolloClient({
    cache,
    dataMasking: true,
    defaultOptions: APOLLO_DEFAULT_OPTIONS,
    link,
  });
  return ({ children }: { children: ReactNode }) => (
    <ApolloProvider client={client}>{children}</ApolloProvider>
  );
}

/**
 * `render` on a device: the in-memory replica holds the seeds, and the client
 * sends to the link given (by default, a server that answers nothing). No
 * operation is mocked; what renders reads what the device holds.
 */
export function renderOnDevice(
  ui: ReactElement,
  { seed = [], link = new EdgeServer().link, ...options }: DeviceOptions = {},
) {
  return render(ui, { ...options, wrapper: deviceWrapper(seed, link) });
}

/** `renderHook` on a device, as `renderOnDevice` renders a component. */
export function renderHookOnDevice<T>(
  hook: () => T,
  {
    seed = [],
    link = new EdgeServer().link,
  }: Omit<DeviceOptions, keyof RenderOptions> = {},
) {
  return renderHook(hook, { wrapper: deviceWrapper(seed, link) });
}
