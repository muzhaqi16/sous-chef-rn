import { useEffect, useEffectEvent, useRef } from 'react';
import { useTranslation } from '#i18n';
import { requirePlatform } from '#platform/install';

interface FinishedAnnouncement {
  listId: string | undefined;
  /** Lines left to buy; undefined until read. */
  remaining: number | undefined;
  /** The Shopping tab is on screen, showing its finished state. */
  showsFinished: boolean;
}

/**
 * Says the list is finished as its last line goes: the row under a screen
 * reader's focus leaves, and nothing else tells them why. Silent on opening a
 * finished list or switching to one.
 */
export function useFinishedAnnouncement({
  listId,
  remaining,
  showsFinished,
}: FinishedAnnouncement) {
  const { t } = useTranslation('shoppingList');
  const before = useRef({ listId, remaining });

  const announce = useEffectEvent(() => {
    if (!showsFinished) return;
    requirePlatform('screenReader').announce(
      t('shoppingListScreens.finishedTitle'),
    );
  });

  useEffect(() => {
    const last = before.current;
    before.current = { listId, remaining };
    if (last.listId === listId && !!last.remaining && remaining === 0) {
      announce();
    }
  }, [listId, remaining]);
}
