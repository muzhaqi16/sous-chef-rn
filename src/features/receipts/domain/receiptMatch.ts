/** Which step found a receipt line's candidate, as the API names it. */
export type ReceiptMatchMethod = 'ALIAS' | 'CODE' | 'SEARCH' | 'STORE_SKU';

/** A catalog item the API proposes for a receipt line. */
export interface ReceiptCandidate {
  itemId: string;
  itemName: string;
  /**
   * What sets it apart from another candidate of the same name: its brand,
   * else its pack size. None when no other candidate shares its name.
   */
  detail: string | null;
  method: ReceiptMatchMethod;
}

export interface ReceiptLineMatch {
  /** Preselected when the API is sure of it (HIGH or MEDIUM). */
  preselect?: ReceiptCandidate;
  /** The API's best guess, offered but not preselected (LOW). */
  guess?: ReceiptCandidate;
  candidates: ReceiptCandidate[];
}

/** Whether the API has said which items the lines are, is asking, or could not be asked. */
export type ReceiptMatchState = 'matching' | 'failed' | 'done';

/** A store on file, as a receipt's lookup names it. */
export interface ReceiptStore {
  id: string;
  name: string;
}

/** The shop a receipt names that is not on file: added on confirm. */
export interface ProposedStore {
  name: string;
  address: string | null;
  storeNumber: string | null;
  chain: { id: string; name: string } | null;
}

/**
 * A listing the receipt's printed address could be, and the receipt's own
 * chain and store number, which a pick sends so the store of that number
 * completes rather than a second one being made.
 */
export interface PrintedStoreChoice {
  placeId: string;
  name: string;
  address: string;
  credit: string;
  chainId: string | null;
  storeNumber: string | null;
}
