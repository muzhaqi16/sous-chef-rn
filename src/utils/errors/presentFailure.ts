import { t } from '#i18n';
import { alertService } from '#services/alertService';
import { NEEDS_ACCOUNT } from '#utils/errors/needsAccountError';
import { offerAccount } from '#services/auth/accountOffer';
import { noteTrouble } from '#services/toastService';
import type { Refusal } from '#domain/refusal';

/** What a settled failure shows: its code or refusal picks the buttons. */
interface PresentedFailure {
  code?: string | null;
  title: string;
  body: string;
  refusal?: Pick<Refusal, 'kind'>;
}

/**
 * Alerts a failure; a version conflict offers `onConflictRefresh` as Refresh,
 * and what needs an account offers to create one.
 */
export function presentFailure(
  failure: PresentedFailure,
  { onConflictRefresh }: { onConflictRefresh?: () => void } = {},
): void {
  if (failure.code === NEEDS_ACCOUNT) {
    offerAccount();
    return;
  }
  if (failure.refusal?.kind === 'versionConflict' && onConflictRefresh) {
    // Still a failure, though it offers a choice.
    noteTrouble();
    alertService.alert(failure.title, failure.body, [
      { text: t('labels.refresh'), onPress: onConflictRefresh },
      { text: t('labels.cancel'), style: 'cancel' },
    ]);
    return;
  }
  alertService.alert(failure.title, failure.body);
}
