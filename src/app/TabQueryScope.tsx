import React from 'react';
import { ApolloProvider, useApolloClient } from '@apollo/client/react';
import { scopedClient } from '#apollo/scopedClient';

/**
 * A hidden tab stays mounted, so its queries stay active. Scoped to the tab, a
 * resync leaves them until the tab is shown again (`homeTabOnScreen`).
 */
export function TabQueryScope({
  tab,
  children,
}: {
  tab: string;
  children: React.ReactNode;
}) {
  const client = useApolloClient();
  return (
    <ApolloProvider client={scopedClient(client, tab)}>
      {children}
    </ApolloProvider>
  );
}
