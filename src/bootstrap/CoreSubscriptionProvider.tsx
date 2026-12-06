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
 * Mounts the signed-in person's data and, once the startup window has passed,
 * the change feed's pokes. Must sit inside `ApolloProvider`, alongside
 * `DataProvider`.
 */
export const CoreSubscriptionProvider: React.FC<
  CoreSubscriptionProviderProps
> = ({ children }) => {
  const user = useUser();
  const isAuthenticated = useIsSignedIn();
  // Gate subscriptions behind auth state — server handles token refresh during WS connection
  const [isTokenReady, setIsTokenReady] = useState(false);
  // Defer WebSocket subscriptions to avoid competing with startup queries on the JS thread
  const [subscriptionsReady, setSubscriptionsReady] = useState(false);

  // Auto-reconnect follows the auth state
  useEffect(() => {
    const initializeWebSocket = () => {
      if (isAuthenticated) {
        // No blocking refresh: `connectionParams` sends the refresh token too,
        // and the server rotates an expired access token during the handshake,
        // so reconnecting is safe even with a stale stored token.
        enableAutoReconnect();
        setIsTokenReady(true);
      } else {
        disableAutoReconnect();
        // Reset for next login
        setIsTokenReady(false);
        setSubscriptionsReady(false);
      }
    };

    initializeWebSocket();
  }, [isAuthenticated]);

  // Render-time reset: clear subscriptions ready state when token becomes invalid
  const [prevIsTokenReady, setPrevIsTokenReady] = useState(isTokenReady);
  if (isTokenReady !== prevIsTokenReady) {
    setPrevIsTokenReady(isTokenReady);
    if (!isTokenReady) {
      setSubscriptionsReady(false);
    }
  }

  // Delay the subscription by 3s so startup reads finish without competing with
  // the WebSocket setup on the JS thread
  useEffect(() => {
    if (isTokenReady) {
      const timer = setTimeout(() => setSubscriptionsReady(true), 3000);
      return () => clearTimeout(timer);
    }
  }, [isTokenReady]);

  return (
    <>
      {/* Only initialize data when user is authenticated AND token is ready. */}
      {/* Key by userId to force remount when user changes - this ensures hooks
          like useDefaultHome reset their refs and fetch fresh data for the new user */}
      {!!isAuthenticated && !!user?.id && !!isTokenReady && (
        <AuthenticatedDataProvider key={`data-${user.id}`} userId={user.id} />
      )}
      {/* Subscriptions deferred by 3s — initial data comes from queries, real-time
          updates can safely start after the startup window completes */}
      {!!isAuthenticated && !!user?.id && !!subscriptionsReady && (
        <AuthenticatedSubscriptions key={`subs-${user.id}`} userId={user.id} />
      )}
      {children}
    </>
  );
};
