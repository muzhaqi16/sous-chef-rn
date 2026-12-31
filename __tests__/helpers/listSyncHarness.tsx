import { createElement, useEffect, type ReactNode } from 'react';
import {
  ApolloLink,
  Observable,
  type ApolloClient,
  type DocumentNode,
} from '@apollo/client';
import { ApolloProvider } from '@apollo/client/react';
import { inAStack } from '#/test-utils/builders/renderOnDevice';
import {
  act,
  renderHook,
  type RenderHookResult,
} from '@testing-library/react-native';
import { createApolloClient, flushCachePersistence } from '#apollo/client';
import { apolloCachePersistence } from '#apollo/offline/ApolloCachePersistence';
import { queueManager } from '#apollo/offlineQueue/queueManager';
import { queueStore } from '#apollo/offlineQueue/queueStore';
import { registerQueueFailureHandler } from '#apollo/offlineQueue/queueFailureHandler';
import {
  pendingWritesOf,
  showReplicaIn,
} from '#apollo/pendingWrites/pendingWrites';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { getHealthUrl } from '#apollo/links/apiHealthProbe';
import { ListFeedSnapshotDocument } from '#features/shoppingList/offline/listFeed.generated';
import { feedEngine } from '#apollo/feed/feedEngine';
import { clearPositions } from '#replica/feedPositions';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { endReplicaProcess, restoreReplica } from '#replica/localReplica';
import { heldReplicaWrites } from '#replica/heldReplica';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import {
  ErrorCode,
  ErrorDisposition,
  StoreDepartment,
  SyncPageStatus,
  SyncScopeKind,
  ListStatus,
  SuggestionSurface,
  UsualStoreSource,
} from '#graphql/generated/schemaTypes';
import { piecesOf } from '#/test-utils/builders/quantity';
import { authService } from '#services/authService';
import { storage } from '#store/deviceStorage';
import { useStore } from '#store';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { isRecord } from '#utils/isRecord';
import { idempotencyKeyOf } from './idempotencyKey';
import { usePaginatedShoppingItems } from '#features/shoppingList/hooks/usePaginatedShoppingItems';
import { usePurchaseListLine } from '#features/shoppingList/offline/listWrites';
import { useAddShoppingItem } from '#features/shoppingList/hooks/mutations/useAddShoppingItem';
import { useRemoveShoppingItem } from '#features/shoppingList/hooks/mutations/useRemoveShoppingItem';
import { useShoppingListItemWrites } from '#features/shoppingList/hooks/useShoppingListItemWrites';
import { useCreateShoppingList } from '#features/shoppingList/hooks/useCreateShoppingList';
import { useDeleteShoppingList } from '#features/shoppingList/hooks/mutations/useDeleteShoppingList';
import { useShoppingListsLite } from '#features/shoppingList/hooks/useShoppingListsLite';
import { useChangesNotSaved } from '#features/profile/hooks/useChangesNotSaved';
import { usePendingMutationCount } from '#hooks/offline/usePendingMutationCount';
import { useUsualStores } from '#features/catalog/hooks/useUsualStores';
import { useUsualStoreWrites } from '#features/catalog/hooks/useUsualStoreWrites';
import { useNotSuggested } from '#entities/dismissedSuggestion/dismissedSuggestionData';
import { useSuggestionDismissal } from '#features/catalog/hooks/useSuggestionDismissal';
import type { LineEdit } from '#entities/shoppingList/domain/lineAdd';
import { completeAnswer } from './schemaCompletion';
import { withDeadline } from './cacheWaits';
import { operationLog } from './operationLog';

/**
 * The shopping list as a person uses it, end to end inside Jest: the app's data
 * hooks over the production client, cache, link chain and offline queue, in
 * front of a server that keeps its own rows. A test states what it does and
 * asserts only on what the hooks show, so the same test can run on any store
 * behind those hooks.
 */

export const USER = {
  id: 'user-1',
  email: 'test@souschef.dev',
  isEmailVerified: true,
  isOnboarded: true,
};
export const OTHER_USER = {
  ...USER,
  id: 'user-2',
  email: 'other@souschef.dev',
};
export const LIST_ID = 'list-1';

/** An access token the refresh scheduler can read, expiring in an hour. */
const ACCESS_TOKEN = [
  'e30',
  Buffer.from(
    JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }),
  ).toString('base64url'),
  'signature',
].join('.');

export interface ServerLine {
  id: string;
  listId: string;
  itemName: string;
  /** What the catalog resolves the line's item to: its id, or a typed name. */
  itemKey: string;
  /** How many, in pieces. */
  quantity: number;
  categoryName: string | null;
  notes: string | null;
  /** The aisle a member moved the line to, over its item's own. */
  aisle: StoreDepartment | null;
  isPurchased: boolean;
  version: number;
  positionKey: string;
}

interface ServerList {
  id: string;
  name: string;
  version: number;
}

type Variables = Record<string, unknown>;
type Handler = (variables: Variables, key: string | undefined) => unknown;

/** The root field each refusable write answers under. */
const ROOT_FIELD: Record<string, string> = {
  AddItemToShoppingList: 'addItemsToShoppingList',
  CreateShoppingList: 'createShoppingList',
  DeleteShoppingList: 'deleteShoppingList',
  RemoveItemFromShoppingList: 'removeItemFromShoppingList',
  UpdateShoppingListItem: 'updateShoppingListItem',
  AddUsualStore: 'addUsualStore',
  RemoveUsualStore: 'removeUsualStore',
};

/** The person's own usual store of `storeId`, under the id the API computes. */
const usualStoreIdOf = (storeId: string) => `user:${USER.id}:${storeId}`;

const record = (value: unknown): Variables =>
  value && typeof value === 'object' ? (value as Variables) : {};

/** The scopes a full read names. */
const scopeIdsOf = (variables: Variables): string[] => {
  const { scopes } = record(variables.input);
  return Array.isArray(scopes)
    ? scopes.flatMap((entry: unknown) => {
        const { id } = record(entry);
        return typeof id === 'string' ? [id] : [];
      })
    : [];
};

const unavailable = (id: string) => ({
  id,
  status: SyncPageStatus.Unavailable,
  cursor: null,
  hasMore: false,
  rows: [],
});

/** The figure a `QuantityInput` states, a number or text such as "2". */
const quantityOf = (input: unknown, fallback: number): number => {
  const { value } = record(input);
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
};

/** What the catalog would resolve an item reference to. */
function itemKeyOf(ref: unknown): string {
  const { id, inline } = record(ref);
  const typed = record(inline);
  if (typeof typed.name === 'string')
    return `typed:${typed.name.toLowerCase()}`;
  return typeof id === 'string' ? id : 'unknown';
}

const LINE_FIELDS = ['itemName', 'quantity', 'categoryName', 'notes'] as const;

/**
 * A server holding one account's shopping lists. Every answer is completed from
 * the SDL around what the server states, so it is as whole as the API's.
 */
export class ListServer {
  readonly lists = new Map<string, ServerList>();
  readonly lines = new Map<string, ServerLine>();
  private readonly undeletable = new Set<string>();
  /** Requests the server can't be reached for, as with the API down. */
  reachable = true;
  private readonly requests = new Map<string, number>();
  private readonly refusals = new Map<string, Variables>();
  private readonly lostReplies = new Map<string, () => void>();
  private readonly held: Array<{
    name: string;
    received: () => void;
    released: Promise<void>;
    delivered: () => void;
  }> = [];
  private readonly keys = new Set<string>();
  /** Answers received and held, not yet handed over. */
  private withheld = 0;

  /** Whether an answer the device asked for is being held back. */
  get withholds(): boolean {
    return this.withheld > 0;
  }

  /** The person's own usual stores, by id, and the stores the server knows. */
  private readonly usualStores = new Map<string, string>();
  private readonly storeNames = new Map<string, string>();
  /** The person's dismissed suggestions, by the id the server computes. */
  private readonly dismissals = new Map<
    string,
    { itemId: string; surface: string; createdAt: string }
  >();

  /** A minted line the server folded into one it held, by the minted id. */
  private readonly folded = new Map<string, string>();
  private nextId = 1;
  /** Moves on every change, as the feed's cursors do. */
  private changes = 1;

  private cursor(): string {
    return `c${this.changes}`;
  }

  private changed(): void {
    this.changes += 1;
  }

  constructor() {
    this.lists.set(LIST_ID, { id: LIST_ID, name: 'Groceries', version: 1 });
  }

  /** Lines the list holds when a test starts. */
  holds(...names: string[]): ServerLine[] {
    return names.map(name => this.addLine(LIST_ID, name));
  }

  /** Another list the account holds when a test starts, with its lines. */
  holdsList(id: string, name: string, ...lineNames: string[]): ServerLine[] {
    this.lists.set(id, { id, name, version: 1 });
    this.changed();
    return lineNames.map(lineName => this.addLine(id, lineName));
  }

  /** A list only another member may delete. */
  keepsFromDeletion(id: string): void {
    this.undeletable.add(id);
  }

  /** A list deleted so long ago that the server has forgotten its id. */
  hasErased(id: string): void {
    this.lists.delete(id);
  }

  /** Whether the server still holds the list `id`. */
  hasList(id: string): boolean {
    return this.lists.has(id);
  }

  line(id: string): ServerLine | undefined {
    return this.lines.get(id);
  }

  /** A usual store the person has when a test starts. */
  holdsUsualStore(storeId: string, name: string): void {
    this.storeNames.set(storeId, name);
    this.usualStores.set(usualStoreIdOf(storeId), storeId);
    this.changed();
  }

  /** The ids of the usual stores the server holds. */
  usualStoreIds(): string[] {
    return [...this.usualStores.keys()].sort();
  }

  private usualStoreRow(id: string, storeId: string) {
    return {
      __typename: 'UsualStore',
      id,
      addedVia: UsualStoreSource.Picked,
      pinned: false,
      lastUsedAt: null,
      ownerHomeId: null,
      ownerUserId: USER.id,
      store: {
        __typename: 'Store',
        id: storeId,
        name: this.storeNames.get(storeId) ?? storeId,
        address: null,
        storeNumber: null,
        chain: null,
      },
      chain: null,
    };
  }

  private usualStoreList() {
    return [...this.usualStores].map(([id, storeId]) =>
      this.usualStoreRow(id, storeId),
    );
  }

  /** The ids of the dismissals the server holds. */
  dismissalIds(): string[] {
    return [...this.dismissals.keys()].sort();
  }

  private dismissalList() {
    return [...this.dismissals].map(([id, dismissal]) => ({
      __typename: 'DismissedSuggestion',
      id,
      ...dismissal,
    }));
  }

  private usualStoreTarget(variables: Variables): string {
    const { storeId } = record(record(variables.input).target);
    return typeof storeId === 'string' ? storeId : '';
  }

  /** How many requests for `document` have reached the server. */
  received(document: DocumentNode): number {
    return this.requests.get(operationNameOf(document)) ?? 0;
  }

  /** Another member's change to a line, as the server records it. */
  asMember(id: string, change: Partial<Omit<ServerLine, 'id'>>): void {
    const line = this.lines.get(id);
    if (!line) throw new Error(`the server holds no line ${id}`);
    Object.assign(line, change);
    line.version += 1;
    this.changed();
  }

  /** The next send of `document` is refused for good. */
  refuseNext(document: DocumentNode, member?: Variables): void {
    this.refusals.set(operationNameOf(document), {
      __typename: 'ValidationError',
      code: ErrorCode.ValidationFailed,
      disposition: ErrorDisposition.Fail,
      message: 'Refused',
      issues: [],
      ...member,
    });
  }

  /**
   * The next send of `document` is applied, and its reply never reaches the
   * device. Resolves once the server has applied it.
   */
  loseNextReply(document: DocumentNode): Promise<void> {
    return new Promise(resolve => {
      this.lostReplies.set(operationNameOf(document), resolve);
    });
  }

  /**
   * Holds the next answer to `document`: taken as the server stands when the
   * request arrives, handed over only on `release`.
   */
  holdNextAnswer(document: DocumentNode): {
    received: Promise<void>;
    release: () => Promise<void>;
  } {
    let release = () => {};
    const released = new Promise<void>(resolve => {
      release = resolve;
    });
    let received = () => {};
    const arrived = new Promise<void>(resolve => {
      received = resolve;
    });
    let delivered = () => {};
    const handedOver = new Promise<void>(resolve => {
      delivered = resolve;
    });
    this.held.push({
      name: operationNameOf(document),
      received,
      released,
      delivered,
    });
    return {
      received: arrived,
      release: () => {
        release();
        return handedOver;
      },
    };
  }

  /** The server works out a field again, with no new version. */
  rework(
    id: string,
    change: Partial<Omit<ServerLine, 'id' | 'version'>>,
  ): void {
    const line = this.lines.get(id);
    if (!line) throw new Error(`the server holds no line ${id}`);
    Object.assign(line, change);
    this.changed();
  }

  private addLine(
    listId: string,
    itemName: string,
    over: Partial<ServerLine> = {},
  ): ServerLine {
    const line: ServerLine = {
      id: over.id ?? `line-${this.nextId}`,
      listId,
      itemName,
      itemKey: `typed:${itemName.toLowerCase()}`,
      quantity: 1,
      categoryName: null,
      notes: null,
      aisle: null,
      isPurchased: false,
      version: 1,
      positionKey: `a${String(this.nextId).padStart(4, '0')}`,
      ...over,
    };
    this.nextId += 1;
    this.lines.set(line.id, line);
    this.changed();
    return line;
  }

  private linesOf(listId: string): ServerLine[] {
    return [...this.lines.values()]
      .filter(line => line.listId === listId)
      .sort((a, b) => a.positionKey.localeCompare(b.positionKey));
  }

  private listRow(list: ServerList) {
    const lines = this.linesOf(list.id);
    return {
      __typename: 'ShoppingList',
      id: list.id,
      version: list.version,
      name: list.name,
      totalItems: lines.length,
      completedItems: lines.filter(line => line.isPurchased).length,
    };
  }

  private lineRow(line: ServerLine) {
    const list = this.lists.get(line.listId);
    return {
      __typename: 'ShoppingListItem',
      id: line.id,
      version: line.version,
      itemName: line.itemName,
      quantity: piecesOf(line.quantity),
      quantityInput: String(line.quantity),
      categoryName: line.categoryName,
      notes: line.notes,
      positionKey: line.positionKey,
      storeDepartment: line.aisle ?? StoreDepartment.Other,
      storeDepartmentOverride: line.aisle,
      purchaseInfo: { isPurchased: line.isPurchased },
      item: { __typename: 'Item', id: `item-${line.itemKey}` },
      shoppingList: {
        __typename: 'ShoppingList',
        id: line.listId,
        version: list?.version ?? 1,
      },
    };
  }

  private notFound(id: unknown) {
    return {
      __typename: 'NotFoundError',
      code: ErrorCode.NotFound,
      disposition: ErrorDisposition.Fail,
      message: 'Not found',
      resource: 'ShoppingListItem',
      resourceId: typeof id === 'string' ? id : '',
    };
  }

  private add(listId: string, entry: Variables, index: number) {
    const key = typeof entry.id === 'string' ? entry.id : null;
    const seen = key
      ? this.folded.get(key) ?? (this.lines.has(key) ? key : null)
      : null;
    const replayed = seen ? this.lines.get(seen) : undefined;
    if (replayed) {
      return {
        index,
        didSucceed: true,
        outcome: 'CREATED',
        item: this.lineRow(replayed),
      };
    }
    const itemKey = itemKeyOf(entry.item);
    const quantity = quantityOf(entry.quantity, 1);
    const held = this.linesOf(listId).find(line => line.itemKey === itemKey);
    if (held) {
      held.quantity += quantity;
      held.version += 1;
      if (key) this.folded.set(key, held.id);
      return {
        index,
        didSucceed: true,
        outcome: 'MERGED',
        item: this.lineRow(held),
      };
    }
    const typed = record(record(entry.item).inline);
    const line = this.addLine(
      listId,
      typeof typed.name === 'string' ? typed.name : itemKey,
      {
        ...(typeof entry.id === 'string' && { id: entry.id }),
        itemKey,
        quantity,
        categoryName:
          typeof entry.categoryName === 'string' ? entry.categoryName : null,
        notes: typeof entry.notes === 'string' ? entry.notes : null,
      },
    );
    return {
      index,
      didSucceed: true,
      outcome: 'CREATED',
      item: this.lineRow(line),
    };
  }

  private readonly handlers: Record<string, Handler> = {
    ShoppingListItemForConflict: ({ id }) => {
      const line = typeof id === 'string' ? this.lines.get(id) : undefined;
      return { shoppingListItem: line ? this.lineRow(line) : null };
    },

    UpdateShoppingListItem: (variables, key) => {
      const input = record(variables.input);
      const line =
        typeof input.id === 'string' ? this.lines.get(input.id) : undefined;
      if (!line) return { updateShoppingListItem: this.notFound(input.id) };
      const list = this.lists.get(line.listId);
      const answer = (converged: boolean) => ({
        updateShoppingListItem: {
          __typename: 'UpdateShoppingListItemPayload',
          converged,
          shoppingListItem: this.lineRow(line),
          shoppingList: list ? this.listRow(list) : null,
        },
      });
      if (key && this.keys.has(key)) return answer(true);
      // A purchase flag alone is not held to the row's version.
      const editsFields = LINE_FIELDS.some(field => field in input);
      if (editsFields && input.version !== line.version) {
        return {
          updateShoppingListItem: {
            __typename: 'ConflictError',
            code: ErrorCode.VersionConflict,
            disposition: ErrorDisposition.Resolve,
            message: 'Stale',
          },
        };
      }
      const tracking = record(input.purchaseTracking);
      if (typeof tracking.isPurchased === 'boolean')
        line.isPurchased = tracking.isPurchased;
      if (typeof input.itemName === 'string') line.itemName = input.itemName;
      if ('quantity' in input)
        line.quantity = quantityOf(input.quantity, line.quantity);
      if ('categoryName' in input)
        line.categoryName =
          typeof input.categoryName === 'string' ? input.categoryName : null;
      if ('notes' in input)
        line.notes = typeof input.notes === 'string' ? input.notes : null;
      line.version += 1;
      if (key) this.keys.add(key);
      return answer(false);
    },

    AddItemToShoppingList: variables => {
      const input = record(variables.input);
      const list =
        typeof input.shoppingListId === 'string'
          ? this.lists.get(input.shoppingListId)
          : undefined;
      if (!list)
        return { addItemsToShoppingList: this.notFound(input.shoppingListId) };
      const items = Array.isArray(input.items) ? input.items : [];
      const results = items.map((entry, index) =>
        this.add(list.id, record(entry), index),
      );
      return {
        addItemsToShoppingList: {
          __typename: 'AddItemsToShoppingListPayload',
          shoppingList: this.listRow(list),
          results,
        },
      };
    },

    RemoveItemFromShoppingList: variables => {
      const input = record(variables.input);
      const line =
        typeof input.id === 'string' ? this.lines.get(input.id) : undefined;
      if (!line) return { removeItemFromShoppingList: this.notFound(input.id) };
      this.lines.delete(line.id);
      const list = this.lists.get(line.listId);
      return {
        removeItemFromShoppingList: {
          __typename: 'RemoveItemFromShoppingListPayload',
          shoppingListItem: { __typename: 'ShoppingListItem', id: line.id },
          shoppingList: list ? this.listRow(list) : null,
        },
      };
    },

    CreateShoppingList: variables => {
      const input = record(variables.input);
      const id =
        typeof input.id === 'string' ? input.id : `list-${this.nextId++}`;
      const list = this.lists.get(id) ?? {
        id,
        name: typeof input.name === 'string' ? input.name : 'List',
        version: 1,
      };
      const created = !this.lists.has(id);
      this.lists.set(id, list);
      const items = created && Array.isArray(input.items) ? input.items : [];
      const itemResults = items.map((entry, index) => {
        const { item, ...result } = this.add(id, record(entry), index);
        return { ...result, item };
      });
      return {
        createShoppingList: {
          __typename: 'CreateShoppingListPayload',
          shoppingList: this.listRow(list),
          itemResults: itemResults.map(({ index, didSucceed, item }) => ({
            index,
            didSucceed,
            item,
          })),
        },
      };
    },

    DeleteShoppingList: variables => {
      const { id } = record(variables.input);
      const listId = typeof id === 'string' ? id : '';
      const converged = !this.lists.delete(listId);
      for (const line of this.linesOf(listId)) this.lines.delete(line.id);
      return {
        deleteShoppingList: {
          __typename: 'DeleteShoppingListPayload',
          converged,
          shoppingList: { __typename: 'ShoppingList', id: listId },
        },
      };
    },

    BulkDeleteShoppingLists: variables => {
      const { ids } = record(variables.input);
      const results = (Array.isArray(ids) ? ids.map(String) : []).map(id => {
        const code = !this.lists.has(id)
          ? ErrorCode.NotFound
          : this.undeletable.has(id)
          ? ErrorCode.Forbidden
          : null;
        if (code) {
          return {
            shoppingListId: id,
            didSucceed: false,
            failure: { code, disposition: ErrorDisposition.Fail, issues: [] },
            shoppingList: null,
          };
        }
        this.lists.delete(id);
        for (const line of this.linesOf(id)) this.lines.delete(line.id);
        return {
          shoppingListId: id,
          didSucceed: true,
          failure: null,
          shoppingList: { __typename: 'ShoppingList', id },
        };
      });
      return {
        bulkDeleteShoppingLists: {
          __typename: 'BulkDeleteShoppingListsPayload',
          converged: false,
          results,
        },
      };
    },

    AddUsualStore: variables => {
      const storeId = this.usualStoreTarget(variables);
      this.usualStores.set(usualStoreIdOf(storeId), storeId);
      return {
        addUsualStore: {
          __typename: 'AddUsualStorePayload',
          usualStores: this.usualStoreList(),
        },
      };
    },

    RemoveUsualStore: variables => {
      this.usualStores.delete(usualStoreIdOf(this.usualStoreTarget(variables)));
      return {
        removeUsualStore: {
          __typename: 'RemoveUsualStorePayload',
          usualStores: this.usualStoreIds().map(id => ({
            __typename: 'UsualStore',
            id,
          })),
        },
      };
    },

    UpdateSuggestionDismissal: variables => {
      const { itemId, surface, isDismissed } = record(variables.input);
      const id = `user:${USER.id}:${String(itemId)}:${String(surface)}`;
      if (isDismissed === true) {
        if (!this.dismissals.has(id)) {
          this.dismissals.set(id, {
            itemId: String(itemId),
            surface: String(surface),
            createdAt: new Date().toISOString(),
          });
        }
      } else {
        this.dismissals.delete(id);
      }
      return {
        updateSuggestionDismissal: {
          __typename: 'UpdateSuggestionDismissalPayload',
          itemId,
          surface,
          isDismissed,
        },
      };
    },

    // The account's scope is listed when the device reads that kind.
    FeedScopes: variables => {
      const kinds = Array.isArray(variables.kinds) ? variables.kinds : [];
      const scope = (kind: SyncScopeKind, id: string) => ({
        node: { kind, id, cursor: this.cursor() },
      });
      return {
        syncScopesConnection: {
          edges: [
            ...[...this.lists.values()].map(list =>
              scope(SyncScopeKind.ShoppingList, list.id),
            ),
            ...(kinds.includes(SyncScopeKind.User)
              ? [scope(SyncScopeKind.User, USER.id)]
              : []),
          ],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      };
    },

    UserFeedChanges: variables => {
      const input = record(variables.input);
      const scopes = Array.isArray(input.scopes) ? input.scopes : [];
      return {
        syncChanges: scopes.map(entry => {
          const { id, cursor } = record(entry);
          const status =
            id !== USER.id
              ? SyncPageStatus.Unavailable
              : cursor === this.cursor()
              ? SyncPageStatus.Current
              : SyncPageStatus.ResyncRequired;
          return {
            scope: { id },
            status,
            cursor: status === SyncPageStatus.Current ? this.cursor() : null,
            hasMore: false,
            changed: [],
            removed: [],
            applied: [],
          };
        }),
      };
    },

    UserFeedSnapshot: variables => ({
      syncSnapshots: {
        endCursor: null,
        hasMore: false,
        scopes: scopeIdsOf(variables).map(id =>
          id === USER.id
            ? {
                id,
                status: SyncPageStatus.Current,
                cursor: this.cursor(),
                hasMore: false,
                rows: [
                  { __typename: 'User', id: USER.id },
                  ...this.usualStoreList(),
                  ...this.dismissalList(),
                ],
              }
            : unavailable(id),
        ),
      },
    }),

    // A position that is not the latest is read in full: the simplest feed
    // the protocol allows.
    ListFeedChanges: variables => {
      const input = record(variables.input);
      const scopes = Array.isArray(input.scopes) ? input.scopes : [];
      return {
        syncChanges: scopes.map(entry => {
          const { id, cursor } = record(entry);
          const listId = typeof id === 'string' ? id : '';
          const status = !this.lists.has(listId)
            ? SyncPageStatus.Unavailable
            : cursor === this.cursor()
            ? SyncPageStatus.Current
            : SyncPageStatus.ResyncRequired;
          return {
            scope: { id: listId },
            status,
            cursor: status === SyncPageStatus.Current ? this.cursor() : null,
            hasMore: false,
            changed: [],
            removed: [],
            applied: [],
          };
        }),
      };
    },

    ListFeedSnapshot: variables => ({
      syncSnapshots: {
        endCursor: null,
        hasMore: false,
        scopes: scopeIdsOf(variables).map(id => {
          const list = this.lists.get(id);
          return list
            ? {
                id,
                status: SyncPageStatus.Current,
                cursor: this.cursor(),
                hasMore: false,
                rows: [
                  {
                    ...this.listRow(list),
                    homeId: null,
                    status: ListStatus.Active,
                  },
                  ...this.linesOf(list.id).map(line => this.lineRow(line)),
                ],
              }
            : unavailable(id);
        }),
      },
    }),
  };

  /** The transport: what the device's requests reach. */
  readonly link = new ApolloLink(
    (operation: ApolloLink.Operation) =>
      new Observable<ApolloLink.Result>(observer => {
        const name = operation.operationName ?? '';
        this.requests.set(name, (this.requests.get(name) ?? 0) + 1);
        let open = true;
        const answer = (result: ApolloLink.Result) =>
          queueMicrotask(() => {
            if (!open) return;
            observer.next(result);
            observer.complete();
          });
        if (!this.reachable) {
          queueMicrotask(() => {
            if (open)
              observer.error(new NetworkRequestError('Network request failed'));
          });
          return () => {
            open = false;
          };
        }
        if (
          operation.query.definitions.some(
            definition =>
              definition.kind === 'OperationDefinition' &&
              definition.operation === 'mutation',
          )
        ) {
          this.changed();
        }
        const handler = this.handlers[name];
        if (!handler) {
          queueMicrotask(() =>
            observer.error(new Error(`The harness server answers no ${name}`)),
          );
          return () => {
            open = false;
          };
        }
        const refusal = this.refusals.get(name);
        const rootField = ROOT_FIELD[name];
        let data: unknown;
        if (refusal && rootField) {
          this.refusals.delete(name);
          data = { [rootField]: refusal };
        } else {
          data = handler(operation.variables, idempotencyKeyOf(operation));
        }
        const lost = this.lostReplies.get(name);
        if (lost) {
          this.lostReplies.delete(name);
          lost();
          return () => {
            open = false;
          };
        }
        const completed = completeAnswer(
          operation.query,
          operation.variables,
          data,
        );
        const result: ApolloLink.Result = {
          data: isRecord(completed) ? completed : null,
        };
        const hold = this.held.find(entry => entry.name === name);
        if (hold) {
          this.held.splice(this.held.indexOf(hold), 1);
          this.withheld += 1;
          hold.received();
          void hold.released.then(() => {
            this.withheld -= 1;
            if (open) {
              observer.next(result);
              observer.complete();
            }
            hold.delivered();
          });
          return () => {
            open = false;
          };
        }
        answer(result);
        return () => {
          open = false;
        };
      }),
  );
}

/** What the person sees of one line. */
export interface ShownLine {
  id: string;
  itemName: string;
  quantity: number;
  category: string | null;
  aisle: StoreDepartment;
  isPurchased: boolean;
}

const NO_LABELS = { brand: '', store: '', netWeightUnit: '' };

/** The list as its screens use it: the lines, and what can be done to them. */
export function useListUnderTest(listId: string) {
  const { state: items } = usePaginatedShoppingItems({ listId });
  const { toggleBought } = usePurchaseListLine();
  const { addItem } = useAddShoppingItem({ listId });
  const { removeItem } = useRemoveShoppingItem({ listId });
  const { updateItem } = useShoppingListItemWrites(listId, undefined);
  const { createShoppingList } = useCreateShoppingList('Not created');
  const { lists } = useShoppingListsLite();
  const { deleteShoppingList, deleteShoppingLists } = useDeleteShoppingList();
  const notSaved = useChangesNotSaved();
  const pendingCount = usePendingMutationCount();
  // The person's own usual stores: they hold no household here.
  const { stores } = useUsualStores(null);
  const storeWrites = useUsualStoreWrites(null);
  const notSuggested = useNotSuggested(SuggestionSurface.Shopping, listId);
  const { dismissSuggestion } = useSuggestionDismissal(
    SuggestionSurface.Shopping,
  );
  const shown = (purchased: boolean) =>
    (purchased ? items.purchased : items.unpurchased).items.map(
      (node): ShownLine => ({
        id: node.id,
        itemName: node.itemName ?? '',
        quantity: node.quantity ?? 0,
        category: node.categoryName ?? null,
        aisle: node.storeDepartment,
        isPurchased: node.purchaseInfo.isPurchased,
      }),
    );
  const lines = [...shown(false), ...shown(true)];
  /** The edit form's save, from the line as the list shows it. */
  const editLine = (id: string, edit: LineEdit) => {
    if (!lines.some(shownLine => shownLine.id === id)) {
      throw new Error(`The list shows no line ${id}`);
    }
    return updateItem(id, edit, NO_LABELS, () => {});
  };
  return {
    loading: items.loading,
    toBuy: shown(false),
    bought: shown(true),
    lines,
    pendingCount,
    notSaved,
    toggleItem: toggleBought,
    addItem,
    removeItem,
    editLine,
    createList: (name: string) => createShoppingList({ name }),
    /** The names of the lists the overview shows. */
    lists: lists.map(list => list.name),
    deleteList: deleteShoppingList,
    deleteLists: deleteShoppingLists,
    /** The names of the person's usual stores, once their account is read. */
    stores: (stores ?? []).map(
      ({ choice }) => choice.store?.name ?? choice.chain?.name ?? '',
    ),
    addStore: storeWrites.add,
    removeStore: storeWrites.remove,
    /** The items the add sheet leaves out of this list's suggestions. */
    notSuggested: [...notSuggested].sort(),
    dismissSuggestion,
  };
}

export type ListView = ReturnType<typeof useListUnderTest>;

const summary = (view: ListView | null) =>
  view
    ? {
        loading: view.loading,
        toBuy: view.toBuy.map(line => `${line.itemName} x${line.quantity}`),
        bought: view.bought.map(line => `${line.itemName} x${line.quantity}`),
      }
    : 'nothing rendered';

/**
 * Waits out the feed's passes, including one a pass leaves owed. A pass
 * waiting on an answer the server holds back ends when it is delivered.
 */
async function settleFeed(server: ListServer): Promise<void> {
  let pass: ReturnType<typeof feedEngine.whenSettled>;
  do {
    if (server.withholds) return;
    pass = feedEngine.whenSettled();
    await pass;
  } while (pass !== feedEngine.whenSettled());
}

let fetchBefore: typeof globalThis.fetch | undefined;

/**
 * The API's `/health` answers that it is up, as the breaker probes it after a
 * failed request; any other fetch fails, naming its URL.
 */
function answerHealth(): void {
  if (fetchBefore !== undefined) return;
  fetchBefore = globalThis.fetch;
  const healthUrl = getHealthUrl();
  globalThis.fetch = input => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
        ? input.href
        : input.url;
    return url === healthUrl
      ? Promise.resolve(new Response('{"status":"ok"}', { status: 200 }))
      : Promise.reject(
          new Error(`The device fetched ${url}, which no test answers`),
        );
  };
}

function restoreFetch(): void {
  if (fetchBefore === undefined) return;
  globalThis.fetch = fetchBefore;
  fetchBefore = undefined;
}

export class ListSyncHarness {
  readonly server = new ListServer();
  /** The feed kinds the app reads: the lists', and the account's when asked. */
  private readonly kinds: SyncScopeKind[];
  readonly log = operationLog();
  /** Where the app's own link chain sends: this server, every request logged. */
  private readonly transport = ApolloLink.from([
    this.log.link,
    this.server.link,
  ]);
  client!: ApolloClient;
  private rendered: RenderHookResult<ListView, object> | null = null;
  private latest: ListView | null = null;
  /** Every render, in order, for what must hold "throughout". */
  readonly renders: ListView[] = [];
  private readonly waiters = new Set<{
    ok: (view: ListView) => boolean;
    done: () => void;
  }>();

  constructor({ account = false }: { account?: boolean } = {}) {
    this.kinds = account
      ? [SyncScopeKind.ShoppingList, SyncScopeKind.User]
      : [SyncScopeKind.ShoppingList];
    answerHealth();
    storage.clearAll();
    queueStore.invalidateCache();
    jest.spyOn(storage, 'isReady').mockReturnValue(true);
    registerQueueFailureHandler();
  }

  /** Signed in and online, the list open. */
  async boot(listId = LIST_ID): Promise<void> {
    this.signIn();
    this.client = createApolloClient({ transport: this.transport });
    await this.open(listId);
  }

  /** What the hooks rendered last. */
  get view(): ListView {
    if (!this.latest) throw new Error('The list has not rendered');
    return this.latest;
  }

  private saw(view: ListView): void {
    this.latest = view;
    this.renders.push(view);
    for (const waiter of [...this.waiters]) {
      if (waiter.ok(view)) waiter.done();
    }
  }

  /** Opens a list's screens over the current client. */
  async open(listId = LIST_ID): Promise<void> {
    this.rendered?.unmount();
    this.latest = null;
    // As launch's restore step does, where it ran before this client.
    restoreReplica(
      REPLICA_SCOPES,
      ROW_MUTATORS,
      showReplicaIn(this.client.cache),
    );
    await act(async () => {
      feedEngine.start(this.kinds);
      await settleFeed(this.server);
    });
    if (!heldReplicaWrites()) throw new Error('The replica did not open');
    const client = this.client;
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(ApolloProvider, { client, children });
    let thrown: unknown;
    try {
      this.rendered = renderHook(
        () => {
          try {
            const view = useListUnderTest(listId);
            useEffect(() => this.saw(view));
            return view;
          } catch (error) {
            thrown = error;
            throw error;
          }
        },
        { wrapper },
      );
    } catch (error) {
      // The renderer unmounts on a render error and reports only that.
      throw thrown ?? error;
    }
    await this.until(view => !view.loading, 'the list loaded');
  }

  /** Renders `hook` over this device's client, beside the list. */
  renderBeside<T>(hook: () => T) {
    const client = this.client;
    const Stack = inAStack();
    return renderHook(hook, {
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(ApolloProvider, {
          client,
          children: createElement(Stack, { children }),
        }),
    });
  }

  /** Resolves, inside `act`, once a render satisfies `ok`. */
  async until(ok: (view: ListView) => boolean, what: string): Promise<void> {
    await act(async () => {
      await withDeadline(
        done => {
          if (this.latest && ok(this.latest)) {
            done();
            return () => undefined;
          }
          const waiter = { ok, done };
          this.waiters.add(waiter);
          return () => this.waiters.delete(waiter);
        },
        () =>
          `${what} never showed; last render: ${JSON.stringify(
            summary(this.latest),
          )}`,
      );
    });
  }

  /**
   * Starts an action whose answer may never come, as a send whose reply is
   * lost. An `act` left open for it would hold every later render.
   */
  begin(action: (view: ListView) => Promise<unknown>): void {
    act(() => {
      void action(this.view);
    });
  }

  /** Runs one action the person takes, letting what it starts render. */
  async act<T>(action: (view: ListView) => Promise<T>): Promise<T> {
    let result: T | undefined;
    await act(async () => {
      result = await action(this.view);
    });
    return result as T;
  }

  offline(): void {
    act(() => {
      useStore.setState({ isOnline: false, apiReachable: false });
    });
  }

  /**
   * Back online, and the queue sent as the app sends it on reconnect. With
   * `send: false` the queue holds on, so a read can land before it is sent.
   */
  async online({ send = true }: { send?: boolean } = {}): Promise<void> {
    act(() => {
      useStore.setState({ isOnline: true, apiReachable: true });
    });
    if (send) await this.drain();
  }

  /** Sends what the queue holds, as a drain does, and the pull it starts. */
  async drain(): Promise<void> {
    await act(async () => {
      await queueManager.processQueue();
      await queueManager.whenIdle();
      await settleFeed(this.server);
    });
  }

  /** The feed's full read of the list, sent now and answered only when told. */
  async lateRead(listId = LIST_ID): Promise<{ release: () => Promise<void> }> {
    const held = this.server.holdNextAnswer(ListFeedSnapshotDocument);
    act(() => {
      feedEngine.refresh(SyncScopeKind.ShoppingList, listId);
    });
    await held.received;
    return held;
  }

  /** Hands over a held answer, and lets what it changes render. */
  async deliver(held: { release: () => Promise<void> }): Promise<void> {
    await act(async () => {
      await held.release();
      await settleFeed(this.server);
    });
  }

  /** The device asks the server again for what is on screen, as a resync does. */
  async receive(): Promise<void> {
    await act(async () => {
      feedEngine.catchUp();
      await settleFeed(this.server);
    });
  }

  /**
   * The app is gone and opens again: only storage is left. The new client
   * restores the saved cache, and the queue's writes over it, as a launch does.
   */
  async restart(listId = LIST_ID): Promise<void> {
    flushCachePersistence();
    this.rendered?.unmount();
    this.rendered = null;
    feedEngine.stop();
    clearPositions();
    endReplicaProcess();
    queueStore.invalidateCache();
    queueStore.setCurrentUserId(USER.id);
    this.client = createApolloClient({ transport: this.transport });
    const saved = apolloCachePersistence.load();
    if (saved) this.client.cache.restore(saved);
    pendingWritesOf(this.client.cache).restore(queueStore.getPendingWrites());
    await this.open(listId);
  }

  /** The session ends without the person signing out: a token the server refused. */
  async endSession(): Promise<void> {
    await act(async () => {
      await useStore.getState().endSession('refresh_rejected');
    });
  }

  /** Signs in as `user`, as a sign-in hands its user to the queue. */
  signIn(user = USER): void {
    act(() => {
      useStore.getState().setAuth(user, ACCESS_TOKEN, 'refresh-token');
      useStore.getState().setNavigationState('main_app');
      useStore.setState({ isOnline: true, apiReachable: true });
    });
    queueManager.onUserChange(user.id);
  }

  /** The person signs out. */
  async signOut(): Promise<void> {
    await act(async () => {
      await authService.logout();
    });
  }

  /** Changes the server would not take, as "Changes not saved" lists them. */
  refused() {
    return queueStore.getRefused();
  }

  async stop(): Promise<void> {
    this.rendered?.unmount();
    this.rendered = null;
    feedEngine.stop();
    clearPositions();
    resetSessionScopedStores();
    endReplicaProcess();
    // A drain the test scheduled would otherwise run in the next one.
    queueManager.cancelPendingDrain();
    await queueManager.whenIdle();
    flushCachePersistence();
    queueStore.clearQueueForUser(USER.id);
    queueStore.clearQueueForUser(OTHER_USER.id);
    storage.clearAll();
    restoreFetch();
  }
}
