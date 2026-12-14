import React, { useEffect, useState } from 'react';
import { useIsSignedIn, useUser } from '#store/useAppStore';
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
 * Mounts the signed-in person's data and the change feed with the session, so
 * the first screen's rows are asked for at once. Must sit inside
 * `ApolloProvider`, alongside `DataProvider`.
 */
export const CoreSubscriptionProvider: React.FC<
  CoreSubscriptionProviderProps
> = ({ children }) => {
  const user = useUser();
  const isAuthenticated = useIsSignedIn();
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
      {signedIn ? (
        <>
          <AuthenticatedDataProvider key={`data-${user.id}`} userId={user.id} />
          <AuthenticatedSubscriptions
            key={`subs-${user.id}`}
            userId={user.id}
          />
        </>
      ) : null}
      {children}
    </>
  );
};
