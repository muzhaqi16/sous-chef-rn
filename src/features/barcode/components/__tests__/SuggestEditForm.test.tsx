import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { InFormSheet } from '#/test-utils/inFormSheet';
import { t } from '#i18n';
import { FieldRendererProvider } from '#components/molecules/fieldRenderers';
import { catalogFieldRenderers } from '#features/catalog/ui/catalogFieldRenderers';
import { catalogTestIDs } from '#features/catalog/testIDs';
import { GetItemForEditDocument } from '#features/catalog/hooks/useItemForEdit.generated';
import { SuggestEditForm } from '../SuggestEditForm';

interface Rights {
  canEdit?: boolean;
  canSuggest?: boolean;
}

/** A 1 kg item; by default a public one the person may suggest edits to. */
const milk = ({ canEdit = false, canSuggest = true }: Rights = {}) => ({
  item: {
    id: 'item-1',
    name: 'Whole Milk',
    description: null,
    type: 'FOOD' as const,
    storageState: 'AMBIENT' as const,
    tags: [],
    primaryUpc: null,
    shelfLifeDays: null,
    shelfLifeOpenedDays: null,
    netWeight: 1000,
    netWeightKind: 'PACKAGE' as const,
    baseDimension: null,
    imageUrl: null,
    canEdit,
    canSuggest,
    displayUnit: { id: 'unit-g', name: 'g', symbol: 'g' },
    brands: [],
  },
});

const answering = (rights?: Rights) =>
  new EdgeServer().answers(GetItemForEditDocument, milk(rights));

/** The pack a barcode lookup reported: a 500 g jar of the 1 kg item. */
const SCANNED_PACK = {
  netWeight: 500,
  netWeightKind: 'PACKAGE',
  displayUnit: { id: 'unit-g', name: 'g' },
} as const;

const openEdit = async (server: EdgeServer, scan?: typeof SCANNED_PACK) => {
  renderOnDevice(
    <FieldRendererProvider renderers={catalogFieldRenderers}>
      <InFormSheet>
        <SuggestEditForm itemId="item-1" scan={scan} onClose={jest.fn()} />
      </InFormSheet>
    </FieldRendererProvider>,
    { link: server.link },
  );
  await server.answered(GetItemForEditDocument);
  await act(async () => undefined);
};

const subtitle = () => screen.getByTestId(catalogTestIDs.addItemFormSubtitle);

/** Whether the form opens on `weight` as the size, on its Inventory page. */
const opensOnSize = (weight: string) => {
  fireEvent.press(screen.getByText(t('labels.inventory')));
  return screen.queryByDisplayValue(weight) !== null;
};

describe('editing a scanned item', () => {
  it.each<[string, Rights, 'edit' | 'directEdit']>([
    ['a public item as a suggestion', {}, 'edit'],
    [
      "the person's own private item as a direct edit",
      { canEdit: true, canSuggest: false },
      'directEdit',
    ],
    // An admin holds both rights on a public item; the app uses none of them.
    [
      'a public item as a suggestion, even for an admin',
      { canEdit: true, canSuggest: true },
      'edit',
    ],
  ])('words %s', async (_name, rights, mode) => {
    await openEdit(answering(rights));

    expect(subtitle()).toHaveTextContent(
      t(`addItemForm.modes.${mode}.subtitle`),
    );
  });

  // A private item the person doesn't own: a form could only be refused on
  // submit. A cached scan carries no rights, so only this read can tell.
  it('says the item is read-only when neither write is open', async () => {
    await openEdit(answering({ canEdit: false, canSuggest: false }));

    expect(screen.getByText(t('suggestItemEdit.readOnlyTitle'))).toBeTruthy();
    expect(screen.queryByTestId(catalogTestIDs.addItemFormSubtitle)).toBeNull();
  });

  it('says the item could not be loaded, and opens the form on a retry', async () => {
    const server = answering().fails(
      GetItemForEditDocument,
      new Error('offline'),
      { times: 1 },
    );
    await openEdit(server);

    expect(screen.getByText(t('suggestItemEdit.loadFailedTitle'))).toBeTruthy();
    expect(screen.queryByTestId(catalogTestIDs.addItemFormSubtitle)).toBeNull();

    fireEvent.press(screen.getByRole('button', { name: t('labels.tryAgain') }));
    await server.answered(GetItemForEditDocument, 2);
    await act(async () => undefined);

    expect(subtitle()).toBeTruthy();
  });

  // A suggestion from a scan corrects that barcode's pack; a direct edit writes
  // the item, so it stays on the item's own figure.
  it.each<[string, Rights, string]>([
    ['a suggestion on the scanned pack', {}, '500'],
    [
      "a direct edit on the item's own size",
      { canEdit: true, canSuggest: false },
      '1000',
    ],
  ])('opens %s', async (_name, rights, weight) => {
    await openEdit(answering(rights), SCANNED_PACK);

    expect(opensOnSize(weight)).toBe(true);
  });
});
