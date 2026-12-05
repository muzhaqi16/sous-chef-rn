import { rowMutatorsOf } from '#apollo/pendingWrites/defineRowWrite';
import { makeCache } from '#apollo/cache';
import { referenceReaderOf } from '#apollo/pendingWrites/pendingWrites';
import type { PendingWrite } from '#replica/pendingWrite';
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
import { completeSeed, seedAccount } from '#/test-utils/apolloMockProvider';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { heldAccountRow } from '#entities/user/accountRow';
import { heldReplicaWrites } from '#replica/heldReplica';
import { MarkHomeAsDefaultDocument } from '#operations/home/userSettings.generated';
import { HOME_ROW_WRITES, type MarkDefaultHomeInputs } from '../localWrites';

describe('marking a home as the default', () => {
  let sent = 0;

  beforeEach(() => {
    openReplicaForSeeds();
    seedAccount({ id: 'user-1', defaultHomeId: 'home-A' });
  });

  afterEach(() => {
    dropReplicaForSeeds();
  });

  const writes = () => {
    const held = heldReplicaWrites();
    if (!held) throw new Error('the replica is open');
    return held;
  };

  /** The account's default as it shows, and as the server last stated it. */
  const shown = () => heldAccountRow('user-1')?.defaultHomeId;
  const stated = () => writes().heldRow('user-1', 'User')?.defaultHomeId;

  const markDefault = (homeId: string): PendingWrite => {
    sent += 1;
    const inputs: MarkDefaultHomeInputs = { homeId, userId: 'user-1' };
    const write: PendingWrite = {
      id: `mark-${sent}`,
      operationName: operationNameOf(MarkHomeAsDefaultDocument),
      document: MarkHomeAsDefaultDocument,
      variables: { input: { id: homeId } },
      inputs,
    };
    writes().begin(write);
    return write;
  };

  it("moves the account's default at once, leaving the server's copy as it was", () => {
    markDefault('home-B');

    expect(shown()).toBe('home-B');
    expect(stated()).toBe('home-A');
  });

  it('puts the default back when refused', () => {
    writes().refuse(markDefault('home-B').id);

    expect(shown()).toBe('home-A');
  });

  it('settles on the default its answer states', () => {
    const { id, document, variables } = markDefault('home-B');

    writes().confirm(
      id,
      completeSeed(document, variables, {
        markHomeAsDefault: {
          __typename: 'MarkHomeAsDefaultPayload',
          settings: {
            __typename: 'UserSettings',
            id: 'settings-1',
            user: { __typename: 'User', id: 'user-1', defaultHomeId: 'home-B' },
          },
          defaultPantry: null,
        },
      }),
    );

    expect(shown()).toBe('home-B');
    expect(stated()).toBe('home-B');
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
