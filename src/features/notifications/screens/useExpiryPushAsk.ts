import { useEffect, useEffectEvent, useRef } from 'react';
import { t } from '#i18n';
import { alertService } from '#services/alertService';
import { storeApi } from '#store';
import { useAppStore, useUser } from '#store/useAppStore';
import { useNotificationSettings } from '#features/notifications/hooks/useNotificationSettings';
import { featureHintsSuppressed } from '#hooks/settings/useFeatureHint';
import { useUnpromptedSlot } from '#hooks/ui/tutorialSession';
import { useOverlayOpen } from '#components/providers/OverlayBackdropProvider';
import { useSoonestDatedItem } from '#features/pantry/hooks/useSoonestDatedItem';
import { useTurnOnPush } from './useTurnOnPush';

const EXPIRY_PUSH_ASK = 'expiry_push_ask';

/**
 * Asks to turn notifications on once the pantry first holds dated food, on
 * the screen where the dates show: once per account on this device, never
 * while push is already on, never during onboarding. The ask names the food
 * that expires first; the system prompt shows only after a yes. It is an
 * unasked prompt: it takes the session's one slot, so it never shares the
 * screen with a tour, and it waits while a sheet or dialog is up. The food is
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
  const user = useUser();
  const userId = user?.id;
  const answered = useAppStore(state =>
    userId ? state.pushAskAnswered[userId] : undefined,
  );
  const { settings, hasPreferences, updateMultipleSettings } =
    useNotificationSettings();
  const { hasPermission, turnOnPush } = useTurnOnPush(updateMultipleSettings);
  const slot = useUnpromptedSlot(EXPIRY_PUSH_ASK);
  const overlayOpen = useOverlayOpen();

  // Push on in the app and allowed by the device: there is nothing to ask.
  // Unknown until both have been read.
  const pushOn = hasPermission === true && settings.pushEnabled;
  const known = hasPreferences && hasPermission !== null;
  // Detox runs keep the dialog out of the way, as they do tips.
  const mayAsk =
    !featureHintsSuppressed() &&
    !!user?.onBoarded &&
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
    const answer = () => storeApi.getState().answerPushAsk(account);
    alertService.alert(
      t('notifications.expiryAsk.title'),
      t('notifications.expiryAsk.message', { item }),
      [
        { text: t('labels.notNow'), style: 'cancel', onPress: answer },
        {
          text: t('notifications.expiryAsk.turnOn'),
          onPress: () => {
            answer();
            void turnOnPush({ expirationNotifications: true });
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
