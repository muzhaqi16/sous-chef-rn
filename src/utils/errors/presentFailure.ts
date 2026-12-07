import { t } from '#i18n';
import { alertService } from '#services/alertService';
import { noteTrouble } from '#services/toastService';
import type { Refusal } from '#domain/refusal';

/** What a settled failure shows: its refusal picks the buttons. */
interface PresentedFailure {
  title: string;
  body: string;
  refusal?: Pick<Refusal, 'kind'>;
}

/** Alerts a failure; a version conflict offers `onConflictRefresh` as Refresh. */
export function presentFailure(
  failure: PresentedFailure,
  { onConflictRefresh }: { onConflictRefresh?: () => void } = {},
): void {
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
