/** The pantry create, which more than one feature sends, and the rows it changes. */
import { eq } from 'drizzle-orm';
import { defineRowWrite } from '#apollo/pendingWrites/defineRowWrite';
import { takingDefault } from '#replica/oneDefault';
import { NEW_ROW_VERSION } from '#replica/rowDefaults';
import type { RowMutator, RowRead } from '#replica/rowWrites';
import { PANTRY_TABLE, pantryRows } from './pantryRows.generated';
import { CreatePantryDocument } from './pantryWrites.generated';

export type CreatePantryInputs = {
  pantry: {
    id: string;
    homeId: string;
    name: string;
    description?: string | null;
    isDefault?: boolean | null;
  };
  today: string;
};

/** The pantries the device holds of `homeId`. */
export const pantriesOf = (read: RowRead, homeId: string) =>
  read.select(pantryRows, eq(pantryRows.homeId, homeId));

/** The other pantries of `homeId` that hold its default. */
export const otherDefaults = (read: RowRead, homeId: string, id: string) =>
  pantriesOf(read, homeId).filter(
    pantry => pantry.isDefault && pantry.id !== id,
  );

const createPantryRows: RowMutator<CreatePantryInputs> = {
  apply: (edit, { inputs: { pantry } }) => {
    if (edit.read(PANTRY_TABLE, pantry.id)) return;
    // A home's first pantry is its default, stated or not.
    const isFirst = pantriesOf(edit, pantry.homeId).length === 0;
    edit.put(PANTRY_TABLE, {
      id: pantry.id,
      version: NEW_ROW_VERSION,
      homeId: pantry.homeId,
      name: pantry.name,
      description: pantry.description ?? null,
      isDefault: isFirst || (pantry.isDefault ?? false),
    });
  },
};

export const createPantryWrite = defineRowWrite(CreatePantryDocument, {
  rows: takingDefault(
    PANTRY_TABLE,
    (read, { pantry }) =>
      pantry?.isDefault ? otherDefaults(read, pantry.homeId, pantry.id) : [],
    createPantryRows,
  ),
});
