import type { ApolloClient } from '@apollo/client';
import { useApolloClient } from '@apollo/client/react';
import { settleMutation } from '#apollo/utils/settleMutation';
import {
  ConsentPurpose,
  ConsentSource,
  ErrorCode,
} from '#graphql/generated/schemaTypes';
import { t } from '#i18n';
import { RecordConsentDocument } from '#operations/user/user.generated';
import { signedInUserId } from '#store/accessors';
import { useUserId } from '#store/useAppStore';
import { generateEntityId } from '#utils/generateEntityId';
import { heldAccountRow, rereadAccountRow, useAccountRow } from './accountRow';
import type { AccountRow } from './accountRows.generated';
import type {
  ConsentAnswer,
  ConsentAskedIn,
  ConsentOutcome,
} from './domain/consent';

const answerOf = (row: AccountRow | null): ConsentAnswer | null => {
  const consent = row?.receiptPhotoReadingConsent;
  return consent ? { id: consent.id, isGranted: consent.isGranted } : null;
};

const SOURCE_OF = {
  prompt: ConsentSource.Prompt,
  settings: ConsentSource.Settings,
} satisfies Record<ConsentAskedIn, ConsentSource>;

/** The account's answer about the server reading receipt photos, live. */
export const useReceiptPhotoConsentAnswer = (): ConsentAnswer | null =>
  answerOf(useAccountRow(useUserId() ?? null));

/** That answer as the device holds it now, for a handler. */
export const heldReceiptPhotoConsent = (): ConsentAnswer | null => {
  const userId = signedInUserId();
  return answerOf(userId ? heldAccountRow(userId) : null);
};

/** An answer the person gave, with the notice they were shown. */
export interface ConsentGiven {
  isGranted: boolean;
  askedIn: ConsentAskedIn;
  noticeVersion: string;
}

/**
 * Records an answer for every device of the account, over the one the device
 * showed. Online only: the server orders the answers and refuses a yes over
 * any but the latest. Recorded or refused, the account is read again, as the
 * answer states no row.
 */
async function recordReceiptPhotoConsent(
  client: ApolloClient,
  { isGranted, askedIn, noticeVersion }: ConsentGiven,
): Promise<ConsentOutcome> {
  const settled = await settleMutation(
    () =>
      client.mutate({
        mutation: RecordConsentDocument,
        variables: {
          input: {
            id: generateEntityId(),
            purpose: ConsentPurpose.ReceiptPhotoReading,
            isGranted,
            noticeVersion,
            source: SOURCE_OF[askedIn],
            answeredAt: new Date().toISOString(),
            replacesConsentId: heldReceiptPhotoConsent()?.id ?? null,
          },
        },
      }),
    {
      document: RecordConsentDocument,
      fallback: t('settings.updateFailed'),
      present: 'none',
    },
  );
  const conflict = settled.failure?.code === ErrorCode.Conflict;
  if (settled.status === 'applied' || conflict) await rereadAccountRow(client);
  if (settled.status === 'applied') return 'recorded';
  return conflict ? 'conflict' : 'failed';
}

/** {@link recordReceiptPhotoConsent}, for a hook's handlers. */
export function useRecordReceiptPhotoConsent(): (
  given: ConsentGiven,
) => Promise<ConsentOutcome> {
  const client = useApolloClient();
  return given => recordReceiptPhotoConsent(client, given);
}

/**
 * Reads the account again: a refused photo upload can mean another device
 * withdrew the answer this one holds.
 */
export function useRereadAccount(): () => void {
  const client = useApolloClient();
  return () => {
    void rereadAccountRow(client);
  };
}
