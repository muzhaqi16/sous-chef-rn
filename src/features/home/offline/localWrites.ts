/**
 * What each home write changes on the device, as a pending layer. The server's
 * answer writes its own rows; `commit` adds what it cannot state.
 */
import type { LocalWrite } from '#apollo/pendingWrites/types';
import type { CreateHomeInput } from '#graphql/generated/schemaTypes';
import {
  writeLocalHome,
  type HomeCreator,
} from '#features/home/cache/optimisticHome';
import { addToHomesCache } from '#features/home/hooks/homeCacheUpdaters';
import { applyDefaultHome } from '#features/home/utils/defaultHomeCacheWrites';
import { bindLocalWrite } from '#apollo/pendingWrites/bindLocalWrite';
import type { ReferenceReader } from '#apollo/pendingWrites/localEffects';
import { operationNameOf } from '#apollo/utils/documentOperation';
import {
  HOME_MEMBERSHIP_TABLE,
  HOME_TABLE,
  type HomeFields,
  type HomeMembershipFields,
} from '#entities/home/homeRows.generated';
import {
  MembershipRole,
  MembershipStatus,
} from '#graphql/generated/schemaTypes';
import { UpdateHomeDocument } from '#operations/home/home.generated';
import { entityFieldsMutator } from '#replica/entityFieldsMutator';
import type { RowMutator, RowMutatorTable, RowRead } from '#replica/rowWrites';
import {
  Home_MembershipRowFragmentDoc,
  Home_RowFragmentDoc,
} from '../cache/home.generated';
import {
  NEUTRAL_LOCAL_HOME,
  NEUTRAL_LOCAL_HOME_BY_TYPE,
  NEUTRAL_LOCAL_MEMBERSHIP,
  NEUTRAL_LOCAL_MEMBERSHIP_BY_TYPE,
} from '../cache/homeRowNeutral.generated';
import { placeholderMembershipId } from '../cache/optimisticHome';
import { CreateHomeDocument } from '#operations/home/home.generated';
import { MarkHomeAsDefaultDocument } from '#operations/home/userSettings.generated';

export type CreateHomeInputs = {
  home: CreateHomeInput & { id: string };
  /** Absent with no auth identity: nobody would own the home, so none is shown. */
  creator?: HomeCreator;
  now: string;
};

export const createHome: LocalWrite<CreateHomeInputs> = {
  apply(cache, { inputs: { home, creator, now } }) {
    if (creator) writeLocalHome(cache, home.id, home, creator, now);
  },
  // The answer states the home whole, with the server's membership in place of
  // the placeholder, which leaves with this layer.
  commit(cache, { inputs: { home } }) {
    addToHomesCache(
      cache,
      { __typename: 'Home', id: home.id },
      { position: 'end' },
    );
  },
};

export type MarkDefaultHomeInputs = { homeId: string };

const showDefaultHome: LocalWrite<MarkDefaultHomeInputs>['apply'] = (
  cache,
  { inputs: { homeId } },
) => {
  applyDefaultHome(cache, homeId);
};

export const markDefaultHome: LocalWrite<MarkDefaultHomeInputs> = {
  apply: showDefaultHome,
  // The payload never returns the flag.
  commit: showDefaultHome,
};

// Each document this feature sends as a local write, bound to its write.
export const createHomeWrite = bindLocalWrite(CreateHomeDocument, createHome);
export const markHomeAsDefaultWrite = bindLocalWrite(
  MarkHomeAsDefaultDocument,
  markDefaultHome,
);

// What the same writes change in the replica's rows, while `localReplica` is on.

/** A home a create makes and its creator's membership, whole, taken as it is made. */
type CompletedHome = {
  homeRow?: HomeFields;
  memberRow?: HomeMembershipFields;
};

/**
 * The home and the creator's Owner membership, complete until the server
 * answers: what the create knows, else what the online tier holds, else the
 * schema's neutral, as `writeLocalHome` writes them to Apollo's cache.
 */
function completeHome(
  reference: ReferenceReader,
  { home, creator, now }: Partial<CreateHomeInputs>,
): CompletedHome {
  // With no identity there is no owner: the home waits for its answer.
  if (!home || !creator || !now) return {};
  const membership = reference.complete({
    fragment: Home_MembershipRowFragmentDoc,
    fragmentName: 'home_membershipRow',
    neutral: NEUTRAL_LOCAL_MEMBERSHIP,
    neutralByType: NEUTRAL_LOCAL_MEMBERSHIP_BY_TYPE,
    known: {
      __typename: 'Membership',
      id: placeholderMembershipId(home.id),
      homeId: home.id,
      userId: creator.id,
      role: MembershipRole.Owner,
      status: MembershipStatus.Active,
      displayName: creator.displayName ?? null,
      canManageHome: true,
      canViewPantry: true,
      canEditPantry: true,
      canAddItems: true,
      canRemoveItems: true,
      canInviteOthers: true,
      user: {
        __typename: 'User',
        id: creator.id,
        email: creator.email ?? null,
        displayName: creator.displayName ?? null,
      },
    },
  });
  const completed = reference.complete({
    fragment: Home_RowFragmentDoc,
    fragmentName: 'home_row',
    neutral: NEUTRAL_LOCAL_HOME,
    neutralByType: NEUTRAL_LOCAL_HOME_BY_TYPE,
    known: {
      __typename: 'Home',
      id: home.id,
      name: home.name,
      description: home.description ?? null,
      timezone: home.timezone ?? null,
      currency: home.currency ?? null,
      isPublic: home.isPublic ?? false,
      allowJoinCode: home.allowJoinCode ?? false,
      maxMembers: home.maxMembers ?? null,
      version: 1,
      createdAt: now,
      updatedAt: now,
      myMembership: {
        __typename: 'Membership',
        id: placeholderMembershipId(home.id),
      },
    },
  });
  // Its connections are other rows: the membership is its own row.
  const {
    membersConnection: _members,
    invitesConnection: _invites,
    pantriesConnection: _pantries,
    ...homeRow
  } = completed;
  return {
    homeRow,
    memberRow: { ...membership, membershipStatus: membership.status },
  };
}

const createHomeRows: RowMutator<CreateHomeInputs & CompletedHome> = {
  captures: ['homeRow', 'memberRow'],
  capture: (_read, _variables, { given, reference }) =>
    completeHome(reference, given),
  apply: (edit, { inputs: { homeRow, memberRow } }) => {
    if (!homeRow || !memberRow) return;
    if (!edit.read(HOME_TABLE, homeRow.id)) edit.put(HOME_TABLE, homeRow);
    if (!edit.read(HOME_MEMBERSHIP_TABLE, memberRow.id)) {
      edit.put(HOME_MEMBERSHIP_TABLE, memberRow);
    }
  },
};

/** Every held home's default flag, with `homeId` the one default. */
const defaultFlags = (read: RowRead, homeId: string) =>
  read.select(HOME_TABLE, '1 = 1').map(({ id }) => ({
    id,
    isDefault: id === homeId,
  }));

const markDefaultHomeRows: RowMutator<MarkDefaultHomeInputs> = {
  apply: (edit, { inputs: { homeId } }) => {
    for (const { id, isDefault } of defaultFlags(edit, homeId)) {
      edit.patch(HOME_TABLE, id, { isDefault });
    }
  },
  // The payload never returns the flag.
  commit: (read, { inputs: { homeId } }) =>
    defaultFlags(read, homeId).map(row => ({
      table: HOME_TABLE.name,
      row,
    })),
};

/** What each local-first home write changes in the replica's rows. */
export const HOME_ROW_MUTATORS: RowMutatorTable = {
  [operationNameOf(CreateHomeDocument)]: createHomeRows,
  [operationNameOf(MarkHomeAsDefaultDocument)]: markDefaultHomeRows,
  [operationNameOf(UpdateHomeDocument)]: entityFieldsMutator([HOME_TABLE]),
};
