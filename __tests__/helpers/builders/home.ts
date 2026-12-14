/** The homes the person is in, in the app's terms. */
import type { MembershipRole } from '#entities/home/domain/home';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
import { deletePosition, reachOf } from '#replica/localReplica';
import { useStore } from '#store';
import { holdHomes, type HeldRestriction } from '../fixtures/homeRows';
import { holdScopes } from '../listRowSeed';
import type { Seed } from './seed';
import {
  storageLocationRow,
  type StorageLocationSeed,
} from './storageLocation';

/** Someone else in the home. */
export interface HomeMemberSeed {
  userId: string;
  name: string | null;
  /** A member by default. */
  role?: MembershipRole;
  /** What they share with the home: a preference unless `severity` says. */
  restrictions?: readonly HeldRestriction[];
}

export interface HomeSeed {
  id: string;
  name?: string;
  /** The signed-in person's role in it; its owner by default. */
  role?: MembershipRole;
  /** Whether the signed-in person shares their diet with it; not by default. */
  isSharingDietaryNeeds?: boolean;
  /** Pantry rights other than the role's: an owner's or member's are all granted, a guest's none. */
  rights?: Partial<
    Record<'canEditPantry' | 'canAddItems' | 'canRemoveItems', boolean>
  >;
  /** What the signed-in person shares with it; the home sees it only while they share. */
  restrictions?: readonly HeldRestriction[];
  /** Its pantries, the first its default unless `defaultPantry` says. */
  pantries?: readonly string[];
  /** The pantry marked its default; null marks none. */
  defaultPantry?: string | null;
  /**
   * Whether the feed has read the pantries the person reaches; it has unless
   * stated. Unread, none of them is held.
   */
  pantriesRead?: boolean;
  /**
   * Whether the feed has read the home's own scope, its stores and usual stores
   * among it; it has unless stated. Unread, the home is reached and its rows
   * held, as after an update that drops every read position.
   */
  storesRead?: boolean;
  /** The others in it. */
  members?: readonly HomeMemberSeed[];
  /** The places it keeps food in (`aStorageLocation`), read with the home. */
  locations?: readonly StorageLocationSeed[];
}

type StoreState = ReturnType<typeof useStore.getState>;

let before: Pick<StoreState, 'selectedHomeId' | 'isHomeSelectionReady'> | null =
  null;

const reached = (kind: string): readonly string[] => {
  const store = heldReplica();
  return [...((store && reachOf(store, kind)) ?? [])];
};

/**
 * A home the signed-in person (`anAccount({ id: 'user-1' })`) is in, its
 * owner unless `role` says otherwise, held whole beside any other a test
 * seeds, and selected (the last one landed); the selection goes after the test.
 */
export const aHome = ({
  id,
  name = 'Home',
  role,
  isSharingDietaryNeeds = false,
  rights,
  restrictions,
  pantries = [],
  defaultPantry,
  pantriesRead = true,
  storesRead = true,
  members = [],
  locations = [],
}: HomeSeed): Seed => ({
  land() {
    const { selectedHomeId, isHomeSelectionReady } = useStore.getState();
    before ??= { selectedHomeId, isHomeSelectionReady };
    const homes = new Set([...reached(SyncScopeKind.Home), id]);
    const homePantries = new Set([
      ...reached(SyncScopeKind.Pantry),
      ...pantries,
    ]);
    holdHomes(
      [
        {
          id,
          name,
          role,
          rights: { ...rights, isSharingDietaryNeeds: isSharingDietaryNeeds },
          restrictions,
          pantries,
          defaultPantry,
          members: members.map(member => ({
            id: `member-${id}-${member.userId}`,
            userId: member.userId,
            displayName: member.name,
            role: member.role,
            restrictions: member.restrictions,
          })),
        },
      ],
      undefined,
      { pantriesRead },
    );
    heldReplicaWrites()?.applyServer({
      rows: locations.map(location => storageLocationRow(id, location)),
    });
    // `holdHomes` states the whole reach; the homes seeded before stay in it.
    holdScopes(SyncScopeKind.Home, [...homes]);
    if (!storesRead) heldReplica()?.transaction(tx => deletePosition(tx, id));
    if (pantriesRead) holdScopes(SyncScopeKind.Pantry, [...homePantries]);
    useStore.setState({ selectedHomeId: id, isHomeSelectionReady: true });
  },
});

/** Home `id` leaves the person's reach: the feed drops it. */
export const leftHome = (id: string): Seed => ({
  land() {
    heldReplicaWrites()?.applyServer({ removed: [{ table: 'home', id }] });
    holdScopes(
      SyncScopeKind.Home,
      reached(SyncScopeKind.Home).filter(home => home !== id),
    );
  },
});

/** The device holds every home the person reaches, and there are none. */
export const noHomes: Seed = {
  land() {
    holdHomes([]);
  },
};

afterEach(() => {
  if (!before) return;
  useStore.setState(before);
  before = null;
});
