import { useApolloClient, useMutation } from '@apollo/client/react';
import {
  chainEntityWrite,
  UnreadVersionError,
} from '#apollo/utils/entityWriteChain';
import { settleMutation } from '#apollo/utils/settleMutation';
import { useTranslation } from '#i18n';
import type { MembershipChanges } from '#entities/home/domain/home';
import { HOME_MEMBERSHIP_TABLE } from '#entities/home/homeRows.generated';
import { UpdateMembershipDocument } from '#operations/home/home.generated';
import { heldRow } from '#replica/useRow';

/**
 * The membership's version: the newer of its last answer's, which only Apollo
 * holds, and the row the feed read.
 */
const membershipVersion = (
  answered: number | undefined,
  id: string,
): number | undefined => {
  const held = heldRow(HOME_MEMBERSHIP_TABLE, id)?.version;
  if (answered === undefined) return held;
  return held === undefined ? answered : Math.max(answered, held);
};

/**
 * A manager's change to a member's role or what it grants, sent at the
 * version the device holds. Resolves whether it landed; a refusal is alerted.
 */
export function useUpdateMembership() {
  const { t } = useTranslation();
  const client = useApolloClient();
  // No update callback: the answer normalizes by Membership id. A manual
  // `cache.modify` on a permission-only toggle writes `role: undefined`, which
  // deletes the field and blanks the card.
  const [update] = useMutation(UpdateMembershipDocument);

  const updateMembership = async (
    id: string,
    changes: MembershipChanges,
  ): Promise<boolean> => {
    const settled = await settleMutation(
      () =>
        chainEntityWrite(
          client.cache,
          { __typename: 'Membership', id },
          answered => {
            const version = membershipVersion(answered, id);
            return version === undefined
              ? Promise.reject(new UnreadVersionError('Membership'))
              : update({ variables: { input: { id, ...changes, version } } });
          },
        ),
      {
        document: UpdateMembershipDocument,
        fallback: t('errors.updateMemberRoleFailed'),
      },
    );
    return settled.status !== 'failed';
  };

  return { updateMembership };
}
