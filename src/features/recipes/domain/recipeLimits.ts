/** The API's bounds on a recipe and on what is written about one. */
export const MAX_RECIPE_NAME_LENGTH = 255;

/** A recipe's description, and its tips. */
export const MAX_RECIPE_TEXT_LENGTH = 2000;

export const MAX_RECIPE_AUTHOR_LENGTH = 255;

export const MAX_RECIPE_STEPS = 100;

export const MAX_STEP_LENGTH = 4096;

export const MAX_STEP_SECTION_LENGTH = 255;

/** Text a capture reads. */
export const MAX_CAPTURE_TEXT = 20_000;

/** The pages one capture reads, as `createRecipeCapture` takes them. */
export const MAX_CAPTURE_PHOTOS = 3;

/** A review's comment. */
export const MAX_REVIEW_LENGTH = 2000;

/** A folder of saved recipes, which its name alone makes. */
export const MAX_RECIPE_FOLDER_LENGTH = 255;

/** A person's notes on a recipe they saved, and on one they cooked. */
export const MAX_SAVED_RECIPE_NOTE_LENGTH = 1000;
export const MAX_COOK_NOTE_LENGTH = 1000;
