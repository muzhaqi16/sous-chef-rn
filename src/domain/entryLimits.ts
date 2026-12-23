/** The most any entered quantity may be, in any unit, list or stock: the API's cap. */
export const MAX_QUANTITY = 999_999;

/** The most any amount of money may be, in any currency: the API's cap. */
export const MAX_MONEY = 999_999_999;

/** A shopping line's notes, as the API holds them. */
export const MAX_SHOPPING_NOTE_LENGTH = 500;

/** A person's notes on a recipe they saved, as the API holds them. */
export const MAX_SAVED_RECIPE_NOTE_LENGTH = 1000;

/** One tag, trimmed, wherever tags are kept. */
export const MAX_TAG_LENGTH = 50;

/** Tags on a recipe, a saved recipe, a home or a list. */
export const MAX_TAGS = 10;

/** Tags on a meal template. */
export const MAX_TEMPLATE_TAGS = 20;
