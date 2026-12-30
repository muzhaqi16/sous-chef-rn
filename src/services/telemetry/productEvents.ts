import { SOURCE_LABELS, MEDIUM_LABELS } from '#domain/acquisition';
import { GUIDE_ITEMS, TOUR_IDS, TOUR_STEP_IDS } from '#domain/guides';
import { PANTRY_ACCURACIES } from '#domain/pantryCheck';

interface OneOf<Value extends string> {
  readonly kind: 'oneOf';
  readonly values: readonly Value[];
}
interface Of<Kind extends 'flag' | 'count' | 'id' | 'trace'> {
  readonly kind: Kind;
}
interface Optional {
  readonly optional: true;
}
interface OnRecord {
  readonly onRecord: true;
}

/** What one property of an event may hold, and whether the count carries it. */
export type EventProperty = (
  | OneOf<string>
  | Of<'flag' | 'count'>
  | (Of<'id' | 'trace'> & OnRecord)
) &
  Partial<Optional & OnRecord>;

const oneOf = <Value extends string>(...values: Value[]): OneOf<Value> => ({
  kind: 'oneOf',
  values,
});
const flag: Of<'flag'> = { kind: 'flag' };
/** A whole number: itself on the record, its range on the count. */
const count: Of<'count'> = { kind: 'count' };
/** An identifier, which `anonymize.ts` takes off a record made without consent. */
const id: Of<'id'> & OnRecord = { kind: 'id', onRecord: true };
/** What support traces a refusal by: its error codes or log ids, joined. */
const trace: Of<'trace'> & OnRecord = { kind: 'trace', onRecord: true };

const optional = <Property extends EventProperty>(
  property: Property,
): Property & Optional => ({ ...property, optional: true });
/** Left off the count, where each value is a series for every version. */
const onRecord = <Property extends EventProperty>(
  property: Property,
): Property & OnRecord => ({ ...property, onRecord: true });

const theme = oneOf('light', 'dark');
const source = oneOf(...SOURCE_LABELS);
const tour = onRecord(oneOf(...TOUR_IDS));
const tourStep = onRecord(oneOf(...TOUR_STEP_IDS));
const inviteMethod = oneOf('link', 'code', 'email');
const scanSource = optional(oneOf('pantry', 'shoppingList', 'storeMode'));
const suggestion = {
  surface: oneOf('today', 'recipes'),
  /** The person's recipe filters were on. */
  filtered: flag,
};

/**
 * Every product event and what it may carry. A name, property or value that is
 * not here fails the type check, and an undeclared property is never sent:
 * no name, email, price, place or free text has a kind to travel as.
 */
export const PRODUCT_EVENTS = {
  // ── The app ──
  app_telemetry_initialized: { enabled_transports: onRecord(count) },
  app_state_change: {
    state: oneOf('active', 'inactive', 'background', 'unknown'),
  },
  screen_ready: {
    screen_name: onRecord(
      oneOf(
        'LoginScreen',
        'MealPlanMain',
        'PantryMain',
        'ProfileScreen',
        'RecipeMain',
        'ShoppingListMain',
        'StoreMode',
      ),
    ),
    home_id: optional(id),
    pantry_id: optional(id),
    list_id: optional(id),
    plan_id: optional(id),
    item_count: optional(onRecord(count)),
    purchased_count: optional(onRecord(count)),
    discovery_count: optional(onRecord(count)),
    line_count: optional(onRecord(count)),
    aisle_count: optional(onRecord(count)),
    cart_count: optional(onRecord(count)),
    has_pantries: optional(onRecord(flag)),
    has_lists: optional(onRecord(flag)),
    has_plans: optional(onRecord(flag)),
    has_profile: optional(onRecord(flag)),
    has_avatar: optional(onRecord(flag)),
    biometric_available: optional(onRecord(flag)),
  },
  theme_changed: { from: optional(theme), to: optional(theme) },

  // ── Account and growth ──
  install_attributed: {
    acq_source: source,
    acq_medium: oneOf(...MEDIUM_LABELS),
  },
  signup_completed: { method: oneOf('email_password'), acq_source: source },
  onboarding_step_reached: {
    step: oneOf('Household', 'Dietary', 'Receipt', 'OnboardingComplete'),
  },
  onboarding_completed: { acq_source: source },
  activation_reached: { acq_source: source },
  home_invite_shared: { method: inviteMethod },
  list_invite_shared: { method: inviteMethod },
  home_joined: { method: inviteMethod },
  list_joined: { method: inviteMethod },
  list_share_offer_shown: {},
  list_share_offer_taken: {},
  device_profile_started: {},
  device_profile_left: {
    to: oneOf('account', 'deleted', 'uploaded'),
    sent: optional(onRecord(count)),
    refused: optional(onRecord(count)),
  },
  forgot_password_clicked: {},
  signup_navigation_clicked: {},
  avatar_upload_clicked: {},
  logout_clicked: {},
  delete_account_clicked: {},

  // ── Getting started and tours ──
  getting_started_item_done: { item: oneOf(...GUIDE_ITEMS) },
  tour_step_viewed: {
    tour_id: tour,
    feature_id: tourStep,
    started_by_user: flag,
  },
  tour_step_completed: {
    tour_id: tour,
    feature_id: tourStep,
    via: oneOf('next', 'target', 'action'),
  },
  tour_completed: { tour_id: tour },
  tour_dismissed: {
    tour_id: tour,
    feature_id: tourStep,
    reason: oneOf('end', 'not_now'),
  },
  tour_target_timeout: { tour_id: tour, feature_id: tourStep },

  // ── Receipts and barcodes ──
  receipt_scan_started: { via: oneOf('scanner', 'camera', 'library') },
  receipt_review_reached: { lines: count },
  /** The review closed with nothing of the receipt added. */
  receipt_review_left: { lines: count },
  /** Once a receipt, as its first lines go in. */
  receipt_checked_in: { lines: count, state: oneOf('recorded', 'queued') },
  receipt_check_in_lines_failed: {
    failed_count: count,
    failed_codes: trace,
    failed_error_ids: trace,
  },
  receipt_stock_check_shown: { foods: count },
  receipt_stock_check_taken: { foods: count },
  receipt_stock_check_saved: { foods_checked: count, foods_gone: count },
  barcode_scan_opened: { source: scanSource },
  /** Each lookup's result; `failed`: it gave no answer, offline included. */
  barcode_scanned: {
    source: scanSource,
    result: oneOf('matched', 'unmatched', 'failed'),
  },
  /** A pantry's scan list saved; `corrected` and `unnamed` count its products. */
  scan_list_saved: {
    packages: count,
    corrected: onRecord(count),
    unnamed: onRecord(count),
  },
  scan_list_discarded: { packages: count },

  // ── The pantry ──
  add_pantry_item_clicked: {},
  delete_pantry_item_success: { item_id: id },
  gone_offer_shown: {},
  gone_offer_taken: {},
  /** Today's question on how close the pantry is to the kitchen. */
  pantry_check_shown: {},
  pantry_check_answered: { answer: oneOf(...PANTRY_ACCURACIES) },
  pantry_check_dismissed: {},
  /** A count saved: which way the stock went, and where any extra came from. */
  stock_counted: {
    where: oneOf('item', 'stock_check'),
    went: oneOf('up', 'down', 'nowhere'),
    extra: oneOf('none', 'here', 'dated', 'bought'),
  },
  /** An amount saved where the package's level was offered for it. */
  package_amount_stated: {
    where: oneOf('stock_check', 'use', 'waste'),
    by: oneOf('level', 'typed', 'preset'),
  },

  // ── The shopping list ──
  add_item_clicked: { list_id: id },
  add_item_from_tab_bar: {
    list_id: id,
    source: optional(oneOf('tutorial')),
  },
  toggle_item_purchase: { item_id: id },
  toggle_item_purchase_success: {},
  delete_item: { item_id: id },
  delete_item_success: {},
  shopping_item_quantity_updated: { item_id: id },
  item_purchased: {
    store_source: oneOf('picked', 'trip', 'list', 'lastUsed', 'none'),
  },
  purchase_store_corrected: { item_count: count },
  shop_here: {},
  store_mode_item_ticked: { via: oneOf('tap', 'price_sheet', 'scan') },
  /** Store mode's Done with something in the cart, or the list marked complete. */
  shop_finished: {
    from: oneOf('store_mode', 'list'),
    bought: count,
    left: count,
  },
  shopping_item_moved_to_pantry: {
    shopping_list_id: id,
    pantry_id: id,
    remove_from_list: flag,
  },
  batch_move_purchased_to_pantry: {
    shopping_list_id: id,
    state: oneOf('recorded', 'queued'),
    moved_count: count,
    already_in_pantry_count: onRecord(count),
    failed_count: count,
    failed_codes: trace,
    failed_error_ids: trace,
  },

  // ── Planning ──
  meal_plan_duplicated: {
    meal_plan_id: id,
    copied_meals: count,
    skipped_meals: count,
  },
  meal_plan_created_from_template: { template_id: id, copied_meals: count },
  template_created_from_meal_plan: { meal_plan_id: id, copied_meals: count },
  shopping_list_generated_from_meal_plan: {
    meal_plan_id: id,
    pantry_check: oneOf('matched', 'partial', 'none', 'off'),
    added_to_existing: flag,
    derived_lines: count,
    at_home: onRecord(count),
    to_check: onRecord(count),
  },
  list_stock_check_shown: { foods: count },
  list_stock_check_taken: { foods: count },
  list_stock_check_saved: { foods_checked: count, foods_taken_off: count },
  week_planned: {
    nights: count,
    dinners: count,
    saved_dinners: onRecord(count),
    swaps: onRecord(count),
    is_first_week: flag,
  },
  week_list_made: { dinners: count, lines: count },

  // ── Recipes and cooking ──
  /** One visit to a screen that had suggestions on it. */
  recipe_suggestions_shown: suggestion,
  recipe_suggestion_opened: suggestion,
  recipe_suggestion_cooked: suggestion,
  /**
   * A cook recorded. What it took from the pantry, and `failed_count`, the
   * ingredients it took nothing for, are absent where no answer states them;
   * the sheet's own two counts, where it showed no lines.
   */
  recipe_consumption_confirmed: {
    recipe_id: id,
    pantry_id: id,
    started_from: oneOf('today', 'plan'),
    state: oneOf('recorded', 'queued'),
    consumed_count: optional(count),
    failed_count: optional(count),
    looked_count: optional(onRecord(count)),
    changed_count: optional(onRecord(count)),
  },
};

export type ProductEvent = keyof typeof PRODUCT_EVENTS;

type ValueOf<Property> = Property extends {
  values: readonly (infer Value)[];
}
  ? Value
  : Property extends { kind: 'flag' }
  ? boolean
  : Property extends { kind: 'count' }
  ? number
  : Property extends { kind: 'trace' }
  ? string
  : string | null | undefined;

type OptionalIn<Declared> = {
  [Name in keyof Declared]: Declared[Name] extends { optional: true }
    ? Name
    : never;
}[keyof Declared];

/** The properties `Event` takes, as its call site states them. */
export type EventProperties<Event extends ProductEvent> = {
  [Name in Exclude<
    keyof (typeof PRODUCT_EVENTS)[Event],
    OptionalIn<(typeof PRODUCT_EVENTS)[Event]>
  >]: ValueOf<(typeof PRODUCT_EVENTS)[Event][Name]>;
} & {
  [Name in OptionalIn<(typeof PRODUCT_EVENTS)[Event]>]?: ValueOf<
    (typeof PRODUCT_EVENTS)[Event][Name]
  >;
};

/** `trackEvent`'s arguments past the name: none for an event that carries nothing. */
export type EventArguments<Event extends ProductEvent> =
  Event extends ProductEvent
    ? keyof (typeof PRODUCT_EVENTS)[Event] extends never
      ? []
      : Partial<EventProperties<Event>> extends EventProperties<Event>
      ? [properties?: EventProperties<Event>]
      : [properties: EventProperties<Event>]
    : never;

/** The range a `count` is labelled by. */
const rangeOf = (value: number): string => {
  if (value <= 0) return '0';
  if (value <= 3) return '1-3';
  return value <= 10 ? '4-10' : '11+';
};

const labelOf = (value: unknown): string | null => {
  if (typeof value === 'number') return rangeOf(value);
  return typeof value === 'string' || typeof value === 'boolean'
    ? String(value)
    : null;
};

/** What an event sends: its record's fields and its count's labels, both only as declared. */
export function declaredOnly(
  event: ProductEvent,
  properties: Record<string, unknown>,
): { fields: Record<string, unknown>; labels: Record<string, string> } {
  const declared: Record<string, EventProperty> = PRODUCT_EVENTS[event];
  const fields: Record<string, unknown> = {};
  const labels: Record<string, string> = { event_name: event };
  for (const [name, property] of Object.entries(declared)) {
    const value = properties[name];
    if (value === undefined) continue;
    fields[name] = value;
    const label = property.onRecord ? null : labelOf(value);
    if (label !== null) labels[name] = label;
  }
  fields.event_name = event;
  return { fields, labels };
}
