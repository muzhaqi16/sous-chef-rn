import { rowMutatorsOf } from '#apollo/pendingWrites/defineRowWrite';
import { makeCache } from '#apollo/cache';
import {
  PendingWrites,
  referenceReaderOf,
} from '#apollo/pendingWrites/pendingWrites';
import type { PendingWrite } from '#apollo/pendingWrites/types';
import { operationNameOf } from '#apollo/utils/documentOperation';
import {
  HOME_MEMBERSHIP_TABLE,
  HOME_ROW_TABLES,
  HOME_TABLE,
} from '#entities/home/homeRows.generated';
import {
  MembershipRole,
  MembershipStatus,
} from '#graphql/generated/schemaTypes';
import { CreateHomeDocument } from '#operations/home/home.generated';
import { RowStore } from '#replica/rowStore';
import { decodeRow, schemaOf } from '#replica/rowTables';
import { RowWrites } from '#replica/rowWrites';
import {
  completeSeed,
  seedFragment,
  seedQuery,
} from '#/test-utils/apolloMockProvider';
import { MarkHomeAsDefaultDocument } from '#operations/home/userSettings.generated';
import { UseDefaultHomeId_UserFragmentDoc } from '../../hooks/useDefaultHomeId.generated';
import {
  HOME_ROW_WRITES,
  markDefaultHome,
  type MarkDefaultHomeInputs,
} from '../localWrites';

/** The account's default home, as the user's record holds it. */
function setup(defaultHomeId: string | null = 'home-A') {
  const cache = makeCache();
  seedFragment(cache, {
    fragment: UseDefaultHomeId_UserFragmentDoc,
    fragmentName: 'useDefaultHomeId_user',
    data: { __typename: 'User', id: 'user-1', defaultHomeId },
  });
  const table = { MarkHomeAsDefault: markDefaultHome };
  return { cache, writes: new PendingWrites(cache, table) };
}

type Setup = ReturnType<typeof setup>;

const accountDefault = ({ cache }: Setup, optimistic = true) =>
  cache.readFragment({
    fragment: UseDefaultHomeId_UserFragmentDoc,
    fragmentName: 'useDefaultHomeId_user',
    from: { __typename: 'User', id: 'user-1' },
    optimistic,
  })?.defaultHomeId;

/** The server answers: Apollo writes it to the root, then the write commits. */
function answered(
  { cache, writes }: Setup,
  { id, document, variables }: PendingWrite,
  data: Record<string, unknown>,
): void {
  const stated = completeSeed(document, variables, data);
  seedQuery(cache, {
    id: 'ROOT_MUTATION',
    query: document,
    variables,
    data: stated,
  });
  writes.confirm(id, stated);
  writes.rebuild();
}

const markDefault = ({ writes }: Setup, homeId: string) => {
  const inputs: MarkDefaultHomeInputs = { homeId, userId: 'user-1' };
  return writes.begin(
    MarkHomeAsDefaultDocument,
    { input: { id: homeId } },
    inputs,
  );
};

describe('marking a home as the default', () => {
  it("moves the account's default at once, leaving the server data as it was", () => {
    const screen = setup();

    markDefault(screen, 'home-B');
    screen.writes.rebuild();

    expect(accountDefault(screen)).toBe('home-B');
    expect(accountDefault(screen, false)).toBe('home-A');
  });

  it('puts the default back when refused', () => {
    const screen = setup();

    screen.writes.drop(markDefault(screen, 'home-B').id);

    expect(accountDefault(screen)).toBe('home-A');
  });

  it('settles on the default its answer states', () => {
    const screen = setup();

    answered(screen, markDefault(screen, 'home-B'), {
      markHomeAsDefault: {
        __typename: 'MarkHomeAsDefaultPayload',
        settings: {
          __typename: 'UserSettings',
          id: 'settings-1',
          user: { __typename: 'User', id: 'user-1', defaultHomeId: 'home-B' },
        },
        defaultPantry: null,
      },
    });

    expect(accountDefault(screen, false)).toBe('home-B');
  });
});

describe('creating a home', () => {
  let opened = 0;

  /** The create as sent, its rows captured from what it knows. */
  function created() {
    opened += 1;
    const store = RowStore.open(
      `home-create-rows-${opened}`,
      schemaOf(HOME_ROW_TABLES),
    );
    const rows = new RowWrites(
      store,
      HOME_ROW_TABLES,
      rowMutatorsOf(HOME_ROW_WRITES),
    );
    const operationName = operationNameOf(CreateHomeDocument);
    const variables = {
      input: { id: 'home-new', name: 'Cabin', createDefaultPantry: false },
    };
    const given = {
      home: variables.input,
      creator: { id: 'user-1', email: 'cook@example.com', displayName: 'Sam' },
      now: '2026-12-04T12:00:00.000Z',
    };
    rows.begin({
      id: 'create-1',
      operationName,
      document: CreateHomeDocument,
      variables,
      inputs: {
        ...given,
        ...rows.capture(operationName, variables, {
          given,
          reference: referenceReaderOf(makeCache()),
        }),
      },
    });
    return store;
  }

  // Every permission reads the creator's membership, so it grants what the
  // server grants an owner, or the creator cannot use their own home.
  it('makes its creator an Owner with every right, before the server answers', () => {
    const store = created();

    const [home] = store.read(`SELECT * FROM ${HOME_TABLE.name}`);
    const members = store
      .read(`SELECT * FROM ${HOME_MEMBERSHIP_TABLE.name}`)
      .map(row => decodeRow(HOME_MEMBERSHIP_TABLE, row));

    expect(home && decodeRow(HOME_TABLE, home).name).toBe('Cabin');
    expect(members).toEqual([
      expect.objectContaining({
        homeId: 'home-new',
        userId: 'user-1',
        role: MembershipRole.Owner,
        status: MembershipStatus.Active,
        canManageHome: true,
        canViewPantry: true,
        canEditPantry: true,
        canAddItems: true,
        canRemoveItems: true,
        canInviteOthers: true,
      }),
    ]);
  });
});
