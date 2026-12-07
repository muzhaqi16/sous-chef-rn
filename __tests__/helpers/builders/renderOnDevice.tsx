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
import type { DocumentNode, GraphQLFormattedError } from 'graphql';
import { Observable } from 'rxjs';
import { makeCache } from '#apollo/cache';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import { operationNameOf } from '#apollo/utils/documentOperation';
import type { FeatureFlag } from '#config/featureFlags';
import { overrideBuildFlags } from '#hooks/settings/useFeatureFlag';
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
 * How the server refuses a request. An `Error` is the transport failing
 * (offline, a timeout): a local-first write then stays queued, as on a
 * device. GraphQL errors answer `{ data: null, errors }`, as a top-level
 * refusal (`extensions.code`, e.g. `VERSION_CONFLICT`) does.
 */
export type Refusal =
  | Error
  | GraphQLFormattedError
  | readonly GraphQLFormattedError[];

/**
 * Which requests a rule applies to: those whose variables `when` accepts
 * (every one, unset), for its first `times` matches (unset, it stands).
 */
export interface Matching {
  when?: (variables: OperationVariables) => boolean;
  times?: number;
}

interface Rule<T> {
  value: T;
  when: (variables: OperationVariables) => boolean;
  left: number;
}

const ruleOf = <T,>(
  value: T,
  { when = () => true, times = Infinity }: Matching,
): Rule<T> => ({ value, when, left: times });

/** The oldest rule matching these variables, which this request spends. */
function take<T>(
  rules: Rule<T>[] | undefined,
  variables: OperationVariables,
): T | undefined {
  const rule = rules?.find(
    candidate => candidate.left > 0 && candidate.when(variables),
  );
  if (!rule) return undefined;
  rule.left -= 1;
  return rule.value;
}

/**
 * What a test states the server answers `TDocument` with, for one answer
 * shared across cases: its data, any field it leaves out completed from the
 * SDL, as `answers` takes it.
 */
export type AnswerOf<TDocument> = TDocument extends TypedDocumentNode<
  infer TData,
  never
>
  ? MockPart<Unmasked<TData>>
  : never;

/**
 * An answer built from the request's variables. Conditional, so the document
 * resolves it before the callback is checked and its `__typename`s stay
 * literal; a plain function type there widens them to `string`.
 */
type AnswerFrom<TData> = TData extends unknown
  ? (variables: OperationVariables) => MockPart<Unmasked<TData>>
  : never;

/**
 * The API at the network's edge. It receives every request and answers only
 * what a test states (`answers`), so the device shows each other write as it
 * made it; a test asserts what the server received. A request can also be
 * refused (`fails`) or held until released (`holds`, `release`): the oldest
 * matching rule decides, one with `times` is spent after that many requests,
 * one without stands. A held or refused request is still `received`, and a
 * refusal counts as its answer for `answered`.
 */
export class EdgeServer {
  readonly received: Received[] = [];

  /** The requests it refused, oldest first. */
  readonly failed: Received[] = [];

  private readonly log = operationLog();

  private readonly stated = new Map<
    string,
    (variables: OperationVariables) => unknown
  >();

  private readonly refusals = new Map<
    string,
    Rule<Error | readonly GraphQLFormattedError[]>[]
  >();

  private readonly holding = new Map<string, Rule<true>[]>();

  private readonly waiting: Array<{ name: string; send: () => void }> = [];

  readonly link = ApolloLink.from([
    this.log.link,
    new ApolloLink(
      operation =>
        new Observable(observer => {
          const name = operation.operationName ?? '';
          const request = { operation: name, variables: operation.variables };
          this.received.push(request);
          const send = () => {
            const refusal = take(this.refusals.get(name), operation.variables);
            if (refusal instanceof Error) {
              this.failed.push(request);
              observer.error(refusal);
              return;
            }
            if (refusal) {
              this.failed.push(request);
              observer.next({ data: null, errors: refusal });
              observer.complete();
              return;
            }
            const answer = this.stated.get(name);
            if (!answer) return;
            observer.next({
              data: completeAnswer(
                operation.query,
                operation.variables,
                answer(operation.variables),
              ),
            });
            observer.complete();
          };
          if (take(this.holding.get(name), operation.variables)) {
            this.waiting.push({ name, send });
          } else {
            send();
          }
        }),
    ),
  ]);

  /**
   * Answers every request for `document` with `data`, completed from the SDL,
   * replacing what it answered before.
   */
  answers<TData, TVariables extends OperationVariables>(
    document: TypedDocumentNode<TData, TVariables>,
    data: MockPart<Unmasked<TData>>,
  ): this {
    this.stated.set(operationNameOf(document), () => data);
    return this;
  }

  /**
   * As `answers`, with what `answer` returns for each request's variables (to
   * echo an id the device minted), completed from the SDL.
   */
  answersFrom<TData, TVariables extends OperationVariables>(
    document: TypedDocumentNode<TData, TVariables>,
    answer: AnswerFrom<TData>,
  ): this {
    this.stated.set(operationNameOf(document), answer);
    return this;
  }

  /** Refuses the requests for `document` that `matching` names. */
  fails(
    document: DocumentNode,
    refusal: Refusal,
    matching: Matching = {},
  ): this {
    const name = operationNameOf(document);
    const value =
      refusal instanceof Error || !('message' in refusal) ? refusal : [refusal];
    this.refusals.set(name, [
      ...(this.refusals.get(name) ?? []),
      ruleOf(value, matching),
    ]);
    return this;
  }

  /** Stops refusing `document`: its next requests are answered as stated. */
  recovers(document: DocumentNode): this {
    this.refusals.delete(operationNameOf(document));
    return this;
  }

  /**
   * Keeps the requests for `document` that `matching` names unanswered, so
   * what sent them stays in flight, until `release`.
   */
  holds(document: DocumentNode, matching: Matching = {}): this {
    const name = operationNameOf(document);
    this.holding.set(name, [
      ...(this.holding.get(name) ?? []),
      ruleOf(true, matching),
    ]);
    return this;
  }

  /**
   * Stops holding `document` (every document, unnamed) and answers or refuses
   * what it held, oldest first, inside `act`: what that renders has rendered
   * once it resolves.
   */
  async release(document?: DocumentNode): Promise<void> {
    const name = document ? operationNameOf(document) : undefined;
    if (name === undefined) this.holding.clear();
    else this.holding.delete(name);
    const due = this.waiting.filter(
      held => name === undefined || held.name === name,
    );
    for (const held of due) this.waiting.splice(this.waiting.indexOf(held), 1);
    await act(async () => {
      for (const held of due) held.send();
    });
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
  /** The build's flags this test states; each test starts with the build's own. */
  buildFlags?: Partial<Record<FeatureFlag, boolean>>;
}

// Only a test that stated flags resets them, so a test that mocks
// useFeatureFlag whole never reaches the seam.
let flagsStated = false;

afterEach(() => {
  if (!flagsStated) return;
  flagsStated = false;
  overrideBuildFlags();
});

/** The device's providers over `link`, its replica holding `seed`. */
function deviceWrapper(
  seed: readonly Seed[],
  link: ApolloLink,
  buildFlags: DeviceOptions['buildFlags'],
) {
  if (buildFlags) {
    overrideBuildFlags(buildFlags);
    flagsStated = true;
  }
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
  {
    seed = [],
    link = new EdgeServer().link,
    buildFlags,
    ...options
  }: DeviceOptions = {},
) {
  return render(ui, {
    ...options,
    wrapper: deviceWrapper(seed, link, buildFlags),
  });
}

/** `renderHook` on a device, as `renderOnDevice` renders a component. */
export function renderHookOnDevice<T>(
  hook: () => T,
  {
    seed = [],
    link = new EdgeServer().link,
    buildFlags,
  }: Omit<DeviceOptions, keyof RenderOptions> = {},
) {
  return renderHook(hook, {
    wrapper: deviceWrapper(seed, link, buildFlags),
  });
}
