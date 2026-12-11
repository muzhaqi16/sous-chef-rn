import {
  useLocalWrite,
  type WriteSettle,
} from '#apollo/pendingWrites/useLocalWrite';
import type {
  NewPantryItem,
  NewPantryItemPreview,
  NewStackItem,
} from '#entities/pantryItem/domain/newPantryItem';
import { localIntakeRow } from '#entities/pantryItem/localIntake';
import type { LocalPantryItem } from '#entities/pantryItem/writeLocalPantryItem';
import type {
  CreatePantryItemInput,
  PantryItemSourceInput,
} from '#graphql/generated/schemaTypes';
import { todayKey } from '#utils/dateUtils';
import { generateEntityId } from '#utils/generateEntityId';
import { createPantryItemWrite, type CreateItemInputs } from './localWrites';

/**
 * A typed item goes under an id minted here, which the row names at once: the
 * server creates the item under it, or remembers it for the item it matched.
 */
const withMintedItemId = (item: NewStackItem): PantryItemSourceInput =>
  item.inline && !item.inline.id
    ? { inline: { ...item.inline, id: generateEntityId() } }
    : item;

const copyOf = (tags: readonly string[] | null | undefined) =>
  tags ? [...tags] : tags;

/**
 * The pantry's one create, sent forced under a minted id: the server joins a
 * stack of the product it holds where the amount converts, else opens one.
 */
export function useSendPantryIntake(settle: WriteSettle) {
  const create = useLocalWrite(createPantryItemWrite, settle);

  const send = (
    pantryId: string,
    itemName: string,
    stack: NewPantryItem,
    preview: NewPantryItemPreview | undefined,
    settleNow: Partial<WriteSettle>,
  ) => {
    const id = generateEntityId();
    const sent: Omit<CreatePantryItemInput, 'id' | 'pantryId' | 'today'> = {
      ...stack,
      tags: copyOf(stack.tags),
      item: withMintedItemId(stack.item),
      forceAdd: true,
    };
    const local: Omit<LocalPantryItem, 'pantryId' | 'itemName'> | undefined =
      preview && { ...preview, tags: copyOf(preview.tags) };
    const inputs: CreateItemInputs = {
      row: localIntakeRow(pantryId, itemName, sent, local),
      now: new Date().toISOString(),
    };
    return create.send(
      { input: { ...sent, id, pantryId, today: todayKey() } },
      inputs,
      { settle: settleNow },
    );
  };

  return { send, sending: create.sending };
}
