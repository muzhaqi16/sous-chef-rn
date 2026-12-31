import {
  ApolloLink,
  type OperationVariables,
  type TypedDocumentNode,
} from '@apollo/client';
import type { Unmasked } from '@apollo/client/masking';
import { parse, type DocumentNode, type GraphQLFormattedError } from 'graphql';
import { Observable } from 'rxjs';
import { operationNameOf } from '#apollo/utils/documentOperation';
import type {
  ErrorCode,
  TopLevelErrorCode,
} from '#graphql/generated/schemaTypes';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { isRecord } from '#utils/isRecord';
import { landNamedReference } from '../listRowSeed';
import { idempotencyKeyFieldOf, idempotencyKeyOf } from '../idempotencyKey';
import { operationCounts } from '../operationCounts';
import {
  checkSentKeyField,
  checkSentVariables,
  completeAnswer,
  type DeepPartial,
} from '../schemaCompletion';

/**
 * An answer as the device takes it: the reference data holds each unit,
 * category and chain it names, as the server names none it does not hold.
 */
const answered = <T>(data: T): T => {
  landNamedReference(data);
  return data;
};

const keyOf = (operation: ApolloLink.Operation): Pick<Received, 'key'> => {
  const key = idempotencyKeyOf(operation);
  return key === undefined ? {} : { key };
};

/** A request that reached the server. */
export interface Received {
  operation: string;
  variables: Record<string, unknown>;
  /** The write's `Idempotency-Key`, where it sent one. */
  key?: string;
}

/**
 * How the server refuses a request. An `Error` is the transport failing; the
 * app's queue keeps a local-first write only for the errors its transport
 * raises (`NetworkRequestError`, a timeout), so a test of the queue refuses with
 * one. GraphQL errors (`aRefusal`) answer `{ data: null, errors }`, as a
 * top-level refusal (`extensions.code`, e.g. `VERSION_CONFLICT`) does.
 */
export type Refusal = Error | RefusedError | readonly RefusedError[];

/**
 * A code a top-level error carries: the schema's, or one Apollo Server sends
 * itself, which no generated constant names.
 */
type RefusalCode =
  | ErrorCode
  | TopLevelErrorCode
  | 'BAD_USER_INPUT'
  | 'GRAPHQL_PARSE_FAILED'
  | 'GRAPHQL_VALIDATION_FAILED';

interface RefusedError extends Omit<GraphQLFormattedError, 'extensions'> {
  extensions?: { code: RefusalCode; [extension: string]: unknown };
}

/**
 * The server's top-level refusal with `code`, for `fails`: `extensions` is what
 * it sends beside the code (`retryAfter`, `field`, `disposition`). Its message
 * is the server's own English, so a test that finds it on screen has found a bug.
 */
export const aRefusal = (
  code: RefusalCode,
  extensions: Record<string, unknown> = {},
): RefusedError => ({
  message: 'raw server English',
  extensions: { ...extensions, code },
});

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

const ruleOf = <T>(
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
  ? DeepPartial<Unmasked<TData>>
  : never;

// Each server by its link, for a renderer handed only the link.
const serving = new WeakMap<ApolloLink, EdgeServer>();

/** What a partial answer sends beside its data. */
export interface AnswerOptions {
  /**
   * Errors beside the data, as a resolver that failed while the rest of the
   * answer stood (`path` names its field): for every request, or by its
   * variables (none for an empty list).
   */
  errors?:
    | readonly GraphQLFormattedError[]
    | ((variables: OperationVariables) => readonly GraphQLFormattedError[]);
}

interface Answer extends AnswerOptions {
  data: (variables: OperationVariables) => unknown;
}

/** What the server sends a request: an answer, or a transport failure. */
interface Reply {
  next(result: {
    data: Record<string, unknown> | null;
    errors?: readonly GraphQLFormattedError[];
  }): void;
  fail(error: Error): void;
  complete(): void;
}

/** A message of graphql-ws's protocol, as either end sends it. */
interface SocketMessage {
  type: string;
  id?: string;
  payload?: unknown;
}

const isSocketMessage = (value: unknown): value is SocketMessage =>
  isRecord(value) && typeof value.type === 'string';

/** The server's end of the sockets the device dials. */
interface SocketServer {
  dialled(socket: EdgeSocket): void;
  hears(socket: EdgeSocket, message: SocketMessage): void;
}

/**
 * A WebSocket to an `EdgeServer`, as graphql-ws dials it: it opens, carries
 * each message a microtask later as a network would, and closes from either
 * end. The device holds `subscribed` on it, by id, each with its document.
 */
class EdgeSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  readyState: number = EdgeSocket.CONNECTING;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose:
    | ((event: { code: number; reason: string; wasClean: boolean }) => void)
    | null = null;
  onerror: ((event: unknown) => void) | null = null;

  /** What the device sent as the connection opened (`connection_init`). */
  params: Record<string, unknown> = {};
  acknowledged = false;
  readonly subscribed = new Map<
    string,
    { request: Received; query: DocumentNode }
  >();

  constructor(private readonly server: SocketServer) {
    server.dialled(this);
    queueMicrotask(() => {
      if (this.readyState !== EdgeSocket.CONNECTING) return;
      this.readyState = EdgeSocket.OPEN;
      this.onopen?.();
    });
  }

  send(data: string): void {
    const message: unknown = JSON.parse(data);
    if (isSocketMessage(message)) this.server.hears(this, message);
  }

  close(code = 1000, reason = ''): void {
    if (this.readyState === EdgeSocket.CLOSED) return;
    this.readyState = EdgeSocket.CLOSED;
    this.subscribed.clear();
    queueMicrotask(() => {
      this.onclose?.({ code, reason, wasClean: true });
    });
  }

  /** Sends `message` to the device. */
  deliver(message: SocketMessage): void {
    queueMicrotask(() => {
      if (this.readyState !== EdgeSocket.OPEN) return;
      this.onmessage?.({ data: JSON.stringify(message) });
    });
  }
}

/** A socket the device dialled, as the server saw it. */
export interface SocketSeen {
  /** What the device sent as the connection opened (`connection_init`). */
  params: Record<string, unknown>;
  /** The access token it presented (`authorization: Bearer …`), or null. */
  token: string | null;
  /** Acknowledged, and not closed since. */
  open: boolean;
}

const tokenOf = ({ authorization }: Record<string, unknown>): string | null =>
  typeof authorization === 'string' && authorization.startsWith('Bearer ')
    ? authorization.slice('Bearer '.length)
    : null;

/** The access token a request presented in its `authorization` header. */
const bearerOf = (operation: ApolloLink.Operation): string | null => {
  const { headers } = operation.getContext();
  return isRecord(headers) ? tokenOf(headers) : null;
};

const errorsOf = (
  { errors }: AnswerOptions,
  variables: OperationVariables,
): readonly GraphQLFormattedError[] =>
  (typeof errors === 'function' ? errors(variables) : errors) ?? [];

/**
 * An answer built from the request's variables. Conditional, so the document
 * resolves it before the callback is checked and its `__typename`s stay
 * literal; a plain function type there widens them to `string`.
 */
type AnswerFrom<TData> = TData extends unknown
  ? (variables: OperationVariables) => DeepPartial<Unmasked<TData>>
  : never;

/**
 * The API at the network's edge. It receives every request and answers only
 * what a test states (`answers`), or a device's setup until a test does
 * (`answersUnstated`), so the device shows each other write as it made it; a
 * test asserts what the server received. A request can also be
 * refused (`fails`) or held until released (`holds`, `release`): the oldest
 * matching rule decides, one with `times` is spent after that many requests,
 * one without stands. A held or refused request is still `received`, and a
 * refusal counts as its answer for `answered`. Its waits are plain promises;
 * `renderOnDevice`'s server runs them inside `act`.
 *
 * Subscriptions reach it over a socket the device dials with its `WebSocket`
 * (`deviceClient` passes it as the app's `webSocketImpl`): each is answered as
 * a request is, and a test pushes events to it (`pushes`), reads the sockets
 * the device opened (`sockets`), holds their handshakes (`holdsHandshakes`,
 * `acknowledges`) and closes them (`closesSockets`).
 */
export class EdgeServer {
  readonly received: Received[] = [];

  /** The access token each request presented, or null. */
  private readonly presented = new WeakMap<Received, string | null>();

  /** The requests it refused, oldest first. */
  readonly failed: Received[] = [];

  private readonly log = operationCounts();

  private readonly stated = new Map<string, Answer>();

  private readonly matched: Array<{
    matches: (request: Received) => boolean;
    answer: Answer;
  }> = [];

  private readonly unstated = new Map<string, Answer>();

  private readonly refusals = new Map<
    string,
    Rule<Error | readonly GraphQLFormattedError[]>[]
  >();

  private readonly holding = new Map<string, Rule<true>[]>();

  private readonly waiting: Array<{ name: string; send: () => void }> = [];

  private readonly dialled: EdgeSocket[] = [];

  /** Handshakes left unacknowledged while `holdsHandshakes` is on. */
  private handshakesHeld: EdgeSocket[] | null = null;

  private handshakesHeard = 0;

  private readonly handshakeWaiters: Array<{
    nth: number;
    heard: () => void;
  }> = [];

  private down = false;

  private readonly socketEnd: SocketServer = {
    dialled: socket => {
      this.dialled.push(socket);
    },
    hears: (socket, message) => {
      this.hears(socket, message);
    },
  };

  /** The WebSocket the device dials this server with (`webSocketImpl`). */
  readonly WebSocket = socketTo(this.socketEnd);

  readonly link = ApolloLink.from([
    // Down, a request reaches neither the server nor its count.
    new ApolloLink((operation, forward) =>
      this.down
        ? new Observable(observer => {
            observer.error(new NetworkRequestError('Network request failed'));
          })
        : forward(operation),
    ),
    this.log.link,
    new ApolloLink(
      operation =>
        new Observable(observer => {
          const request: Received = {
            operation: operation.operationName ?? '',
            variables: operation.variables,
            ...keyOf(operation),
          };
          checkSentKeyField(operation.query, idempotencyKeyFieldOf(operation));
          this.presented.set(request, bearerOf(operation));
          this.serve(request, operation.query, {
            next: result => {
              observer.next(result);
            },
            fail: error => {
              observer.error(error);
            },
            complete: () => {
              observer.complete();
            },
          });
        }),
    ),
  ]);

  constructor() {
    serving.set(this.link, this);
  }

  /** The server whose `link` this is. */
  static serving(link: ApolloLink): EdgeServer | undefined {
    return serving.get(link);
  }

  /**
   * Answers every request for `document` with `data`, completed from the SDL,
   * replacing what it answered before.
   */
  answers<TData, TVariables extends OperationVariables>(
    document: TypedDocumentNode<TData, TVariables>,
    data: DeepPartial<Unmasked<TData>>,
    options: AnswerOptions = {},
  ): this {
    this.stated.set(operationNameOf(document), {
      ...options,
      data: () => data,
    });
    return this;
  }

  /**
   * As `answers`, with what `answer` returns for each request's variables (to
   * echo an id the device minted), completed from the SDL.
   */
  answersFrom<TData, TVariables extends OperationVariables>(
    document: TypedDocumentNode<TData, TVariables>,
    answer: AnswerFrom<TData>,
    options: AnswerOptions = {},
  ): this {
    this.stated.set(operationNameOf(document), { ...options, data: answer });
    return this;
  }

  /**
   * Answers each request `matches` accepts that no answer stated for its
   * document covers, completed from the SDL by the request's own document:
   * for a fake that answers a family of documents (a scope read in full).
   */
  answersMatching(
    matches: (request: Received) => boolean,
    answer: (variables: OperationVariables) => unknown,
  ): this {
    this.matched.push({ matches, answer: { data: answer } });
    return this;
  }

  /**
   * As `answersFrom`, until a test states how `document` is answered: what a
   * device's own setup answers, which a test's answer replaces.
   */
  answersUnstated<TData, TVariables extends OperationVariables>(
    document: TypedDocumentNode<TData, TVariables>,
    answer: AnswerFrom<TData>,
  ): this {
    this.unstated.set(operationNameOf(document), { data: answer });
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
   * The API goes down or comes back. Down, no request reaches it (each fails
   * as an unreachable host's fetch does), and the `/health` a device client
   * probes (`deviceClient`) answers 503.
   */
  health(state: 'up' | 'down'): this {
    this.down = state === 'down';
    return this;
  }

  /** Whether its `/health` answers that the API is up. */
  get isUp(): boolean {
    return !this.down;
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
   * Runs a wait or a release. A renderer's server runs it inside `act`, so
   * what it starts has rendered once it resolves.
   */
  protected within(work: () => Promise<void>): Promise<void> {
    return work();
  }

  /**
   * Stops holding `document` (every document, unnamed) and answers or refuses
   * what it held, oldest first.
   */
  async release(document?: DocumentNode): Promise<void> {
    const name = document ? operationNameOf(document) : undefined;
    if (name === undefined) this.holding.clear();
    else this.holding.delete(name);
    const due = this.waiting.filter(
      held => name === undefined || held.name === name,
    );
    for (const held of due) this.waiting.splice(this.waiting.indexOf(held), 1);
    await this.within(async () => {
      for (const held of due) held.send();
    });
  }

  /** Waits until `document` has been received `nth` times. */
  receives(document: DocumentNode, nth = 1): Promise<void> {
    return this.within(() => this.log.requested(document, nth));
  }

  /**
   * Resolves once `document` has been sent `nth` times. Await it outside
   * `act`: a request a render sends, as a debounced term's, waits for `act`.
   */
  requested(document: DocumentNode, nth = 1): Promise<void> {
    return this.log.requested(document, nth);
  }

  /**
   * Waits for `document`'s `nth` answer to reach the client, then for what
   * `after` waits on (what the answer started).
   */
  answered(
    document: DocumentNode,
    nth = 1,
    after: () => Promise<void> = () => Promise.resolve(),
  ): Promise<void> {
    return this.within(async () => {
      await this.log.answered(document, nth);
      await after();
    });
  }

  /**
   * Sends `data` to each subscription to `document` the device holds, as the
   * server publishing an event; completed from the SDL by the subscription's
   * own document and variables.
   */
  pushes<TData, TVariables extends OperationVariables>(
    document: TypedDocumentNode<TData, TVariables>,
    data: DeepPartial<Unmasked<TData>>,
  ): Promise<void> {
    const name = operationNameOf(document);
    const held = this.dialled.flatMap(socket =>
      [...socket.subscribed]
        .filter(([, { request }]) => request.operation === name)
        .map(([id, subscription]) => ({ socket, id, ...subscription })),
    );
    if (held.length === 0) {
      return Promise.reject(new Error(`The device holds no ${name}`));
    }
    return this.within(async () => {
      for (const { socket, id, request, query } of held) {
        socket.deliver({
          id,
          type: 'next',
          payload: {
            data: answered(completeAnswer(query, request.variables, data)),
          },
        });
      }
      await Promise.resolve();
    });
  }

  /** Each socket the device dialled, oldest first. */
  sockets(): SocketSeen[] {
    return this.dialled.map(socket => ({
      params: socket.params,
      token: tokenOf(socket.params),
      open: socket.acknowledged && socket.readyState === EdgeSocket.OPEN,
    }));
  }

  /**
   * Leaves each socket's handshake (`connection_init`) unacknowledged until
   * `acknowledges`, as the API is while it checks a session or rotates its pair.
   */
  holdsHandshakes(): this {
    this.handshakesHeld ??= [];
    return this;
  }

  /** Waits until the device has sent its `nth` handshake. */
  handshakeSent(nth = 1): Promise<void> {
    return this.within(
      () =>
        new Promise(heard => {
          if (this.handshakesHeard >= nth) heard();
          else this.handshakeWaiters.push({ nth, heard });
        }),
    );
  }

  /**
   * Acknowledges each held handshake and stops holding them: with `rotated`,
   * the pair it rotated, which the API sends in the `connection_ack` of a
   * handshake that presented a refresh token.
   */
  acknowledges(rotated?: {
    accessToken: string;
    refreshToken: string;
  }): Promise<void> {
    const held = this.handshakesHeld ?? [];
    this.handshakesHeld = null;
    return this.within(async () => {
      for (const socket of held) {
        socket.acknowledged = true;
        socket.deliver({
          type: 'connection_ack',
          ...(rotated && { payload: { tokenRefreshed: true, ...rotated } }),
        });
      }
      await Promise.resolve();
    });
  }

  /**
   * Closes each open socket from the server's end, normally: the device's
   * live channel closes, and it dials again once its backoff allows.
   */
  closesSockets(): Promise<void> {
    return this.within(async () => {
      for (const socket of this.dialled) socket.close(1000, 'Normal Closure');
      await Promise.resolve();
    });
  }

  /** The variables of each request for any of `documents`, oldest first. */
  requestsFor(...documents: DocumentNode[]): Record<string, unknown>[] {
    const names = documents.map(operationNameOf);
    return this.received
      .filter(request => names.includes(request.operation))
      .map(request => request.variables);
  }

  /** The access token each request for `document` presented, oldest first. */
  tokensFor(document: DocumentNode): (string | null)[] {
    const name = operationNameOf(document);
    return this.received
      .filter(request => request.operation === name)
      .map(request => this.presented.get(request) ?? null);
  }

  /** The `Idempotency-Key` of each request for `document`, oldest first. */
  keysFor(document: DocumentNode): (string | undefined)[] {
    const name = operationNameOf(document);
    return this.received
      .filter(request => request.operation === name)
      .map(request => request.key);
  }

  /** Answers, refuses or holds `request`, as the rules for it say. */
  private serve(request: Received, query: DocumentNode, reply: Reply): void {
    const { operation: name, variables } = request;
    this.received.push(request);
    checkSentVariables(query, variables);
    const send = () => {
      const refusal = take(this.refusals.get(name), variables);
      if (refusal instanceof Error) {
        this.failed.push(request);
        reply.fail(refusal);
        return;
      }
      if (refusal) {
        this.failed.push(request);
        reply.next({ data: null, errors: refusal });
        reply.complete();
        return;
      }
      const answer =
        this.stated.get(name) ??
        this.matched.find(({ matches }) => matches(request))?.answer ??
        this.unstated.get(name);
      if (!answer) return;
      const errors = errorsOf(answer, variables);
      reply.next({
        data: answered(
          completeAnswer(query, variables, answer.data(variables)),
        ),
        ...(errors.length > 0 && { errors }),
      });
      reply.complete();
    };
    if (take(this.holding.get(name), variables)) {
      this.waiting.push({ name, send });
    } else {
      send();
    }
  }

  /** What the device sends on a socket: graphql-ws's side of the protocol. */
  private hears(socket: EdgeSocket, { type, id, payload }: SocketMessage) {
    if (type === 'connection_init') {
      socket.params = isRecord(payload) ? payload : {};
      this.handshakesHeard += 1;
      for (const waiter of [...this.handshakeWaiters]) {
        if (waiter.nth > this.handshakesHeard) continue;
        this.handshakeWaiters.splice(this.handshakeWaiters.indexOf(waiter), 1);
        waiter.heard();
      }
      if (this.handshakesHeld) {
        this.handshakesHeld.push(socket);
        return;
      }
      socket.acknowledged = true;
      socket.deliver({ type: 'connection_ack' });
    } else if (type === 'ping') {
      socket.deliver({ type: 'pong' });
    } else if (type === 'complete' && id !== undefined) {
      socket.subscribed.delete(id);
    } else if (type === 'subscribe' && id !== undefined && isRecord(payload)) {
      this.subscribe(socket, id, payload);
    }
  }

  private subscribe(
    socket: EdgeSocket,
    id: string,
    { operationName, query, variables }: Record<string, unknown>,
  ): void {
    if (typeof query !== 'string') return;
    const request = {
      operation: typeof operationName === 'string' ? operationName : '',
      variables: isRecord(variables) ? variables : {},
    };
    const document = parse(query);
    socket.subscribed.set(id, { request, query: document });
    this.log.note('requested', request.operation);
    const ended = () => {
      socket.subscribed.delete(id);
      this.log.note('answered', request.operation);
    };
    this.serve(request, document, {
      next: result => {
        socket.deliver({ id, type: 'next', payload: result });
      },
      fail: error => {
        ended();
        socket.deliver({
          id,
          type: 'error',
          payload: [{ message: error.message }],
        });
      },
      complete: () => {
        ended();
        socket.deliver({ id, type: 'complete' });
      },
    });
  }
}

/** `EdgeSocket` as graphql-ws constructs it, dialling `server`. */
function socketTo(server: SocketServer) {
  return class extends EdgeSocket {
    constructor() {
      super(server);
    }
  };
}
