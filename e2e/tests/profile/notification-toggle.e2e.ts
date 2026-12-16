/**
 * A notification switch must flip on ONE tap — same assertion as
 * `app-settings-toggle.e2e.ts`, on the screen rendering from
 * `GetNotificationPreferences` rather than `GetUserSettings`. iOS reports the
 * value as '1'/'0'; `tapToggleOnce` polls, so a flip-then-revert still fails.
 */

import { by, element, waitFor } from 'detox';
import { bootstrapAuthenticatedSession } from '../../helpers/auth';
import { relaunchToHomeTab } from '../../helpers/flows';
import {
  dismissSavePasswordPrompt,
  tapByID,
  tapToggleOnce,
} from '../../helpers/actions';
import { TIMEOUTS } from '../../helpers/waitFor';
import { kitTestIDs } from '../../../src/components/testIDs';
import { notificationsTestIDs } from '../../../src/features/notifications/testIDs';
import { profileTestIDs } from '../../../src/features/profile/testIDs';

const TARGET = notificationsTestIDs.settingSwitch('isEmailEnabled');

describe('Notification settings — single tap', () => {
  beforeAll(async () => {
    await bootstrapAuthenticatedSession();
    await dismissSavePasswordPrompt();
    await relaunchToHomeTab();
    // Profile sits in Today's header.
    await tapByID(kitTestIDs.tab('Today'));
    await tapByID(kitTestIDs.tab('Profile'));
    await tapByID(profileTestIDs.menuItem('notifications'));
    await waitFor(element(by.id(TARGET)))
      .toBeVisible()
      .withTimeout(TIMEOUTS.NETWORK);
  });

  it('flips a toggle on one tap', async () => {
    const { before, after } = await tapToggleOnce(TARGET);

    if (before === after) {
      throw new Error(
        `Toggle did not change on a single tap (stayed at ${before})`,
      );
    }
  });
});
