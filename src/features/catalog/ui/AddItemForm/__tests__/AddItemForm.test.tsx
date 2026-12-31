import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { theReference } from '#/test-utils/builders/reference';
import { GetUnitBySymbolDocument } from '#operations/item/unit.generated';
import { translateIn } from '#i18n';
import {
  getDeviceDecimalSeparator,
  type DecimalSeparator,
} from '#utils/deviceLocale';
import { localizeNumericHint } from '#utils/formatters/number';
import { FieldRendererProvider } from '#components/molecules/fieldRenderers';
import { lightTheme } from '#theme/themes';
import { catalogFieldRenderers } from '#features/catalog/ui/catalogFieldRenderers';
import { SearchStoresDocument } from '#operations/store/store.generated';
import type {
  AddItemFieldRefusal,
  AddItemSubmitPayload,
} from '#features/catalog/types';
import AddItemForm from '../AddItemForm';
import { catalogTestIDs } from '#features/catalog/testIDs';
import { InFormSheet } from '#/test-utils/inFormSheet';
import { inOneBatch } from '#/test-utils/inOneBatch';
import { messagesFor, notShown } from '#/test-utils/schemaMessages';
import {
  createItemSchema,
  type CreateItemFormData,
} from '#features/catalog/utils/itemValidation';

const t = translateIn('catalog');

jest.mock('#utils/deviceLocale', () => ({
  ...jest.requireActual('#utils/deviceLocale'),
  getDeviceDecimalSeparator: jest.fn(() => '.'),
}));

const onSubmit = jest.fn<
  Promise<AddItemFieldRefusal | void>,
  [AddItemSubmitPayload]
>();
const onClose = jest.fn();

type FormProps = Partial<React.ComponentProps<typeof AddItemForm>>;

/** The API: no unit has the symbol it is asked for. */
const namesNoUnit = () =>
  new EdgeServer().answers(GetUnitBySymbolDocument, { unitBySymbol: null });

const openForm = (props: FormProps = {}, server = namesNoUnit()) =>
  renderOnDevice(
    <InFormSheet>
      <FieldRendererProvider renderers={catalogFieldRenderers}>
        <AddItemForm onSubmit={onSubmit} onClose={onClose} {...props} />
      </FieldRendererProvider>
    </InFormSheet>,
    {
      seed: [
        theReference({
          units: [{ id: 'unit-g', name: 'gram', symbol: 'g', type: 'WEIGHT' }],
        }),
      ],
      link: server.link,
    },
  );

const named = (name: string) => {
  fireEvent.changeText(
    screen.getByPlaceholderText(t('addItemForm.fields.name.placeholder')),
    name,
  );
};

/** Presses save and lets the form's validation and submit run out. */
const save = async (label = t('labels.addItem')) => {
  await userEvent.setup().press(screen.getByLabelText(label));
  await act(async () => undefined);
};

const sent = () => {
  const [payload] = onSubmit.mock.lastCall ?? [];
  if (!payload) throw new Error('nothing was submitted');
  return payload;
};

const toPage = async (page: string) => {
  await userEvent.setup().press(screen.getByText(page));
};

const moreOptions = async () => {
  await userEvent.setup().press(screen.getByText(t('labels.moreOptions')));
};

const UNIT_REQUIRED = t('itemValidation.netWeightUnitRequired');

/** Turns to Inventory and adds a blank net weight row. */
const addNetWeight = async () => {
  await toPage(t('labels.stock'));
  await userEvent
    .setup()
    .press(screen.getByText(t('netWeightEntry.addButton')));
  await act(async () => undefined);
};

/** Types into a field and lets the form's validation run out. */
const typeInto = async (placeholder: string, text: string) => {
  await userEvent.setup().type(screen.getByPlaceholderText(placeholder), text);
  await act(async () => undefined);
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getDeviceDecimalSeparator).mockReturnValue('.');
  onSubmit.mockResolvedValue(undefined);
});

describe('a scanned code', () => {
  it('is sent as the barcode when it is one', async () => {
    openForm({ scannedValue: '012345678905' });
    named('Oat milk');

    await save();

    expect(sent()).toMatchObject({ primaryUpc: '012345678905' });
    expect(sent().sku).toBeUndefined();
  });

  it('is sent as the SKU when it has letters', async () => {
    openForm({ scannedValue: 'SKU-ABC123' });
    named('Oat milk');

    await save();

    expect(sent()).toMatchObject({ sku: 'SKU-ABC123' });
    expect(sent().primaryUpc).toBeUndefined();
  });

  it('is sent as the barcode when handed in as one', async () => {
    openForm({ barcode: '123456789012' });
    named('Oat milk');

    await save();

    expect(sent()).toMatchObject({ primaryUpc: '123456789012' });
  });
});

describe('an edit', () => {
  it('keeps its name, brand and tags, and sends no blank description', async () => {
    openForm({
      mode: 'directEdit',
      initialData: {
        name: 'Oat milk',
        brandId: 'brand-1',
        vendor: 'Oatly',
        tags: ['vegan', 'breakfast'],
      },
    });

    // Visited and left with nothing typed.
    await toPage(t('labels.stock'));
    await moreOptions();
    fireEvent(screen.getByDisplayValue('vegan, breakfast'), 'blur', {
      nativeEvent: {},
    });
    await save(t('labels.saveChanges'));

    expect(sent()).toMatchObject({
      name: 'Oat milk',
      brandId: 'brand-1',
      brandName: 'Oatly',
      tags: ['vegan', 'breakfast'],
    });
    expect(sent().description).toBeUndefined();
  });

  it('sends a brand typed but not picked by its name', async () => {
    openForm({ initialData: { name: 'Oat milk', vendor: 'Oatly' } });

    await save();

    expect(sent()).toMatchObject({ brandName: 'Oatly' });
    expect(sent().brandId).toBeUndefined();
  });

  it('sends a brand typed over the picked one by its name when Save follows at once', async () => {
    openForm({
      mode: 'directEdit',
      initialData: { name: 'Oat milk', brandId: 'brand-1', vendor: 'Oatly' },
    });

    await inOneBatch(() => {
      fireEvent.changeText(
        screen.getByPlaceholderText(t('addItemForm.fields.vendor.placeholder')),
        'Minor Figures',
      );
      fireEvent.press(screen.getByLabelText(t('labels.saveChanges')));
    });

    expect(sent()).toMatchObject({ brandName: 'Minor Figures' });
    expect(sent().brandId).toBeUndefined();
  });

  it('sends a catalog name with a slash in it', async () => {
    openForm({
      mode: 'directEdit',
      initialData: { name: 'Cashew Splits R/s' },
    });

    await save(t('labels.saveChanges'));

    expect(sent().name).toBe('Cashew Splits R/s');
  });

  it('asks a suggestion for its note', async () => {
    openForm({ mode: 'edit', initialData: { name: 'Oat milk' } });

    await save(t('addItemForm.modes.edit.button'));

    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('the form', () => {
  it('files a new item as food, unless another type is picked', async () => {
    openForm();
    named('Oat milk');

    await save();
    expect(sent().type).toBe('FOOD');

    await toPage(t('addItemForm.tabs.product'));
    await userEvent.setup().press(screen.getByText(t('itemType.FOOD')));
    await userEvent.setup().press(screen.getByText(t('itemType.DRINK')));
    await save();
    expect(sent().type).toBe('DRINK');
  });

  it('tags a food stamp item', async () => {
    openForm();
    named('Oat milk');

    await toPage(t('labels.stock'));
    await moreOptions();
    await userEvent
      .setup()
      .press(screen.getByText(t('addItemForm.fields.foodStamp.label')));
    await save();

    expect(sent().tags).toContain('food-stamp-eligible');
  });

  it('sends the store picked', async () => {
    const server = namesNoUnit().answers(SearchStoresDocument, {
      storesConnection: {
        edges: [{ node: { id: 'store-1', name: 'Corner shop' } }],
        totalCount: 1,
      },
    });
    openForm({}, server);
    named('Oat milk');

    await toPage(t('addItemForm.tabs.product'));
    await moreOptions();
    await userEvent
      .setup()
      .type(
        screen.getByPlaceholderText(t('addItemForm.fields.store.placeholder')),
        'Corner',
      );
    await server.answered(SearchStoresDocument);
    await userEvent.setup().press(screen.getByText('Corner shop'));
    await save();

    expect(sent()).toMatchObject({ storeId: 'store-1' });
  });

  it('shows a refusal on its field, opening its page', async () => {
    onSubmit.mockResolvedValueOnce({
      field: 'upc',
      message: 'That barcode is taken',
    });
    openForm({ scannedValue: '012345678905' });
    named('Oat milk');
    const productPage = () =>
      screen.getByRole('tab', { name: t('addItemForm.tabs.product') });
    expect(productPage()).not.toBeSelected();

    await save();

    expect(screen.getByText('That barcode is taken')).toBeOnTheScreen();
    expect(productPage()).toBeSelected();
  });

  it('opens the page of a field that fails', async () => {
    openForm({ initialData: { name: 'Oat milk', shelfLifeDays: 0 } });

    await save();

    expect(onSubmit).not.toHaveBeenCalled();
    expect(
      screen.getByText(t('addItemForm.fields.shelfLife.label'), {
        exact: false,
      }),
    ).toBeTruthy();
  });

  it('closes from its bar when nothing was typed', async () => {
    openForm();

    await userEvent
      .setup()
      .press(screen.getByTestId(catalogTestIDs.addItemFormClose));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

// The rows are a form field: held apart and merged only at submit, their rules
// could never fire and a half-filled row went with nothing said.
describe('its net weights', () => {
  it('refuses a weight with no unit on Save, until a unit is typed', async () => {
    openForm();
    named('Rice');
    await addNetWeight();

    await typeInto(
      localizeNumericHint(t('netWeightEntry.weightPlaceholder')),
      '500',
    );
    expect(screen.queryByText(UNIT_REQUIRED)).not.toBeOnTheScreen();
    await save();
    expect(screen.getByText(UNIT_REQUIRED)).toBeOnTheScreen();

    await typeInto(t('netWeightEntry.unitPlaceholder'), 'g');
    expect(screen.queryByText(UNIT_REQUIRED)).not.toBeOnTheScreen();
  });

  it('sends a unit typed in full as the held unit it names, by its id', async () => {
    openForm();
    named('Rice');
    await addNetWeight();
    await typeInto(
      localizeNumericHint(t('netWeightEntry.weightPlaceholder')),
      '500',
    );
    await typeInto(t('netWeightEntry.unitPlaceholder'), 'grams');

    await save();

    expect(sent().netWeights).toEqual([
      expect.objectContaining({ value: 500, unitId: 'unit-g' }),
    ]);
  });

  it('says a unit typed that no unit has is not one it knows, and sends nothing', async () => {
    const server = namesNoUnit();
    openForm({}, server);
    named('Rice');
    await addNetWeight();
    await typeInto(
      localizeNumericHint(t('netWeightEntry.weightPlaceholder')),
      '500',
    );
    await typeInto(t('netWeightEntry.unitPlaceholder'), 'zorbs');

    await save();
    await act(async () => undefined);

    expect(screen.getByText(t('errors.unknownUnit'))).toBeOnTheScreen();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('lets the blank row just added stand: unremarked, unsent', async () => {
    openForm();
    named('Rice');

    await addNetWeight();
    expect(screen.queryByText(UNIT_REQUIRED)).not.toBeOnTheScreen();
    await save();

    expect(sent().netWeights ?? []).toEqual([]);
  });

  it('reports a prefilled weight with no unit on its page, never disabling Save', async () => {
    openForm({
      mode: 'directEdit',
      initialData: { name: 'Rice', netWeights: [{ value: 500, unitName: '' }] },
    });
    expect(
      screen.queryByText(t('netWeightEntry.sectionTitle')),
    ).not.toBeOnTheScreen();
    expect(screen.getByLabelText(t('labels.saveChanges'))).toBeEnabled();

    await save(t('labels.saveChanges'));

    expect(screen.getByText(UNIT_REQUIRED)).toBeOnTheScreen();
    expect(
      screen.getByText(t('netWeightEntry.sectionTitle')),
    ).toBeOnTheScreen();
    expect(screen.getByText(t('labels.stock'))).toHaveStyle({
      color: lightTheme.colors.danger,
    });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  // Seeded as "1.816" on a device that reads "." as a thousands group, an
  // untouched save sent a weight a thousand times larger.
  it.each<DecimalSeparator>(['.', ','])(
    'sends an untouched three-decimal weight back as it was, where decimals are written with "%s"',
    async separator => {
      jest.mocked(getDeviceDecimalSeparator).mockReturnValue(separator);
      openForm({
        mode: 'directEdit',
        initialData: {
          name: 'Rice',
          netWeights: [{ value: 1.816, unitName: 'kg', unitId: 'unit-kg' }],
        },
      });

      await save(t('labels.saveChanges'));

      expect(sent().netWeights).toEqual([
        { value: 1.816, unitName: 'kg', unitId: 'unit-kg' },
      ]);
    },
  );
});

describe('each entry the schema refuses', () => {
  const WEIGHT = () =>
    localizeNumericHint(t('netWeightEntry.weightPlaceholder'));

  const CASES: [string, CreateItemFormData, () => Promise<void>][] = [
    [
      'a weight that is no number, with no unit',
      { name: 'Rice', netWeights: [{ value: NaN, unitName: '' }] },
      async () => {
        named('Rice');
        await addNetWeight();
        await typeInto(WEIGHT(), '.');
      },
    ],
    [
      'a weight of 0',
      { name: 'Rice', netWeights: [{ value: 0, unitName: 'kg' }] },
      async () => {
        named('Rice');
        await addNetWeight();
        await typeInto(WEIGHT(), '0');
        await typeInto(t('netWeightEntry.unitPlaceholder'), 'kg');
      },
    ],
  ];

  it.each(CASES)(
    'shows every message the schema reports: %s',
    async (_entry, entered, enter) => {
      const messages = await messagesFor(createItemSchema, entered);
      expect(messages).not.toEqual([]);
      openForm();

      await enter();
      await save();

      expect(notShown(messages)).toEqual([]);
    },
  );
});
