/**
 * What each home write changes on the device's rows: a home, its creator's
 * membership, and the account's default home.
 */
import type { CreateHomeInput } from '#graphql/generated/schemaTypes';
import type { HomeCreator } from '#features/home/cache/optimisticHome';
import {
  defineRowWrite,
  type RegisteredRowWrite,
} from '#apollo/pendingWrites/defineRowWrite';
import type { ReferenceReader } from '#replica/pendingWrite';
import {
  HOME_DEFAULTS,
  HOME_MEMBERSHIP_DEFAULTS,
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
import type { RowMutator } from '#replica/rowWrites';
import {
  Home_MembershipRowFragmentDoc,
  Home_RowFragmentDoc,
} from '../cache/home.generated';
import { placeholderMembershipId } from '../cache/optimisticHome';
import { CreateHomeDocument } from '#operations/home/home.generated';
import { MarkHomeAsDefaultDocument } from '#operations/home/userSettings.generated';
import { ACCOUNT_TABLE } from '#entities/user/accountRows.generated';
import { accountRowOrder } from '#entities/user/accountWrites';

export type CreateHomeInputs = {
  home: CreateHomeInput & { id: string };
  /** Absent with no auth identity: nobody would own the home, so none is shown. */
  creator?: HomeCreator;
  now: string;
};

export type MarkDefaultHomeInputs = {
  homeId: string;
  /** The account whose default moves; absent on a write queued before it was taken. */
  userId?: string;
};

// The default home is the person's setting, not a home's column.
const markDefaultHome: RowMutator<MarkDefaultHomeInputs> = {
  apply: (edit, { inputs: { homeId, userId } }) => {
    if (userId && edit.read(ACCOUNT_TABLE, userId)) {
      edit.patch(ACCOUNT_TABLE, userId, { defaultHomeId: homeId });
    }
  },
};

export const markHomeAsDefaultWrite = defineRowWrite(
  MarkHomeAsDefaultDocument,
  { ...accountRowOrder, rows: markDefaultHome },
);

/** A home a create makes and its creator's membership, whole, taken as it is made. */
type CompletedHome = {
  homeRow?: HomeFields;
  memberRow?: HomeMembershipFields;
};

/**
 * The home and the creator's Owner membership, complete until the server
 * answers: what the create knows, else what the online tier holds, else the
 * table's default.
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
    defaults: HOME_MEMBERSHIP_DEFAULTS,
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
    defaults: HOME_DEFAULTS,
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
    },
  });
  // A new home has no member sharing dietary needs yet.
  return { homeRow: { ...completed, dietaryNeeds: [] }, memberRow: membership };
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

export const createHomeWrite = defineRowWrite(CreateHomeDocument, {
  rows: createHomeRows,
});
export const updateHomeWrite = defineRowWrite(UpdateHomeDocument, {
  rows: entityFieldsMutator([HOME_TABLE]),
});

/** The home writes, for the kernel's list. */
export const HOME_ROW_WRITES: readonly RegisteredRowWrite[] = [
  createHomeWrite,
  updateHomeWrite,
  markHomeAsDefaultWrite,
];
