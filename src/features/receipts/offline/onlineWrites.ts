import { CreateReceiptParseDocument } from '#features/receipts/hooks/useServerReceiptParse.generated';
import {
  defineOnlineWrite,
  type OnlineWrite,
} from '#apollo/pendingWrites/defineOnlineWrite';

export const RECEIPT_ONLINE_WRITES: readonly OnlineWrite[] = [
  defineOnlineWrite(CreateReceiptParseDocument, { needs: 'serverWork' }),
];
