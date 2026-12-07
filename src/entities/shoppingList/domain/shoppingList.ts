import type { Money } from '#domain/money';

/** A list of things to buy, the person's own or a home's. */
export interface ShoppingList {
  readonly id: string;
  readonly name: string;
  /** The currency its prices are in; null records them in the account's. */
  readonly currency: string | null;
  /** Whether recording a line asks what it cost. */
  readonly tracksPrices: boolean;
}

/** Where a list is in its life; a template is a list kept to copy. */
export type ListStatus =
  | 'ACTIVE'
  | 'ARCHIVED'
  | 'CANCELLED'
  | 'COMPLETED'
  | 'PAUSED'
  | 'TEMPLATE';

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
  readonly targetStore: ListStore | null;
  readonly completedShopDate: string | null;
  readonly isRecurring: boolean;
  readonly recurringPattern: RepeatPattern | null;
  readonly nextRecurringDate: string | null;
  readonly reminderEnabled: boolean;
  readonly reminderDate: string | null;
  readonly shareCode: string | null;
  /** The link that opens the list for whoever is sent it. */
  readonly shareLink: string | null;
  readonly templateName: string | null;
  /** The template this list was made from. */
  readonly basedOnTemplate: {
    readonly id: string;
    readonly name: string;
  } | null;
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
