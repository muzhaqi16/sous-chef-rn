import type { CreateStorageLocationInput } from '#graphql/generated/schemaTypes';

/** What a create states about the location, under the id it minted. */
export type LocalStorageLocation = Omit<
  CreateStorageLocationInput,
  'homeId'
> & {
  id: string;
};
