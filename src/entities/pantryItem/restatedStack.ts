import { ExpiryKind } from '#graphql/generated/schemaTypes';

/** A typed date is stated (`LABEL`); no date has no kind. */
export const typedExpiryKind = (expiresOn: string | null): ExpiryKind | null =>
  expiresOn ? ExpiryKind.Label : null;
