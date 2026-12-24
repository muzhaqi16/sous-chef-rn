'use no memo';

import React from 'react';

import { act, fireEvent, screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderOnDevice,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { settledInAct } from '#/test-utils/settledInAct';
import { isRecord } from '#utils/isRecord';
import { useStore } from '#store';
import { CreatePantryDocument } from '#entities/pantryItem/pantryWrites.generated';
import {
  DeletePantryDocument,
  MarkPantryAsDefaultDocument,
  UpdatePantryDocument,
} from '#features/pantry/graphql/pantry.generated';
import { useCurrentHome } from '#features/pantry/hooks/useCurrentHome';
import { ErrorCode, MembershipRole } from '#graphql/generated/schemaTypes';
import { alertService } from '#services/alertService';
import { translateIn } from '#i18n';
import { Text as AppText } from '#components/atoms/Text';
import { lightTheme } from '#theme/themes';
import { PantrySettings } from '../PantrySettings';

const t = translateIn('pantry');

const editing = { params: { pantryId: 'p1' } };
const creating = { params: undefined };

/** The settings open over the tabs, which back returns to. */
const overTheTabs = { name: 'Home' };

/** The home's pantries by name, as the rest of the app reads them. */
function HomePantries() {
  const { currentHome } = useCurrentHome();
  return currentHome?.pantries.map(({ id, name }) => (
    <AppText key={id}>{name}</AppText>
  ));
}

interface Opening {
  server?: EdgeServer;
  /** The signed-in person's role in the home; its owner unless said. */
  role?: MembershipRole;
  /** Whether the device holds the home, and so the person's role in it. */
  homeHeld?: boolean;
  name?: string;
  /** Whether it is its home's default pantry; not unless said. */
  isDefault?: boolean;
}

/** The edit screen over Kitchen Pantry, which holds two stacks. */
function openSettings({
  server = new EdgeServer(),
  role,
  homeHeld = true,
  name = 'Kitchen Pantry',
  isDefault,
}: Opening = {}) {
  renderOnDevice(
    <>
      <PantrySettings route={editing} />
      <HomePantries />
    </>,
    {
      route: { name: 'PantrySettings', ...editing },
      from: overTheTabs,
      seed: [
        anAccount({ id: 'user-1' }),
        ...(homeHeld ? [aHome({ id: 'h1', role })] : []),
        aPantry({
          id: 'p1',
          homeId: 'h1',
          name,
          description: 'Main pantry',
          isDefault,
          items: [aPantryItem({ id: 'i1' }), aPantryItem({ id: 'i2' })],
          selected: true,
        }),
      ],
      link: server.link,
    },
  );
  return server;
}

/** The create screen, in a home with no pantry yet unless `homeless`. */
function openNewPantry({ server = new EdgeServer(), homeless = false } = {}) {
  renderOnDevice(
    <>
      <PantrySettings route={creating} />
      <HomePantries />
    </>,
    {
      route: { name: 'PantrySettings' },
      from: overTheTabs,
      seed: [
        anAccount({ id: 'user-1' }),
        ...(homeless ? [] : [aHome({ id: 'h1' })]),
      ],
      link: server.link,
    },
  );
  return server;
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
});

afterEach(() => {
  useStore.setState({ selectedPantryId: null });
});

describe('editing a pantry', () => {
  it('shows its settings, item count and danger zone', () => {
    openSettings();

    expect(screen.getByDisplayValue('Kitchen Pantry')).toBeTruthy();
    expect(screen.getByDisplayValue('Main pantry')).toBeTruthy();
    expect(screen.getByText('Items in pantry:')).toBeTruthy();
    expect(screen.getByText('2 items')).toBeTruthy();
    expect(screen.getByText('Danger zone')).toBeTruthy();
    expect(screen.getByText('Save')).toBeTruthy();
  });

  it('says who can delete it to someone who cannot', () => {
    openSettings({ role: MembershipRole.Admin });

    expect(screen.getByText('Save')).toBeTruthy();
    expect(screen.getByText(t('pantrySettings.deleteNeedsOwner'))).toBeTruthy();
    expect(
      screen.getByRole('button', {
        name: new RegExp(`^${t('labels.deletePantry')}`),
      }),
    ).toBeDisabled();
  });

  it('reads as text to a guest, saying why', () => {
    openSettings({ role: MembershipRole.Guest, isDefault: true });

    expect(screen.queryByDisplayValue('Kitchen Pantry')).toBeNull();
    expect(screen.getByText('Main pantry')).toBeTruthy();
    expect(screen.getByText('Yes')).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.getByText(t('pantrySettings.readOnlyNote'))).toBeTruthy();
    expect(screen.queryByText('Save')).toBeNull();
  });

  it('stays editable while the role is not known', () => {
    openSettings({ homeHeld: false });

    expect(screen.getByDisplayValue('Kitchen Pantry')).toBeTruthy();
    expect(screen.queryByText(t('pantrySettings.readOnlyNote'))).toBeNull();
  });

  // The accent says there is something to save; with nothing, Save still saves.
  it('reads Save in plain text until the name or description changes', () => {
    openSettings();
    expect(screen.getByText('Save')).toHaveStyle({
      color: lightTheme.colors.textPrimary,
    });

    fireEvent.changeText(
      screen.getByDisplayValue('Kitchen Pantry'),
      'Kitchen Pantry 2',
    );

    expect(screen.getByText('Save')).toHaveStyle({
      color: lightTheme.colors.primaryText,
    });
  });

  it('shows the name trimmed while it saves', async () => {
    const server = openSettings({
      server: new EdgeServer().holds(UpdatePantryDocument),
    });

    fireEvent.changeText(
      screen.getByDisplayValue('Kitchen Pantry'),
      '  Garage  ',
    );
    fireEvent.press(screen.getByText('Save'));
    await server.receives(UpdatePantryDocument);

    expect(screen.getByText('Garage')).toBeTruthy();
    expect(server.requestsFor(UpdatePantryDocument)).toEqual([
      {
        input: {
          id: 'p1',
          name: 'Garage',
          description: 'Main pantry',
          version: 1,
        },
      },
    ]);
  });

  it('refuses an empty name on the field', async () => {
    const server = openSettings({ name: '' });

    await settledInAct(() => fireEvent.press(screen.getByText('Save')));

    expect(screen.getByText('Pantry name cannot be empty')).toBeTruthy();
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(server.requestsFor(UpdatePantryDocument)).toEqual([]);
  });

  it.each([
    ["on for its home's default pantry", true],
    ['off for another', false],
  ])('shows the Default switch %s', (_, isDefault) => {
    openSettings({ isDefault });

    expect(screen.getByLabelText('Default pantry').props.value).toBe(isDefault);
  });

  it('puts the Default switch back when the server refuses it', async () => {
    const server = openSettings({
      server: new EdgeServer()
        .holds(MarkPantryAsDefaultDocument)
        .answers(MarkPantryAsDefaultDocument, {
          markPantryAsDefault: {
            __typename: 'ForbiddenError',
            code: ErrorCode.Forbidden,
            message: 'Not yours',
          },
        }),
    });
    const isOn = () => screen.getByLabelText('Default pantry').props.value;

    fireEvent(screen.getByLabelText('Default pantry'), 'valueChange', true);
    await server.receives(MarkPantryAsDefaultDocument);
    expect(isOn()).toBe(true);

    await server.release(MarkPantryAsDefaultDocument);
    await server.answered(MarkPantryAsDefaultDocument);
    expect(isOn()).toBe(false);
  });

  describe('deleting it', () => {
    it('asks first, naming the pantry', () => {
      openSettings();

      fireEvent.press(screen.getByText('Delete pantry'));

      expect(alertService.alert).toHaveBeenCalledWith(
        'Delete Kitchen Pantry?',
        expect.stringContaining('Are you sure'),
        expect.any(Array),
      );
    });

    it('takes it off the home at once, then clears the selection and goes back', async () => {
      const server = openSettings({
        server: new EdgeServer()
          .holds(DeletePantryDocument)
          .answers(DeletePantryDocument, {
            deletePantry: {
              __typename: 'DeletePantryPayload',
              pantry: { id: 'p1' },
            },
          }),
      });
      expect(screen.getByText('Kitchen Pantry')).toBeTruthy();

      fireEvent.press(screen.getByText('Delete pantry'));
      act(() => {
        destructiveButton()?.onPress?.();
      });
      await server.receives(DeletePantryDocument);

      expect(screen.queryByText('Kitchen Pantry')).toBeNull();
      expect(server.requestsFor(DeletePantryDocument)).toEqual([
        { input: { id: 'p1' } },
      ]);

      await server.release(DeletePantryDocument);
      await server.answered(DeletePantryDocument);

      expect(useStore.getState().selectedPantryId).toBeNull();
      expect(screen.getByText(standInText('Home'))).toBeVisible();
    });
  });
});

describe('creating a pantry', () => {
  it('shows a create form without information or danger zone', () => {
    openNewPantry();

    expect(screen.getByText('Create')).toBeTruthy();
    expect(screen.queryByText('Information')).toBeNull();
    expect(screen.queryByText('Danger zone')).toBeNull();
  });

  it('adds it to the home as typed, selects it and goes back', async () => {
    const server = openNewPantry({
      server: new EdgeServer()
        .holds(CreatePantryDocument)
        .answersFrom(CreatePantryDocument, variables => ({
          createPantry: {
            __typename: 'CreatePantryPayload',
            pantry: {
              id: isRecord(variables.input) ? String(variables.input.id) : '',
            },
          },
        })),
    });

    fireEvent.changeText(
      screen.getByPlaceholderText('Enter pantry name (e.g., Kitchen pantry)'),
      '  Garage  ',
    );
    fireEvent(screen.getByLabelText('Default pantry'), 'valueChange', true);
    fireEvent.press(screen.getByText('Create'));
    await server.receives(CreatePantryDocument);

    expect(screen.getByText('Garage')).toBeTruthy();
    expect(server.requestsFor(CreatePantryDocument)).toMatchObject([
      {
        input: {
          homeId: 'h1',
          name: 'Garage',
          description: 'User created pantry',
          isDefault: true,
          tags: ['user-created'],
        },
      },
    ]);
    const created = server
      .requestsFor(CreatePantryDocument)
      .map(({ input }) => (isRecord(input) ? input.id : undefined));

    const selected = nextSelectedPantry();
    await server.release(CreatePantryDocument);
    await act(async () => {
      await selected;
    });

    expect(created).toEqual([await selected]);
    expect(screen.getByText(standInText('Home'))).toBeVisible();
  });

  it('refuses with no home selected', async () => {
    const server = openNewPantry({ homeless: true });

    fireEvent.changeText(
      screen.getByPlaceholderText('Enter pantry name (e.g., Kitchen pantry)'),
      'Garage',
    );
    await settledInAct(() => fireEvent.press(screen.getByText('Create')));

    expect(alertService.alert).toHaveBeenCalledWith(
      'Error',
      'No home selected',
    );
    expect(server.requestsFor(CreatePantryDocument)).toEqual([]);
  });
});
