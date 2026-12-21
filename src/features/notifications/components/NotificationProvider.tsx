import React from 'react';
import { useIsSignedIn, useAccountUser } from '#store/useAppStore';
import { useDrawArrivalsWhileAway } from './useDrawArrivalsWhileAway';
import { usePushTapHandlers } from './usePushTapHandlers';

interface NotificationProviderProps {
  children: React.ReactNode;
}

/**
 * Holds the push tap handlers and the arrival draw as side effects. Returns
 * null, so re-rendering on auth state changes reconciles nothing and cannot
 * cascade into the app tree.
 */
const NotificationListener: React.FC = () => {
  const user = useAccountUser();
  const isAuthenticated = useIsSignedIn();

  const skip = !isAuthenticated || !user;
  usePushTapHandlers(skip ? undefined : user.id);
  useDrawArrivalsWhileAway(!skip);

  return null;
};

/** Static wrapper — it takes no state, so it never re-renders its children. */
export const NotificationProvider: React.FC<NotificationProviderProps> = ({
  children,
}) => {
  return (
    <>
      <NotificationListener />
      {children}
    </>
  );
};
