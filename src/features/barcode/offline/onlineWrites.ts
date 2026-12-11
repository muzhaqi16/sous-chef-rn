import { CreateItemDocument } from '#operations/item/item.generated';
import {
  defineOnlineWrite,
  type OnlineWrite,
} from '#apollo/pendingWrites/defineOnlineWrite';

export const BARCODE_ONLINE_WRITES: readonly OnlineWrite[] = [
  defineOnlineWrite(CreateItemDocument, { needs: 'sharedCatalog' }),
];
