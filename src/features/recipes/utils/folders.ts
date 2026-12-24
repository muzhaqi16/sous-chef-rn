/** The folder a save files a recipe in when it names none, as the server does. */
export const DEFAULT_RECIPE_FOLDER = 'Favorites';

/**
 * Folders the user cannot rename or delete — `Favorites` is server-maintained
 * for every account. Lives here rather than in the generic `FolderPicker`,
 * which must not carry one feature's vocabulary.
 */
export const PROTECTED_RECIPE_FOLDERS = [DEFAULT_RECIPE_FOLDER];

/** Each label once, in alphabetical order whatever its case. */
export const sortedLabels = (labels: Iterable<string>): string[] =>
  [...new Set(labels)].sort((a, b) =>
    a.toLowerCase().localeCompare(b.toLowerCase()),
  );

/** A recipe sheet's folders, each once: the default first, the rest as given. */
export const defaultFolderFirst = (folders: readonly string[]): string[] => [
  ...new Set([DEFAULT_RECIPE_FOLDER, ...folders]),
];

/** What a person can do to a folder. */
export type FolderAction = 'rename' | 'delete';
