import { useState } from 'react';
import { t } from '#i18n';
import { toastService } from '#services/toastService';
import { unavailableReason } from '#store/networkAccessors';
import { failureOf } from '#utils/errors/carriedFailure';
import { isStoreResetCancellation } from '#utils/errors/libraryErrorMessages';
import { executeRefreshWithFinally } from '#utils/finallyHelpers';
import { isAbortError } from '#utils/isAbortError';
import { isNetworkError } from '#utils/isNetworkError';
import type { RefreshOutcome } from '#utils/refreshOutcome';

const wasCancelled = (error: unknown): boolean =>
  isAbortError(failureOf(error)) || isStoreResetCancellation(error);

/** Out of reach, a read is answered from the device with no error to show for it. */
function tellIfItFailed(error: unknown): void {
  const unavailable = unavailableReason();
  // The screen itself says what needs an account.
  if (unavailable === 'needsAccount') return;
  if (unavailable === 'offline' || isNetworkError(error)) {
    toastService.error(t('errors.refreshNoConnection'));
  } else if (error !== undefined && !wasCancelled(error)) {
    toastService.error(t('errors.refreshFailed'));
  }
}

/**
 * A refresh the person asks for, by a pull or a button: its spinner, and a
 * toast when it failed, which a screen that keeps its data doesn't show. `ask`
 * answers null when there is nothing to tell: it asked the server for nothing,
 * or has told the person itself.
 */
export function usePullToRefresh(ask: () => Promise<RefreshOutcome | null>) {
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = () => {
    void executeRefreshWithFinally(
      async () => {
        const outcome = await ask();
        if (outcome) tellIfItFailed(outcome.error);
      },
      setRefreshing,
      tellIfItFailed,
    );
  };
  return { refreshing, onRefresh };
}
