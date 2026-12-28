import { useEffect, useEffectEvent, useState } from 'react';
import {
  isDayApart,
  isPantryCheckDue,
  isSettledHome,
  type PantryAccuracy,
} from '#domain/pantryCheck';
import { useHomeStock } from '#entities/home/homeData';
import { useToday } from '#hooks/app/useToday';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { featureHintsSuppressed } from '#hooks/settings/useFeatureHint';
import {
  useTutorialSession,
  useUnpromptedSlot,
} from '#hooks/ui/tutorialSession';
import { useTranslation } from '#i18n';
import { requirePlatform } from '#platform/install';
import { Telemetry } from '#services/telemetry';
import {
  recordPantryCheckSettled,
  recordPantryCheckShown,
} from '#store/accessors';
import { reviewPacing } from '#store/reviewPromptAccessors';
import {
  useAccountUser,
  usePantryCheckMoments,
  useSelectedHomeId,
  useUsageDataConsent,
} from '#store/useAppStore';
import { useRecordPantryAccuracy } from '../hooks/useRecordPantryAccuracy';

const PANTRY_CHECK = 'pantry_check';

/** How long the thanks stays before the card leaves. */
export const THANKS_MS = 3_000;

/**
 * Asks an account now and then how close its home's pantry is to the kitchen:
 * a settled home only, with usage data shared, and in a session that has asked
 * nothing else. Shown, it takes the session's one unasked slot and stays until
 * it is answered, put away or the session ends.
 */
export function usePantryCheck({ isFocused }: { isFocused: boolean }) {
  const { t } = useTranslation('pantry');
  const user = useAccountUser();
  const userId = user?.id;
  const homeId = useSelectedHomeId();
  const today = useToday();
  const flagOn = useFeatureFlag('pantryCheck');
  const sharesUsage = useUsageDataConsent();
  const session = useTutorialSession();
  const slot = useUnpromptedSlot(PANTRY_CHECK);
  const last = usePantryCheckMoments(userId);
  const recordAccuracy = useRecordPantryAccuracy();
  const [thanks, setThanks] = useState<'none' | 'showing' | 'shown'>('none');

  // Detox runs keep the card out of the way, as they do tips.
  const mayAsk =
    flagOn && sharesUsage && !!user?.isOnboarded && !featureHintsSuppressed();
  const home = useHomeStock(mayAsk ? homeId : null);
  const eligible = home !== null && isSettledHome(home, today) && slot.free;
  const asking =
    eligible &&
    !!last &&
    last.settledAt === null &&
    last.shownAt >= session.startedAt;

  const show = useEffectEvent((account: string) => {
    const now = Date.now();
    if (session.guided || !isPantryCheckDue(last, now)) return;
    if (!isDayApart(reviewPacing().lastRequestedAt, now)) return;
    slot.claim();
    recordPantryCheckShown(account, now);
    Telemetry.trackEvent('pantry_check_shown');
  });
  useEffect(() => {
    if (eligible && isFocused && userId) show(userId);
  }, [eligible, isFocused, userId]);

  useEffect(() => {
    if (thanks !== 'showing') return;
    const timer = setTimeout(() => setThanks('shown'), THANKS_MS);
    return () => clearTimeout(timer);
  }, [thanks]);

  const settle = () => {
    if (userId) recordPantryCheckSettled(userId, Date.now());
  };
  return {
    open: asking || thanks === 'showing',
    /** Answered: the card says thanks, and still does as it leaves. */
    answered: !asking && thanks !== 'none',
    answer: (accuracy: PantryAccuracy) => {
      if (!homeId) return;
      settle();
      setThanks('showing');
      recordAccuracy(homeId, accuracy);
      Telemetry.trackEvent('pantry_check_answered', { answer: accuracy });
      requirePlatform('screenReader').announce(t('pantryCheck.thanks'));
    },
    /** Not now: no answer is recorded. */
    dismiss: () => {
      settle();
      setThanks('none');
      Telemetry.trackEvent('pantry_check_dismissed');
    },
  };
}
