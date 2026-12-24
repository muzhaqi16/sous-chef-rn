import { MAX_TAGS } from '#domain/entryLimits';

/** The tag a draft adds, trimmed; null when blank, held already or one too many. */
export const tagToAdd = (
  tags: readonly string[],
  draft: string,
  maxTags = MAX_TAGS,
): string | null => {
  const tag = draft.trim();
  return tag && !tags.includes(tag) && tags.length < maxTags ? tag : null;
};
