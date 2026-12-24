import { useEffect, useEffectEvent, useRef } from 'react';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { answerPushAsk } from '#store/accessors';
import { usePushAskAnswered, useAccountUser } from '#store/useAppStore';
import { useNotificationSettings } from '#features/notifications/hooks/useNotificationSettings';
import { featureHintsSuppressed } from '#hooks/settings/useFeatureHint';
import { useUnpromptedSlot } from '#hooks/ui/tutorialSession';
import { useOverlayOpen } from '#components/providers/OverlayBackdropProvider';
import { useSoonestDatedItem } from '#features/pantry/hooks/useSoonestDatedItem';
import { useTurnOnPush } from './useTurnOnPush';

const t = translateIn('notifications');

const EXPIRY_PUSH_ASK = 'expiry_push_ask';

/**
 * Asks once per account, where the dates show, to turn notifications on once
 * the pantry holds dated food: never with push on or during onboarding. It
 * names the food expiring first; the system prompt follows a yes. Unasked, it
 * takes the session's one slot and waits out a sheet or dialog. The food is
 * read only while the ask can still show or the caller wants it, and returned.
 */
export function useExpiryPushAsk({
  pantryId,
  isFocused,
  nameWanted,
}: {
  pantryId: string | null | undefined;
  isFocused: boolean;
  /** The caller reads the returned name too. */
  nameWanted: boolean;
}): string | null {
  const user = useAccountUser();
  const userId = user?.id;
  const answered = usePushAskAnswered(userId);
  const { settings, hasPreferences, updateMultipleSettings } =
    useNotificationSettings();
  const { hasPermission, turnOnPush } = useTurnOnPush(updateMultipleSettings);
  const slot = useUnpromptedSlot(EXPIRY_PUSH_ASK);
  const overlayOpen = useOverlayOpen();

  // Push on in the app and allowed by the device: there is nothing to ask.
  // Unknown until both have been read.
  const pushOn = hasPermission === true && settings.isPushEnabled;
  const known = hasPreferences && hasPermission !== null;
  // Detox runs keep the dialog out of the way, as they do tips.
  const mayAsk =
    !featureHintsSuppressed() &&
    !!user?.isOnboarded &&
    !!userId &&
    !answered &&
    known &&
    !pushOn;
  const datedItemName = useSoonestDatedItem(pantryId, {
    skip: !isFocused || !(mayAsk || nameWanted),
  });
  const shouldAsk =
    mayAsk && isFocused && datedItemName !== null && slot.free && !overlayOpen;

  // One dialog per visit, however often this re-renders while it shows.
  const askedRef = useRef(false);
  const ask = useEffectEvent((item: string, account: string) => {
    if (askedRef.current) return;
    askedRef.current = true;
    slot.claim();
    const answer = () => answerPushAsk(account);
    alertService.alert(
      t('notifications.expiryAsk.title'),
      t('notifications.expiryAsk.message', { item }),
      [
        { text: t('labels.notNow'), style: 'cancel', onPress: answer },
        {
          text: t('notifications.expiryAsk.turnOn'),
          onPress: () => {
            answer();
            void turnOnPush({ isExpirationNotificationsEnabled: true });
          },
        },
      ],
    );
  });
  useEffect(() => {
    if (shouldAsk && datedItemName && userId) ask(datedItemName, userId);
  }, [shouldAsk, datedItemName, userId]);

  return datedItemName;
}
