import { sha256 } from 'js-sha256';

/**
 * The id the server gives a row it copies under a new parent, by the kind's
 * `prefix`. The device gives its copy the same one, so a change made before the
 * server answers names the right row.
 */
export const copiedRowId = (
  prefix: string,
  parentId: string,
  sourceId: string,
): string => `${prefix}${sha256(`${parentId}:${sourceId}`).slice(0, 31)}`;
