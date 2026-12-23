import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  appForegrounded,
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { theReference } from '#/test-utils/builders/reference';
import { InFormSheet } from '#/test-utils/inFormSheet';
import { translateIn } from '#i18n';
import { FieldRendererProvider } from '#components/molecules/fieldRenderers';
import { catalogFieldRenderers } from '#features/catalog/ui/catalogFieldRenderers';
import { catalogTestIDs } from '#features/catalog/testIDs';
import { GetItemForEditDocument } from '#features/catalog/hooks/useItemForEdit.generated';
import { UpdateItemDocument } from '#features/catalog/hooks/useSuggestItemEdit.generated';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { SuggestEditForm } from '../SuggestEditForm';

const t = translateIn('barcode');
const tCatalog = translateIn('catalog');

interface Rights {
  canEdit?: boolean;
  canSuggest?: boolean;
}

/** The unit the item's size names: units are reference data the device holds. */
const GRAM = { id: 'unit-g', name: 'g', symbol: 'g' };

/** A 1 kg item; by default a public one the person may suggest edits to. */
const milk = (
  { canEdit = false, canSuggest = true }: Rights = {},
  version = 1,
) => ({
  item: {
    id: 'item-1',
    version,
    name: 'Whole Milk',
    description: null,
    type: 'FOOD' as const,
    storageState: 'AMBIENT' as const,
    tags: [],
    primaryUpc: null,
    shelfLifeDays: null,
    shelfLifeOpenedDays: null,
    netWeight: { value: 1000, unitId: 'unit-g' },
    netWeightKind: 'PACKAGE' as const,
    baseDimension: null,
    imageUrl: null,
    canEdit,
    canSuggest,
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
    { seed: [theReference({ units: [GRAM] })], link: server.link },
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
      tCatalog(`addItemForm.modes.${mode}.subtitle`),
    );
  });

  // A private item the person doesn't own: a form could only be refused on
  // submit. A cached scan carries no rights, so only this read can tell.
  it('says the item is read-only when neither write is open', async () => {
    await openEdit(answering({ canEdit: false, canSuggest: false }));

    expect(
      screen.getByText(tCatalog('suggestItemEdit.readOnlyTitle')),
    ).toBeTruthy();
    expect(screen.queryByTestId(catalogTestIDs.addItemFormSubtitle)).toBeNull();
  });

  it('says the item could not be loaded, and opens the form on a retry', async () => {
    const server = answering().fails(
      GetItemForEditDocument,
      new Error('offline'),
      { times: 1 },
    );
    await openEdit(server);

    expect(
      screen.getByText(tCatalog('suggestItemEdit.loadFailedTitle')),
    ).toBeTruthy();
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

describe("editing the person's own item", () => {
  const OWN: Rights = { canEdit: true, canSuggest: false };

  /**
   * Opens the edit on version 3, reads version 4 as the app comes back to the
   * foreground with the sheet open, and saves a new name.
   */
  const renamedAfterAChange = async (server: EdgeServer) => {
    const onClose = jest.fn();
    renderOnDevice(
      <FieldRendererProvider renderers={catalogFieldRenderers}>
        <InFormSheet>
          <SuggestEditForm itemId="item-1" onClose={onClose} />
        </InFormSheet>
      </FieldRendererProvider>,
      { seed: [anAccount({ id: 'user-1' })], link: server.link, resync: true },
    );
    await server.answered(GetItemForEditDocument);
    server.answers(GetItemForEditDocument, milk(OWN, 4));
    await appForegrounded();
    await server.answered(GetItemForEditDocument, 2);

    fireEvent.changeText(
      screen.getByPlaceholderText(
        tCatalog('addItemForm.fields.name.placeholder'),
      ),
      'Skim Milk',
    );
    await userEvent
      .setup()
      .press(screen.getByTestId(catalogTestIDs.addItemFormSubmit));
    await server.answered(UpdateItemDocument);
    return onClose;
  };

  it('is sent at the version the form opened on', async () => {
    const server = new EdgeServer()
      .answers(GetItemForEditDocument, milk(OWN, 3))
      .answers(UpdateItemDocument, {
        updateItem: {
          __typename: 'UpdateItemPayload',
          item: { id: 'item-1', name: 'Skim Milk', version: 5 },
        },
      });

    await renamedAfterAChange(server);

    expect(server.requestsFor(UpdateItemDocument)).toEqual([
      { input: { id: 'item-1', version: 3, name: 'Skim Milk' } },
    ]);
  });

  it('keeps the edit open when the item changed since it opened', async () => {
    const server = new EdgeServer()
      .answers(GetItemForEditDocument, milk(OWN, 3))
      .answers(UpdateItemDocument, {
        updateItem: {
          __typename: 'ConflictError',
          code: ErrorCode.VersionConflict,
          message: 'stale',
        },
      });

    const onClose = await renamedAfterAChange(server);

    expect(screen.getByDisplayValue('Skim Milk')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });
});
