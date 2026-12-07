import React, { type ReactElement, type ReactNode } from 'react';
import { ApolloClient, type ApolloLink } from '@apollo/client';
import { ApolloProvider } from '@apollo/client/react';
import {
  act,
  render,
  renderHook,
  type RenderOptions,
} from '@testing-library/react-native';
import { makeCache } from '#apollo/cache';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import type { FeatureFlag } from '#config/featureFlags';
import { overrideBuildFlags } from '#hooks/settings/useFeatureFlag';
import { useStore, type RootState } from '#store';
import { attachReplicaForSeeds } from '../listRowSeed';
import { deviceClient } from './deviceClient';
import {
  EdgeServer as PlainEdgeServer,
  type AnswerOf as EdgeAnswerOf,
} from './edgeServer';
import { seedDevice, type Seed } from './seed';

/**
 * One answer for `TDocument` that cases share, as `EdgeServer.answers` takes
 * it.
 */
export type AnswerOf<TDocument> = EdgeAnswerOf<TDocument>;

/**
 * The `EdgeServer` a render waits on: its waits and releases run inside
 * `act`, so what an answer starts has rendered once one resolves.
 */
export class EdgeServer extends PlainEdgeServer {
  protected override async within(work: () => Promise<void>): Promise<void> {
    await act(work);
  }
}

interface DeviceOptions extends Omit<RenderOptions, 'wrapper'> {
  /** What the device holds before the render. */
  seed?: readonly Seed[];
  /** Where requests go: an `EdgeServer`'s link, or another fake's. */
  link?: ApolloLink;
  /** The build's flags this test states; each test starts with the build's own. */
  buildFlags?: Partial<Record<FeatureFlag, boolean>>;
  /**
   * Requests pass through the app's own links (offline read, the queue,
   * auth…) before `link`, as on a device (`deviceClient`). Opt-in for now.
   */
  realLinks?: boolean;
}

type DeviceSetup = Pick<
  DeviceOptions,
  'seed' | 'link' | 'buildFlags' | 'realLinks'
>;

// Only a test that stated flags resets them, so a test that mocks
// useFeatureFlag whole never reaches the seam.
let flagsStated = false;

afterEach(() => {
  if (!flagsStated) return;
  flagsStated = false;
  overrideBuildFlags();
});

// The app's store as the suite starts, hydrated. After a test that rendered on
// the device, the next test starts from it, selections and session included; a
// suite that never renders on the device keeps its own setup.
let startingStore: RootState | undefined;
let rendered = false;

beforeAll(async () => {
  await storeHydrated();
  startingStore = useStore.getState();
});

// As the next test starts, not as this one ends: an `afterEach` registered
// after this module's (an account seed's) would put back what it saw.
beforeEach(() => {
  if (!rendered || !startingStore) return;
  rendered = false;
  useStore.setState(startingStore, true);
});

/** Resolves once the store has read what the device persisted. */
function storeHydrated(): Promise<void> {
  return new Promise(resolve => {
    if (useStore.getState().isHydrated) {
      resolve();
      return;
    }
    const stop = useStore.subscribe(
      state => state.isHydrated,
      isHydrated => {
        if (!isHydrated) return;
        stop();
        resolve();
      },
    );
  });
}

/** A client over `link` alone, none of the app's links before it. */
function bareClient(seed: readonly Seed[], link: ApolloLink): ApolloClient {
  seedDevice(...seed);
  const cache = makeCache();
  attachReplicaForSeeds(cache);
  return new ApolloClient({
    cache,
    dataMasking: true,
    defaultOptions: APOLLO_DEFAULT_OPTIONS,
    link,
  });
}

/** The device's providers over `link`, its replica holding `seed`. */
function deviceWrapper({
  seed = [],
  link = new EdgeServer().link,
  buildFlags,
  realLinks = false,
}: DeviceSetup) {
  rendered = true;
  if (buildFlags) {
    overrideBuildFlags(buildFlags);
    flagsStated = true;
  }
  const client = realLinks
    ? deviceClient({ seed, server: { link } })
    : bareClient(seed, link);
  return ({ children }: { children: ReactNode }) => (
    <ApolloProvider client={client}>{children}</ApolloProvider>
  );
}

/**
 * `render` on a device: the in-memory replica holds the seeds, and the client
 * sends to the link given (by default, a server that answers nothing). No
 * operation is mocked; what renders reads what the device holds.
 */
export function renderOnDevice(
  ui: ReactElement,
  { seed, link, buildFlags, realLinks, ...options }: DeviceOptions = {},
) {
  return render(ui, {
    ...options,
    wrapper: deviceWrapper({ seed, link, buildFlags, realLinks }),
  });
}

/** `renderHook` on a device, as `renderOnDevice` renders a component. */
export function renderHookOnDevice<T>(hook: () => T, setup: DeviceSetup = {}) {
  return renderHook(hook, { wrapper: deviceWrapper(setup) });
}
