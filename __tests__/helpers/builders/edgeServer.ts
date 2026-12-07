import {
  ApolloLink,
  type OperationVariables,
  type TypedDocumentNode,
} from '@apollo/client';
import type { Unmasked } from '@apollo/client/masking';
import type { DocumentNode, GraphQLFormattedError } from 'graphql';
import { Observable } from 'rxjs';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { operationCounts } from '../operationCounts';
import { completeAnswer, type DeepPartial } from '../schemaCompletion';

/** A request that reached the server. */
export interface Received {
  operation: string;
  variables: Record<string, unknown>;
}

/**
 * How the server refuses a request. An `Error` is the transport failing; the
 * app's queue keeps a local-first write only for the errors its transport
 * raises (`NetworkRequestError`, a timeout), so a test of the queue refuses with
 * one. GraphQL errors answer `{ data: null, errors }`, as a top-level refusal
 * (`extensions.code`, e.g. `VERSION_CONFLICT`) does.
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
 */
export class EdgeServer {
  readonly received: Received[] = [];

  /** The requests it refused, oldest first. */
  readonly failed: Received[] = [];

  private readonly log = operationCounts();

  private readonly stated = new Map<
    string,
    (variables: OperationVariables) => unknown
  >();

  private readonly unstated = new Map<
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
            const answer = this.stated.get(name) ?? this.unstated.get(name);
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

  /**
   * As `answersFrom`, until a test states how `document` is answered: what a
   * device's own setup answers, which a test's answer replaces.
   */
  answersUnstated<TData, TVariables extends OperationVariables>(
    document: TypedDocumentNode<TData, TVariables>,
    answer: AnswerFrom<TData>,
  ): this {
    this.unstated.set(operationNameOf(document), answer);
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

  /** The variables of each request for `document`, oldest first. */
  requestsFor(document: DocumentNode): Record<string, unknown>[] {
    const name = operationNameOf(document);
    return this.received
      .filter(request => request.operation === name)
      .map(request => request.variables);
  }
}
