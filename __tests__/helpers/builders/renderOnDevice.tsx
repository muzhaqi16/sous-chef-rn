import React, { type ReactElement, type ReactNode } from 'react';
import {
  ApolloClient,
  ApolloLink,
  type OperationVariables,
  type TypedDocumentNode,
} from '@apollo/client';
import type { Unmasked } from '@apollo/client/masking';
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
import { completeAnswer, type MockPart } from '../apolloMockProvider';
import { attachReplicaForSeeds } from '../listRowSeed';
import { operationLog } from '../operationLog';
import { seedDevice, type Seed } from './seed';

/** A request that reached the server. */
export interface Received {
  operation: string;
  variables: Record<string, unknown>;
}

/**
 * The API at the network's edge. It receives every request and answers only
 * what a test states (`answers`), so the device shows each other write as it
 * made it; a test asserts what the server received.
 */
export class EdgeServer {
  readonly received: Received[] = [];

  private readonly log = operationLog();

  private readonly stated = new Map<string, unknown>();

  readonly link = ApolloLink.from([
    this.log.link,
    new ApolloLink(
      operation =>
        new Observable(observer => {
          const name = operation.operationName ?? '';
          this.received.push({
            operation: name,
            variables: operation.variables,
          });
          if (!this.stated.has(name)) return;
          observer.next({
            data: completeAnswer(
              operation.query,
              operation.variables,
              this.stated.get(name),
            ),
          });
          observer.complete();
        }),
    ),
  ]);

  /** Answers every request for `document` with `data`, completed from the SDL. */
  answers<TData, TVariables extends OperationVariables>(
    document: TypedDocumentNode<TData, TVariables>,
    data: MockPart<Unmasked<TData>>,
  ): this {
    this.stated.set(operationNameOf(document), data);
    return this;
  }

  /** Waits, inside `act`, until `document` has been received `nth` times. */
  async receives(document: DocumentNode, nth = 1): Promise<void> {
    await act(async () => {
      await this.log.requested(document, nth);
    });
  }

  /**
   * Resolves once `document` has been sent `nth` times. Await it outside
   * `act`: a request a render sends, as a debounced term's, waits for `act`.
   */
  requested(document: DocumentNode, nth = 1): Promise<void> {
    return this.log.requested(document, nth);
  }

  /** Waits, inside `act`, for `document`'s `nth` answer to render. */
  async answered(document: DocumentNode, nth = 1): Promise<void> {
    await act(async () => {
      await this.log.answered(document, nth);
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
