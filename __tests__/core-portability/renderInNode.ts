/**
 * Renders for this project, where React Native and so React Native Testing
 * Library cannot load. What it mounts is unmounted after its test.
 */
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'test-renderer';
import type { ApolloClient } from '@apollo/client';
import { providingClient } from '#/test-utils/builders/clientProvider';

// React reports updates outside `act` unless told it is a test.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let mounted: Root[] = [];

/** Renders `ui` under `client`, as the host's root provides it. */
export async function renderInNode(
  ui: ReactElement,
  client: ApolloClient,
): Promise<void> {
  const root = createRoot();
  mounted.push(root);
  await act(async () => {
    root.render(providingClient(client, ui));
  });
}

/** What `hook` returns under `client`; `current` is its latest render's. */
export async function renderHookInNode<T>(
  hook: () => T,
  client: ApolloClient,
): Promise<{ readonly current: T }> {
  let latest: { value: T } | null = null;
  function Probe() {
    latest = { value: hook() };
    return null;
  }
  await renderInNode(createElement(Probe), client);
  return {
    get current(): T {
      if (!latest) throw new Error('The hook has not rendered');
      return latest.value;
    },
  };
}

// A mounted hook keeps its timers, such as the midnight rollover.
afterEach(async () => {
  const ending = mounted;
  mounted = [];
  await act(async () => {
    for (const root of ending) root.unmount();
  });
});
