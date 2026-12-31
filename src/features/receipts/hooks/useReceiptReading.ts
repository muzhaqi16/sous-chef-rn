import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';

/** Who reads a receipt, as the build and the server decide for this user. */
export interface ReceiptReading {
  /** The server reads receipts for this user; off, only the phone reads them. */
  serverParsing: boolean;
  /** The phone reads a receipt by the server's rules first; off, the server reads every one. */
  deviceReading: boolean;
  /** The phone's own model reads beside the rules; off, the rules alone. */
  deviceModel: boolean;
}

export function useReceiptReading(): ReceiptReading {
  const serverParsing = useFeatureFlag('receiptParsing');
  const deviceReading = useFeatureFlag('deviceReceiptReading');
  const deviceModel = useFeatureFlag('deviceReceiptModel');
  return { serverParsing, deviceReading, deviceModel };
}
