import type React from 'react';
import { useChangeFeed } from '#hooks/subscriptions/useChangeFeed';
import { useDeviceTimezoneSync } from '#features/notifications/hooks/useDeviceTimezoneSync';
import { useMarkPushOpenedRead } from '#features/notifications/hooks/useMarkPushOpenedRead';
import { useAccountCurrencySync } from '#features/profile/hooks/useAccountCurrencySync';
import { useReachAnnouncements } from '#features/profile/hooks/useReachAnnouncements';
import { useScreenedAnswersFollowServer } from '#features/profile/hooks/useScreenedAnswersFollowServer';
import { useServerFeatureFlagsRead } from '#hooks/settings/useFeatureFlag';
import { useUnitSystemAnswersFollowServer } from './useUnitSystemAnswersFollowServer';

interface AuthenticatedSubscriptionsProps {
  userId: string;
}

/**
 * Mounts the change feed's poke subscription, and only while a user is
 * authenticated — the socket needs a JWT, so connecting earlier fails. The
 * parent's conditional render is what unmounts it on logout.
 */
export const AuthenticatedSubscriptions: React.FC<
  AuthenticatedSubscriptionsProps
> = ({ userId }) => {
  useChangeFeed(userId);
  useReachAnnouncements();

  // Not subscriptions, but they need the same app-wide authenticated mount: a
  // traveller has no reason to open a settings screen, and a currency changed
  // on another device reaches this one only through the resync's re-read.
  useDeviceTimezoneSync();
  useAccountCurrencySync();
  useServerFeatureFlagsRead();
  // Online answers the account's settings shape, dropped as the server's change.
  useUnitSystemAnswersFollowServer();
  useScreenedAnswersFollowServer();
  // A push can be opened before this mounts; it is marked read once it does.
  useMarkPushOpenedRead();

  // This component doesn't render anything - it just runs subscription hooks
  return null;
};
