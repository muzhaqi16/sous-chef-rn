import { boolean, mixed, object, string, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
import { MAX_LIST_NAME_LENGTH } from '#entities/shoppingList/domain/shoppingList';
import { textUpTo } from '#utils/validation/common';

const t = translateIn('mealPlan');

type Destination = 'new' | 'existing';

export interface GenerateShoppingListFormValues {
  checkPantry: boolean;
  mode: Destination;
  /** A new list's name; blank takes the plan's. */
  name: string;
  /** Null until a list is picked; needed only for an existing list. */
  shoppingListId: string | null;
}

export const generateShoppingListDefaults: GenerateShoppingListFormValues = {
  checkPantry: true,
  mode: 'new',
  name: '',
  shoppingListId: null,
};

/** What the schema reads beyond the form (`useForm`'s `context`). */
export interface GenerateShoppingListContext {
  /** A list as it stands now, with why the person can't add to it. */
  listOf: (listId: string) => { addRefusal?: string } | undefined;
}

/** Why nothing goes on the list picked, which can change while the form is open. */
function refusalOf(
  listId: string,
  context: Partial<GenerateShoppingListContext> | undefined,
): string | undefined {
  if (!context?.listOf) return undefined;
  const list = context.listOf(listId);
  return list ? list.addRefusal : t('generateShoppingList.listGone');
}

export const generateShoppingListSchema: ObjectSchema<GenerateShoppingListFormValues> =
  object({
    checkPantry: boolean().defined(),
    mode: mixed<Destination>().oneOf(['new', 'existing']).defined(),
    name: textUpTo(MAX_LIST_NAME_LENGTH),
    shoppingListId: string()
      .nullable()
      .defined()
      .when('mode', {
        is: 'existing',
        then: schema =>
          schema
            .required(() => t('generateShoppingList.selectListLabel'))
            .test({
              name: 'takes-items',
              test: (listId, { options, createError }) => {
                const message = listId && refusalOf(listId, options.context);
                return message ? createError({ message }) : true;
              },
            }),
      }),
  });

/** What the list is made with: a blank name takes the plan's, and only an existing list is named by id. */
export const listRequestOf = ({
  checkPantry,
  mode,
  name,
  shoppingListId,
}: GenerateShoppingListFormValues) => ({
  checkPantry,
  name: mode === 'new' && name ? name : undefined,
  shoppingListId: mode === 'existing' ? shoppingListId ?? undefined : undefined,
});
