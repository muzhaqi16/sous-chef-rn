import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import { DeleteShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { translateIn } from '#i18n';
import { toastService } from '#services/toastService';
import { useDeleteShoppingList } from '../useDeleteShoppingList';

const t = translateIn('shoppingList');

beforeEach(() => {
  jest.clearAllMocks();
});

// The server's message is unlocalizable by construction: the client sends no
// `Accept-Language` and the token carries no locale.
it("says a delete that never reached the server failed in the app's words, not the server's", async () => {
  const { result } = renderHookOnDevice(useDeleteShoppingList, {
    seed: [anAccount({ id: 'u1' }), aShoppingList({ id: 'list-1' })],
    link: new EdgeServer().fails(
      DeleteShoppingListDocument,
      new Error('An unexpected database error occurred'),
    ).link,
  });

  const deleted = await act(() => result.current.deleteShoppingList('list-1'));

  expect(deleted).toBe(false);
  expect(toastService.error).toHaveBeenCalledWith(
    t('errors.deleteShoppingListFailed'),
  );
});
