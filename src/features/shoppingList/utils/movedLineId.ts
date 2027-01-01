import { copiedRowId } from '#utils/copiedRowId';

/** The id of a line moved to another list as its list is completed. */
export const movedLineId = (targetListId: string, lineId: string): string =>
  copiedRowId('l', targetListId, lineId);
