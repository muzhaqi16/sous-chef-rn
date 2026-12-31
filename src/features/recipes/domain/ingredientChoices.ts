import { expiryAlert, readExpiry, type ExpiryReading } from '#domain/expiry';
import {
  isKeptFrozen,
  type PantryItem,
} from '#entities/pantryItem/domain/pantryItem';

/** A food the ingredient picker offers. */
export interface IngredientChoice {
  readonly id: string;
  readonly name: string;
  /** Its date as it stands today; null with none. */
  readonly expiry: ExpiryReading | null;
}

const isToUseSoon = ({ expiry }: IngredientChoice): boolean =>
  expiryAlert(expiry) === 'warning';

/**
 * The foods to choose from: those to use soon first, the soonest leading, then
 * the rest as they come. The search asks by name, so a name is one choice.
 */
export function ingredientChoices(
  stacks: readonly PantryItem[],
  today: string,
): IngredientChoice[] {
  const choices = stacks.map(
    (stack): IngredientChoice => ({
      id: stack.id,
      name: stack.name,
      expiry: readExpiry(
        stack.expiresOn,
        stack.expiryKind,
        today,
        isKeptFrozen(stack),
      ),
    }),
  );
  const toUseSoon = choices
    .filter(isToUseSoon)
    .sort((a, b) => (a.expiry?.days ?? 0) - (b.expiry?.days ?? 0));
  const rest = choices.filter(choice => !isToUseSoon(choice));
  const byName = new Map<string, IngredientChoice>();
  for (const choice of [...toUseSoon, ...rest]) {
    if (!byName.has(choice.name)) byName.set(choice.name, choice);
  }
  return [...byName.values()];
}
