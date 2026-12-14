import { name, displayName } from '../../app.json';
import type { FeatureFlag } from './featureFlags';

/**
 * The first file to edit when forking, with `src/assets/appAssets.ts` for the
 * images. `app.json` and the native project names still drive bundle ids and OS
 * display names.
 */
export interface AppConfig {
  identity: {
    /** `app.json` → `name`, read from it. */
    name: string;
    /** `app.json` → `displayName`, read from it. */
    displayName: string;
    webAppUrl: `https://${string}`;
    deepLink: {
      /** Custom URL scheme, without `://`. */
      scheme: string;
      /** Universal/app-link hosts, without protocol. */
      hosts: string[];
    };
    /**
     * Changing it on a shipped app signs everyone out, biometrics unenrolled:
     * the keychain is keyed by service name. A test pins the strings.
     */
    keychainNamespace: string;
    /**
     * Keychain key for the last biometric-login email. Deliberately NOT derived
     * from `keychainNamespace` — re-deriving it strands the stored value.
     */
    lastBiometricEmailKey: string;
    /** Store pages as https links: each store's app opens its own listing. */
    storeListings: {
      ios: string;
      android: string;
    };
  };
  /**
   * Which features ship; absent means shipped. The FORK-level switch, where a
   * manifest's own `enabled` is the feature-owner's. A tabbed feature also needs
   * removing from `HomeTabs`' literal — `HomeTabs.test.tsx` says so if not.
   */
  features: Partial<Record<string, boolean>>;
  /**
   * Capabilities inside a feature (`src/config/featureFlags.ts`); absent takes
   * the default there. A build's `FEATURE_FLAGS` overrides this.
   */
  featureFlags: Partial<Record<FeatureFlag, boolean>>;
  /** In menu order; must match the JSON files `src/i18n/config.ts` registers. */
  locales: string[];
  branding: {
    /**
     * Hex; `src/theme/foundations/brand.ts` derives the 11-stop palette from it,
     * using the hand-tuned `jaffa` palette verbatim for the default.
     */
    primaryColor: string;
  };
}

/** `T` when it holds none of `C`, else `never`. */
type Without<
  T extends string,
  C extends string,
> = T extends `${string}${C}${string}` ? never : T;

type HexLetter = 'a' | 'b' | 'c' | 'd' | 'e' | 'f';
type HexDigit =
  | `${0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`
  | HexLetter
  | Uppercase<HexLetter>;

/** How many hex digits `S` is; `never` once a character is not one. */
type HexLength<S extends string, N extends 0[] = []> = S extends ''
  ? N['length']
  : S extends `${HexDigit}${infer Rest}`
  ? HexLength<Rest, [...N, 0]>
  : never;

/** `C` when it is `#` and 3 to 8 hex digits, else `never`. */
type HexColor<C extends string> = C extends `#${infer Digits}`
  ? [HexLength<Digits>] extends [never]
    ? never
    : HexLength<Digits> extends 3 | 4 | 5 | 6 | 7 | 8
    ? C
    : never
  : never;

const DEEP_LINK_SCHEME = 'souschef';
const DEEP_LINK_HOST = 'app.souschef.dev';
const PRIMARY_COLOR = '#f58234';

export const appConfig: AppConfig = {
  identity: {
    name,
    displayName,
    webAppUrl: 'https://souschef.dev',
    deepLink: {
      scheme: DEEP_LINK_SCHEME satisfies Without<
        typeof DEEP_LINK_SCHEME,
        ':' | '/'
      >,
      hosts: [DEEP_LINK_HOST satisfies Without<typeof DEEP_LINK_HOST, '://'>],
    },
    keychainNamespace: 'dev.souschef.app',
    lastBiometricEmailKey: 'souschefrn-email',
    storeListings: {
      ios: 'https://apps.apple.com/app/id6758162765',
      android: 'https://play.google.com/store/apps/details?id=dev.souschef.app',
    },
  },
  features: {},
  featureFlags: {},
  locales: ['en', 'it', 'es', 'sq'],
  branding: {
    primaryColor: PRIMARY_COLOR satisfies HexColor<typeof PRIMARY_COLOR>,
  },
};
