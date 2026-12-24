import type { DocumentNode } from 'graphql';
import { useApolloClient, useMutation } from '@apollo/client/react';
import { chainEntityWrite } from '#apollo/utils/entityWriteChain';
import { settleMutation } from '#apollo/utils/settleMutation';
import { HOME_TABLE } from '#entities/home/homeRows.generated';
import { useTranslation } from '#i18n';
import {
  DisableHomeJoinLinkDocument,
  EnableHomeJoinLinkDocument,
} from '#operations/home/home.generated';

/**
 * Opens or closes a home's join link, online only, each sent at the newest
 * version of the home the device holds; a home it does not hold fails unsent.
 * Each resolves whether it landed; a refusal is alerted.
 */
export function useHomeJoinLink(homeId: string) {
  const { t } = useTranslation('home');
  const client = useApolloClient();
  const [enable] = useMutation(EnableHomeJoinLinkDocument);
  const [disable] = useMutation(DisableHomeJoinLinkDocument);

  const settleAtNewestVersion = async (
    document: DocumentNode,
    send: (version: number) => Promise<{ data?: unknown; error?: unknown }>,
  ): Promise<boolean> => {
    const settled = await settleMutation(
      () =>
        chainEntityWrite(
          client.cache,
          { __typename: 'Home', id: homeId },
          HOME_TABLE,
          send,
        ),
      { document, fallback: t('errors.updateHomeFailed') },
    );
    return settled.status !== 'failed';
  };

  /** Mints a join code and its link server-side; a code already minted is kept. */
  const enableJoinLink = () =>
    settleAtNewestVersion(EnableHomeJoinLinkDocument, version =>
      enable({ variables: { input: { id: homeId, version } } }),
    );

  /** Closes the link and discards its code, so no link already shared joins. */
  const disableJoinLink = () =>
    settleAtNewestVersion(DisableHomeJoinLinkDocument, version =>
      disable({ variables: { input: { id: homeId, version } } }),
    );

  return { enableJoinLink, disableJoinLink };
}
