import {
  useLocalWrite,
  type WriteSettle,
} from '#apollo/pendingWrites/useLocalWrite';
import { deleteHomeItemPhotoWrite } from './localWrites';

/** A household's photo of an item cleared: its entries show the catalog's again at once. */
export function useClearHomeItemPhoto(settle: WriteSettle) {
  const clear = useLocalWrite(deleteHomeItemPhotoWrite, settle);

  const clearPhoto = (homeId: string, itemId: string) =>
    clear.send({ input: { homeId, itemId } });

  return { clearPhoto };
}
