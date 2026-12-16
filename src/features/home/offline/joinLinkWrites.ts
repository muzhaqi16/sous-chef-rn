import type { DocumentNode } from 'graphql';
import { useMutation } from '@apollo/client/react';
import { UnreadVersionError } from '#apollo/utils/entityWriteChain';
import { settleMutation } from '#apollo/utils/settleMutation';
import { HOME_TABLE } from '#entities/home/homeRows.generated';
import { useTranslation } from '#i18n';
import {
  DisableHomeJoinLinkDocument,
  EnableHomeJoinLinkDocument,
} from '#operations/home/home.generated';
import { heldRow } from '#replica/useRow';

/**
 * Opens or closes a home's join link, online only, each sent at the version of
 * the home the device holds as it sends; a home it does not hold fails unsent.
 * Each resolves whether it landed; a refusal is alerted.
 */
export function useHomeJoinLink(homeId: string) {
  const { t } = useTranslation();
  const [enable] = useMutation(EnableHomeJoinLinkDocument);
  const [disable] = useMutation(DisableHomeJoinLinkDocument);

  const settleAtHeldVersion = async (
    document: DocumentNode,
    send: (version: number) => Promise<{ data?: unknown; error?: unknown }>,
  ): Promise<boolean> => {
    const settled = await settleMutation(
      () => {
        const version = heldRow(HOME_TABLE, homeId)?.version;
        return version === undefined
          ? Promise.reject(new UnreadVersionError('Home'))
          : send(version);
      },
      { document, fallback: t('errors.updateHomeFailed') },
    );
    return settled.status !== 'failed';
  };

  /** Mints a join code and its link server-side; a code already minted is kept. */
  const enableJoinLink = () =>
    settleAtHeldVersion(EnableHomeJoinLinkDocument, version =>
      enable({ variables: { input: { id: homeId, version } } }),
    );

  /** Closes the link and discards its code, so no link already shared joins. */
  const disableJoinLink = () =>
    settleAtHeldVersion(DisableHomeJoinLinkDocument, version =>
      disable({ variables: { input: { id: homeId, version } } }),
    );

  return { enableJoinLink, disableJoinLink };
}
