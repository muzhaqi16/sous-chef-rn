import type { RootParamList } from '@react-navigation/native';
import { appConfig } from '#config/appConfig';

// A route name, so the root navigator checks it against its own routes.
const initialRouteName: keyof RootParamList = 'Home';

/**
 * The root navigator's deep-link options. `initialRouteName` puts `Home` beneath
 * a root-level screen a cold-start link opens, or its back control has nothing
 * to pop; signed out, the router drops `Home` because its group is inactive.
 * `enabled: true`, not the default `'auto'`: a screen answers a URL only when its
 * registration names a path (`linking: '…'`), never one derived from its name.
 */
export const rootLinking = {
  enabled: true,
  prefixes: [
    `${appConfig.identity.deepLink.scheme}://`,
    ...appConfig.identity.deepLink.hosts.map(h => `https://${h}`),
  ],
  config: { initialRouteName },
};
