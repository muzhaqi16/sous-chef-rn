/** A site's own page data in its keywords: "contentId: 0cc6…", "locale: US". */
const PAGE_DATA = /^[a-z][\w-]*:/i;

/**
 * The tags a recipe shows. An import takes the page's keywords as its tags, so
 * one read from a page leaves out those that are the site's own data.
 */
export const shownTags = (
  tags: readonly string[],
  sourceUrl: string | null,
): readonly string[] =>
  sourceUrl ? tags.filter(tag => !PAGE_DATA.test(tag.trim())) : tags;
