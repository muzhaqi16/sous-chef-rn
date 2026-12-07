/**
 * The lists saved as templates, shaped for the create screen's "start from
 * template" picker. `templateName` is what the user typed when saving, falling
 * back to the list's own name where none was captured. Skip it on screens that
 * do not offer the option, so list settings reads nothing extra.
 */

import { firstNonBlank } from '#domain/firstNonBlank';
import { useRowTemplates } from '#features/shoppingList/offline/useRowListReads';

export interface ShoppingListTemplateOption {
  id: string;
  /** `templateName` when set, else the list's name. */
  displayName: string;
  totalItems: number;
}

export function useShoppingListTemplates(options: { skip?: boolean } = {}) {
  const held = useRowTemplates(!options.skip);
  const templates: ShoppingListTemplateOption[] = held.map(node => ({
    id: node.id,
    displayName: firstNonBlank(node.templateName) ?? node.name,
    totalItems: node.totalItems,
  }));
  return { templates };
}
