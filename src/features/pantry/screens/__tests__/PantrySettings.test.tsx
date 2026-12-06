'use no memo';

import React from 'react';

import { act, fireEvent, screen } from '@testing-library/react-native';
import {
  type MockDataFor,
  recordMock,
  renderWithApollo,
} from '#/test-utils/apolloMockProvider';
import { operationLog } from '#/test-utils/operationLog';
import { settledInAct } from '#/test-utils/settledInAct';
import { makeCache } from '#apollo/cache';
import { isRecord } from '#utils/isRecord';
import { useStore } from '#store';
import {
  CreatePantryDocument,
  DeletePantryDocument,
  MarkPantryAsDefaultDocument,
  UpdatePantryDocument,
} from '#features/pantry/graphql/pantry.generated';
import { usePantryPermissions } from '#features/pantry/hooks/usePantryPermissions';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import {
  landPantry,
  type PantryFixture,
} from '#/test-utils/fixtures/pantryFixtures';
import { holdHomes } from '#/test-utils/fixtures/homeRows';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { PANTRY_TABLE } from '#entities/pantryItem/pantryRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { decodeRow } from '#replica/rowTables';
import { alertService } from '#services/alertService';
import { Text as AppText } from '#components/atoms/Text';
import { PantrySettings } from '../PantrySettings';

// The day stays fixed: the hook's midnight timer re-arms itself.
jest.mock('#hooks/app/useToday', () => ({
  useToday: () => jest.requireActual('#utils/dateUtils').todayKey(),
}));
jest.mock('#hooks/navigation/useAppNavigation');
jest.mock('#services/errorService');
jest.mock('#features/pantry/hooks/usePantryPermissions');

const mockNav = jest
  .requireMock('#hooks/navigation/useAppNavigation')
  .useAppNavigation();

const ALL_PERMISSIONS = {
  canAddItems: true,
  canEditItems: true,
  canRemoveItems: true,
  canCreatePantry: true,
  canDeletePantry: true,
};

const kitchen: PantryFixture = {
  id: 'p1',
  name: 'Kitchen Pantry',
  description: 'Main pantry',
  isDefault: false,
  items: [{ id: 'i1' }, { id: 'i2' }],
};

const editing = { params: { pantryId: 'p1' } };
const creating = { params: undefined };

let log = operationLog();

holdListsInReplica();

/** The home's pantries, as the device holds them now. */
const homePantries = () =>
  (
    heldReplica()?.read(
      `SELECT id FROM ${PANTRY_TABLE.name} WHERE homeId = ? ORDER BY id`,
      ['h1'],
    ) ?? []
  ).map(({ id }) => String(id));

/** A pantry's row as the device shows it now. */
function pantryRow(id: string) {
  const [row] =
    heldReplica()?.read(`SELECT * FROM ${PANTRY_TABLE.name} WHERE id = ?`, [
      id,
    ]) ?? [];
  return row ? decodeRow(PANTRY_TABLE, row) : null;
}

/** The edit screen over a pantry the device holds. */
function renderEditing(
  pantry: PantryFixture = kitchen,
  answers: ReturnType<typeof recordMock>[] = [],
) {
  holdHomes([{ id: 'h1', name: 'Home', pantries: [pantry.id] }]);
  landPantry(pantry);
  renderWithApollo(<PantrySettings route={editing} />, {
    cache: makeCache(),
    links: [log.link],
    operationMocks: answers.map(answer => answer.mock),
  });
}

/** The create screen, over a home that has no pantry yet. */
function renderCreating(answers: ReturnType<typeof recordMock>[] = []) {
  holdHomes([{ id: 'h1', name: 'Home' }]);
  renderWithApollo(<PantrySettings route={creating} />, {
    cache: makeCache(),
    links: [log.link],
    operationMocks: answers.map(answer => answer.mock),
  });
}

/** Resolves with the next pantry the store selects. */
const nextSelectedPantry = () =>
  new Promise<string | null>(resolve => {
    const unsubscribe = useStore.subscribe(
      state => state.selectedPantryId,
      id => {
        unsubscribe();
        resolve(id);
      },
    );
  });

/** The destructive button of the last alert. */
const destructiveButton = () =>
  jest
    .mocked(alertService.alert)
    .mock.calls.at(-1)?.[2]
    ?.find(button => button.style === 'destructive');

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(usePantryPermissions).mockReturnValue(ALL_PERMISSIONS);
  useStore.setState({ selectedHomeId: 'h1', selectedPantryId: 'p1' });
  log = operationLog();
});

describe('editing a pantry', () => {
  it('shows its settings, item count and danger zone', async () => {
    renderEditing();

    expect(screen.getByText('Pantry Settings')).toBeTruthy();
    expect(screen.getByDisplayValue('Kitchen Pantry')).toBeTruthy();
    expect(screen.getByDisplayValue('Main pantry')).toBeTruthy();
    expect(screen.getByText('Items in pantry:')).toBeTruthy();
    expect(screen.getByText('2 items')).toBeTruthy();
    expect(screen.getByText('Danger Zone')).toBeTruthy();
    expect(screen.getByText('Save')).toBeTruthy();
  });

  it('hides the danger zone from someone who cannot delete it', async () => {
    jest
      .mocked(usePantryPermissions)
      .mockReturnValue({ ...ALL_PERMISSIONS, canDeletePantry: false });

    renderEditing();

    expect(screen.queryByText('Danger Zone')).toBeNull();
  });

  // The accent says there is something to save; with nothing, Save still saves.
  it('reads Save in plain text until the name or description changes', async () => {
    renderEditing();
    const saveTone = () =>
      screen
        .UNSAFE_getAllByType(AppText)
        .find(node => node.props.children === 'Save')?.props.tone;
    expect(saveTone()).toBe('primary');

    fireEvent.changeText(
      screen.getByDisplayValue('Kitchen Pantry'),
      'Kitchen Pantry 2',
    );

    expect(saveTone()).toBe('accent');
  });

  it('shows the name trimmed while it saves', async () => {
    const update = recordMock(UpdatePantryDocument, { held: true });
    renderEditing(kitchen, [update]);

    fireEvent.changeText(
      screen.getByDisplayValue('Kitchen Pantry'),
      '  Garage  ',
    );
    fireEvent.press(screen.getByText('Save'));
    await log.requested(UpdatePantryDocument);

    expect(pantryRow('p1')).toMatchObject({
      name: 'Garage',
      description: 'Main pantry',
    });
  });

  it('refuses an empty name on the field', async () => {
    renderEditing({ ...kitchen, name: '' });

    await settledInAct(() => fireEvent.press(screen.getByText('Save')));

    expect(screen.getByText('Pantry name cannot be empty')).toBeTruthy();
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('puts the Default switch back when the server refuses it', async () => {
    const markDefault = recordMock(MarkPantryAsDefaultDocument, {
      held: true,
      data: {
        markPantryAsDefault: {
          __typename: 'ForbiddenError',
          code: ErrorCode.Forbidden,
          message: 'Not yours',
        },
      },
    });
    renderEditing(kitchen, [markDefault]);
    const isOn = () => screen.getByLabelText('Default Pantry').props.value;

    fireEvent(screen.getByLabelText('Default Pantry'), 'valueChange', true);
    await log.requested(MarkPantryAsDefaultDocument);
    expect(isOn()).toBe(true);

    markDefault.release();
    await log.landed(MarkPantryAsDefaultDocument);
    expect(isOn()).toBe(false);
  });

  describe('deleting it', () => {
    it('asks first, naming the pantry', async () => {
      renderEditing();

      fireEvent.press(screen.getByText('Delete Pantry'));

      expect(alertService.alert).toHaveBeenCalledWith(
        'Delete Kitchen Pantry?',
        expect.stringContaining('Are you sure'),
        expect.any(Array),
      );
    });

    it('takes it off the home at once, then clears the selection and goes back', async () => {
      const remove = recordMock(DeletePantryDocument, {
        held: true,
        data: {
          deletePantry: {
            __typename: 'DeletePantryPayload',
            pantry: { __typename: 'Pantry', id: 'p1' },
          },
        },
      });
      renderEditing(kitchen, [remove]);

      fireEvent.press(screen.getByText('Delete Pantry'));
      act(() => {
        destructiveButton()?.onPress?.();
      });
      await log.requested(DeletePantryDocument);

      expect(homePantries()).toEqual([]);

      remove.release();
      await log.landed(DeletePantryDocument);

      expect(useStore.getState().selectedPantryId).toBeNull();
      expect(mockNav.goBack).toHaveBeenCalled();
    });
  });
});

describe('creating a pantry', () => {
  it('shows a create form without information or danger zone', () => {
    renderCreating();

    expect(screen.getByText('Create New Pantry')).toBeTruthy();
    expect(screen.getByText('Create')).toBeTruthy();
    expect(screen.queryByText('Information')).toBeNull();
    expect(screen.queryByText('Danger Zone')).toBeNull();
  });

  it('adds it to the home as typed, selects it and goes back', async () => {
    const create = recordMock(CreatePantryDocument, {
      held: true,
      dataFor: (vars): MockDataFor<typeof CreatePantryDocument> => ({
        createPantry: {
          __typename: 'CreatePantryPayload',
          pantry: {
            __typename: 'Pantry',
            id: isRecord(vars.input) ? String(vars.input.id) : '',
          },
        },
      }),
    });
    renderCreating([create]);

    fireEvent.changeText(
      screen.getByPlaceholderText('Enter pantry name (e.g., Kitchen Pantry)'),
      '  Garage  ',
    );
    fireEvent(screen.getByLabelText('Default Pantry'), 'valueChange', true);
    fireEvent.press(screen.getByText('Create'));
    await log.requested(CreatePantryDocument);

    const [created] = homePantries();
    expect(created).toBeDefined();
    expect(pantryRow(created ?? '')).toMatchObject({
      name: 'Garage',
      description: 'User created pantry',
      isDefault: true,
    });

    const selected = nextSelectedPantry();
    create.release();
    await act(async () => {
      await selected;
    });

    expect(await selected).toBe(created);
    expect(mockNav.goBack).toHaveBeenCalled();
  });

  it('refuses with no home selected', async () => {
    useStore.setState({ selectedHomeId: null });
    renderCreating();

    fireEvent.changeText(
      screen.getByPlaceholderText('Enter pantry name (e.g., Kitchen Pantry)'),
      'Garage',
    );
    await settledInAct(() => fireEvent.press(screen.getByText('Create')));

    expect(alertService.alert).toHaveBeenCalledWith(
      'Error',
      'No home selected',
    );
  });
});
