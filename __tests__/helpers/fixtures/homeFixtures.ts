/** A home and its pantries as a suite states them; the rows complete the rest. */

export interface PantryFixture {
  id: string;
  name?: string;
  isDefault?: boolean;
}

export interface HomeFixture {
  id: string;
  name?: string;
  isDefault?: boolean;
  version?: number;
  pantries?: PantryFixture[];
  members?: Array<{
    id: string;
    role?: string;
    status?: string;
    userId?: string;
    displayName?: string;
  }>;
  invites?: Array<{
    id: string;
    email?: string;
    recipientName?: string;
    status?: string;
  }>;
}
