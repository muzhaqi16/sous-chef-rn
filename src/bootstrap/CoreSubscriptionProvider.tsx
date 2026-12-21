import React, { useEffect, useState } from 'react';
import {
  useAccountUser,
  useDeviceUpload,
  useIsSignedIn,
  useUser,
  useUsesWithoutAccount,
} from '#store/useAppStore';
import {
  enableAutoReconnect,
  disableAutoReconnect,
} from '#apollo/links/wsLink';
import { AuthenticatedSubscriptions } from './AuthenticatedSubscriptions';
import { AuthenticatedDataProvider } from './AuthenticatedDataProvider';

interface CoreSubscriptionProviderProps {
  children: React.ReactNode;
}

/**
 * Mounts the person's home selection, and with a session the change feed, so
 * the first screen's rows are asked for at once. Without an account there is no
 * feed, only the rows on the phone. Must sit inside `ApolloProvider`, alongside
 * `DataProvider`.
 */
export const CoreSubscriptionProvider: React.FC<
  CoreSubscriptionProviderProps
> = ({ children }) => {
  const person = useUser();
  const user = useAccountUser();
  const withoutAccount = useUsesWithoutAccount();
  // The phone's own rows stay theirs until the account holds them: no feed
  // reads the account over them, nor picks a home among them.
  const uploading = useDeviceUpload() !== null;
  const isAuthenticated = useIsSignedIn() && !uploading;
  const [isTokenReady, setIsTokenReady] = useState(false);

  // Auto-reconnect follows the auth state
  useEffect(() => {
    const initializeWebSocket = () => {
      if (isAuthenticated) {
        // No refresh here: a dial holding an expired token has HTTP rotate it
        // before the socket opens (`wsLink`'s `url()`).
        enableAutoReconnect();
        setIsTokenReady(true);
      } else {
        disableAutoReconnect();
        // Reset for next login
        setIsTokenReady(false);
      }
    };

    initializeWebSocket();
  }, [isAuthenticated]);

  const signedIn = isAuthenticated && !!user?.id && isTokenReady;
  return (
    <>
      {/* Keyed by user, so a new person's hooks start fresh. */}
      {person && (signedIn || withoutAccount) ? (
        <AuthenticatedDataProvider
          key={`data-${person.id}`}
          userId={person.id}
        />
      ) : null}
      {signedIn ? (
        <AuthenticatedSubscriptions key={`subs-${user.id}`} userId={user.id} />
      ) : null}
      {children}
    </>
  );
};
