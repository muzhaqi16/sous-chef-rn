import type { ConsentAskedIn } from '#entities/account/domain/consent';
import {
  heldReceiptPhotoConsent,
  useReceiptPhotoConsentAnswer,
  useRecordReceiptPhotoConsent,
} from '#entities/account/consentData';
import { useRereadAccount } from '#entities/account/accountData';
import { useIsApiUnavailable } from '#store/useAppStore';
import { RECEIPT_PHOTO_NOTICE_VERSION } from '../domain/photoConsent';

/** Whether the account lets the server read its receipt photos; null until asked. */
export type ReceiptPhotoConsent = 'granted' | 'declined' | null;

const consentOf = (
  answer: { isGranted: boolean } | null,
): ReceiptPhotoConsent => {
  if (!answer) return null;
  return answer.isGranted ? 'granted' : 'declined';
};

/** The account's answer as the device holds it now, for a handler. */
export const receiptPhotoConsentNow = (): ReceiptPhotoConsent =>
  consentOf(heldReceiptPhotoConsent());

/**
 * The account's answer about the server reading receipt photos, for every
 * device signed in, and how to give one: in the scan's prompt or in App
 * Settings.
 */
export function useReceiptPhotoConsent() {
  const consent = consentOf(useReceiptPhotoConsentAnswer());
  const record = useRecordReceiptPhotoConsent();
  const reread = useRereadAccount();
  return {
    consent,
    /** An answer is recorded online only: the server orders them. */
    canAnswer: !useIsApiUnavailable(),
    /** Records an answer with the notice shown; resolves how it ended. */
    answer: (isGranted: boolean, askedIn: ConsentAskedIn) =>
      record({
        isGranted,
        askedIn,
        noticeVersion: RECEIPT_PHOTO_NOTICE_VERSION,
      }),
    /** A refused photo upload: the account's answer may have changed. */
    readAgain: () => {
      void reread();
    },
  };
}
