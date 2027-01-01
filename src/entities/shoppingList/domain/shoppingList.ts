import type { Money } from '#domain/money';
import type { ListOwnership } from './collaborator';

/** A list of things to buy, the person's own or a home's. */
export interface ShoppingList {
  readonly id: string;
  readonly name: string;
  /** The currency its prices are in; null records them in the account's. */
  readonly currencyCode: string | null;
  /** Whether recording a line asks what it cost. */
  readonly tracksPrices: boolean;
}

/** The longest name the API keeps. */
export const MAX_LIST_NAME_LENGTH = 100;

/** A name the app writes for a list, cut to what the API keeps. */
export const listNameOf = (text: string): string =>
  text.slice(0, MAX_LIST_NAME_LENGTH).trim();

/** Where a list is in its life; a template is a list kept to copy. */
export type ListStatus =
  | 'ACTIVE'
  | 'ARCHIVED'
  | 'CANCELLED'
  | 'COMPLETED'
  | 'PAUSED'
  | 'TEMPLATE';

/**
 * Completed or archived: kept to look back on among the archived lists, and
 * offered nowhere a list is picked to shop from or add to.
 */
export const isInArchive = ({ status }: { status: ListStatus }): boolean =>
  status === 'COMPLETED' || status === 'ARCHIVED';

/** A list as the account's lists show it: its counts and owners, no lines. */
export interface ListSummary {
  readonly id: string;
  readonly name: string;
  readonly status: ListStatus;
  readonly completedAt: string | null;
  readonly isDefault: boolean;
  readonly totalItems: number;
  readonly completedItems: number;
  readonly homeId: string | null;
  readonly home: { readonly id: string; readonly name: string } | null;
  readonly ownerships: readonly ListOwnership[];
}

/** The store a list is planned for, and the chain it belongs to. */
export interface ListStore {
  readonly id: string;
  readonly name: string;
  readonly chain: { readonly id: string; readonly name: string } | null;
}

/** A list as its screens show it, without its lines or its people. */
export interface ListDetail extends ShoppingList {
  readonly description: string | null;
  readonly status: ListStatus;
  readonly isDefault: boolean;
  readonly isPublic: boolean;
  readonly homeId: string | null;
  readonly home: { readonly id: string; readonly name: string } | null;
  readonly totalItems: number;
  readonly completedItems: number;
  readonly canMoveToPantry: boolean;
  /** The most it should cost; null sets no limit. */
  readonly budget: Money | null;
  /** The amount recorded as spent when it was completed; null until one is. */
  readonly totalCost: Money | null;
  readonly targetStore: ListStore | null;
  readonly completedAt: string | null;
  readonly isRecurring: boolean;
  readonly recurringPattern: RepeatPattern | null;
  /** The day it next repeats on, as `YYYY-MM-DD`. */
  readonly nextRecurringDate: string | null;
  readonly isReminderEnabled: boolean;
  /** The day it reminds on, as `YYYY-MM-DD`. */
  readonly reminderDate: string | null;
  readonly shareCode: string | null;
  /** The link that opens the list for whoever is sent it. */
  readonly shareLink: string | null;
  readonly templateName: string | null;
}

/** A list the person makes; the device mints its id. */
export interface NewShoppingList {
  readonly name: string;
  readonly description?: string | null;
  readonly isDefault?: boolean | null;
  readonly homeId?: string | null;
  readonly tags?: readonly string[] | null;
  readonly budget?: Money | null;
  /** The meal plan it is made for. */
  readonly mealPlanId?: string | null;
}

/** How often a list repeats, as the server names it. */
export type RepeatPattern =
  | 'BIWEEKLY'
  | 'CUSTOM'
  | 'DAILY'
  | 'MONTHLY'
  | 'WEEKLY';
