/**
 * Login/logout and auth-state helpers. Overlays are handled with `waitFor`
 * conditions rather than `device.disableSynchronization()`, and errors are
 * detected from the screen rather than from a toast.
 */

import { element, by, waitFor, system, device } from 'detox';
import {
  waitForScreen,
  waitIfPresent,
  waitForNetworkIdle,
  delay,
  TIMEOUTS,
} from './waitFor';
import { typeIntoField, tapByID } from './actions';
import { TEST_USER } from '../fixtures/testData';
import { launchAppWithFabricWorkaround } from '../init';
import { ApiUnreachableError, getAuthTokens } from './tokenProvider';
import { asTestUser, payloadOf } from './api';
import { authTestIDs } from '../../src/features/auth/testIDs';
import { pantryTestIDs } from '../../src/features/pantry/testIDs';
import { shoppingListTestIDs } from '../../src/features/shoppingList/testIDs';
import { todayTestIDs } from '../../src/features/today/testIDs';
import { kitTestIDs } from '../../src/components/testIDs';
import { replayChange } from '../../src/entities/account/domain/tutorialProgress';
import { RECEIPT_PHOTO_NOTICE_VERSION } from '../../src/features/receipts/domain/photoConsent';
import { generateEntityId } from '../../src/utils/generateEntityId';

export async function loginAsTestUser() {
  console.log(`🔐 Logging in as test user: ${TEST_USER.email}`);
  await loginWithCredentials(TEST_USER.email, TEST_USER.password);
  console.log('✅ Login successful');
}

export async function loginWithCredentials(email: string, password: string) {
  console.log(`🔐 Logging in with email: ${email}`);

  await waitForScreen(authTestIDs.loginScreen, TIMEOUTS.NETWORK);

  await typeIntoField(authTestIDs.loginEmailInput, email, true);
  await typeIntoField(authTestIDs.loginPasswordInput, password, true);
  await tapByID(authTestIDs.loginSubmitButton);

  console.log('⏳ Waiting for authentication...');

  await waitForNetworkIdle(undefined, TIMEOUTS.NETWORK);

  // Still on the login screen means the login failed.
  try {
    await waitFor(element(by.id(authTestIDs.loginScreen)))
      .toBeVisible()
      .withTimeout(2000);

    console.error('❌ Login failed - still on login screen');
    throw new Error('Login failed: Invalid credentials or network error');
  } catch (error) {
    // Off the login screen: success, so let anything else through.
    if (error instanceof Error && error.message.includes('Login failed')) {
      throw error;
    }
  }

  // A login lands on Today. Not reaching it means the login did not complete,
  // and this MUST throw rather than warn: returning successfully would let
  // every spec assert against whatever screen is up.
  try {
    await waitForScreen(todayTestIDs.screen, TIMEOUTS.NETWORK);
    console.log('✅ Reached Today');
  } catch {
    throw new Error(
      'Login did not reach Today: today-screen never became visible after ' +
        'authentication.',
    );
  }

  await dismissBiometricPromptIfPresent();
}

/**
 * How long to give iOS's "Save Password?" alert. It only appears on the first
 * UI login of a fresh install, so on most runs this is simply waited out once.
 */
const SYSTEM_ALERT_TIMEOUT_MS = 3000;

/** Latched so the once-per-install alert is not waited for in every `beforeEach`. */
let systemPasswordAlertHandled = false;

/** Clear the prompts that can follow a login or onboarding, using `waitFor` conditions. */
export async function dismissBiometricPromptIfPresent() {
  console.log('🔍 Checking for post-login prompts...');

  // The "Remember login info?" prompt is an in-app alert after a fresh UI
  // login; it blocks the tab bar until dismissed. Button 0 is "Not now".
  await waitIfPresent(
    element(by.id(kitTestIDs.alertModal)),
    async () => {
      console.log('📱 Dismissing remember-login-info prompt...');
      await tapByID(kitTestIDs.alertButton(0));
      console.log('✅ Remember-login prompt dismissed');
    },
    3000,
  );

  // iOS's "Save Password?" alert is a SYSTEM alert, outside the app's view tree,
  // so no `by.*` matcher can see it while it blocks every tap with "View is
  // not hittable at its visible point"; Detox's system matcher is the only thing
  // that reaches it. iOS-only: Android's factory THROWS on `by.system.label`
  // while BUILDING the matcher, before any promise exists, so no `.catch()` can
  // attach and the throw takes the whole suite down from `beforeEach`.
  if (!systemPasswordAlertHandled && device.getPlatform() === 'ios') {
    // Raced against a timer: `system.element(...).tap()` BLOCKS when no alert is
    // present — it does not throw, and `waitFor` is typed for a NativeElement so
    // it cannot bound this. Unbounded, it burns jest's 120s HOOK timeout and
    // every test reports "Exceeded timeout of 120000 ms for a hook".
    const dismissed = await Promise.race([
      system
        .element(by.system.label('Not Now'))
        .tap()
        .then(() => true)
        .catch(() => false),
      delay(SYSTEM_ALERT_TIMEOUT_MS).then(() => false),
    ]);
    if (dismissed) {
      console.log('✅ Dismissed the system "Save Password?" alert');
    }
    systemPasswordAlertHandled = true;
  }

  // The post-login biometric offer, shown after a password login on any device
  // with biometrics enrolled and nothing stored for the account.
  await waitIfPresent(
    element(by.id(authTestIDs.postLoginBiometricScreen)),
    async () => {
      console.log('📱 Skipping post-login biometric setup...');
      await tapByID(
        kitTestIDs.biometricSkip(authTestIDs.postLoginBiometricView),
      );
      console.log('✅ Post-login biometric setup skipped');
    },
    3000,
  );

  console.log('✅ All post-login flows handled');
}

export async function skipToLogin() {
  await waitIfPresent(
    element(by.id(authTestIDs.landingLoginButton)),
    async () => {
      console.log('Navigating to login from landing screen...');
      await tapByID(authTestIDs.landingLoginButton);
      await waitForScreen(authTestIDs.loginScreen, TIMEOUTS.DEFAULT);
    },
    5000, // Increased timeout to account for splash screen
  );
}

export async function navigateToSignup() {
  console.log('Navigating to signup...');
  await tapByID(authTestIDs.loginSignUpLink);
  await waitForScreen(authTestIDs.signUpScreen, TIMEOUTS.DEFAULT);
}

export async function navigateToForgotPassword() {
  console.log('Navigating to forgot password...');
  await tapByID(authTestIDs.loginForgotPasswordLink);
  await waitForScreen(authTestIDs.forgotPasswordScreen, TIMEOUTS.DEFAULT);
}

export async function isLoggedIn(): Promise<boolean> {
  try {
    // The tab bar is only mounted once a home screen is reachable.
    await waitFor(element(by.id(kitTestIDs.tabBar)))
      .toBeVisible()
      .withTimeout(2000);
    return true;
  } catch {
    return false;
  }
}

export async function ensureLoggedIn() {
  console.log('🔍 Checking login state...');

  const loggedIn = await isLoggedIn();

  if (!loggedIn) {
    console.log('Not logged in, logging in now...');
    await loginAsTestUser();
  } else {
    console.log('✅ Already logged in');
  }
}

/** Clean session between suites, without reinstalling the app. */
export async function resetAppState() {
  console.log('🔄 Resetting app state...');

  await device.clearKeychain();
  await device.reloadReactNative();
  await delay(2000);

  console.log('✅ App state reset');
}

export interface BootstrapOptions {
  /**
   * The account's pantry order, set through the API before launch, so the list
   * order is known on the first frame: another spec's sort pick stays on the
   * account.
   */
  pantryOrder?: {
    field: 'ADDED_AT' | 'EXPIRES_ON' | 'CURRENT_QUANTITY' | 'ITEM_NAME';
    direction: 'ASC' | 'DESC';
  };
  /** A guide to run from launch, with the account's tips fresh and on. */
  guide?: string;
  /**
   * The account's yes to the server reading receipt photos, recorded through
   * the API before launch: a scan asks nothing, and its photos are read.
   */
  receiptPhotos?: boolean;
  /**
   * Full photo access, so the photo picker opens on its grid with no
   * limited-access banner above it.
   */
  photoLibrary?: boolean;
  /** The API through a spec's proxy (`startApiProxy`); a debug build only. */
  apiUrl?: string;
}

/** Sets the account's pantry order, which every device signed in reads. */
async function setPantryOrder(
  order: NonNullable<BootstrapOptions['pantryOrder']>,
): Promise<void> {
  const { updateSettings } = await asTestUser<{
    updateSettings: { __typename: string };
  }>(
    'mutation ($input: UpdateSettingsInput!) { updateSettings(input: $input) { __typename ... on Error { code message } } }',
    { input: { pantry: { pantryItemOrder: order } } },
  );
  payloadOf(updateSettings, 'UpdateSettingsPayload');
}

/**
 * Replay tips on the account, before launch: a guide an earlier run finished
 * stays seen on the account, on every device.
 */
async function replayTipsOnAccount(): Promise<void> {
  const { me } = await asTestUser<{
    me: { settings: { tutorialProgressKeys: string[] } | null } | null;
  }>('query { me { id settings { id tutorialProgressKeys } } }');
  const { remove = [] } = replayChange(
    new Set(me?.settings?.tutorialProgressKeys),
  );
  const { updateSettings } = await asTestUser<{
    updateSettings: { __typename: string };
  }>(
    'mutation ($input: UpdateSettingsInput!) { updateSettings(input: $input) { __typename ... on Error { code message } } }',
    {
      input: {
        tutorialProgress: {
          removeTutorialProgressKeys: remove,
          lastUnpromptedTutorialAt: null,
        },
      },
    },
  );
  payloadOf(updateSettings, 'UpdateSettingsPayload');
}

/** Records the account's yes to receipt photos, unless it holds one. */
async function agreeToReceiptPhotos(): Promise<void> {
  const { me } = await asTestUser<{
    me: {
      receiptPhotoReadingConsent: { id: string; isGranted: boolean } | null;
    } | null;
  }>('query { me { id receiptPhotoReadingConsent { id isGranted } } }');
  const held = me?.receiptPhotoReadingConsent;
  if (held?.isGranted) return;
  const { recordConsent } = await asTestUser<{
    recordConsent: { __typename: string };
  }>(
    'mutation ($input: RecordConsentInput!) { recordConsent(input: $input) { __typename ... on Error { code message } } }',
    {
      input: {
        id: generateEntityId(),
        purpose: 'RECEIPT_PHOTO_READING',
        isGranted: true,
        noticeVersion: RECEIPT_PHOTO_NOTICE_VERSION,
        source: 'SETTINGS',
        answeredAt: new Date().toISOString(),
        replacesConsentId: held?.id ?? null,
      },
    },
  );
  payloadOf(recordConsent, 'RecordConsentPayload');
}

/**
 * Injects tokens via `launchArgs` (~1s, against ~5-8s for a UI login), falling
 * back to a UI login if that does not land logged in.
 */
export async function bootstrapAuthenticatedSession(
  options: BootstrapOptions = {},
) {
  console.log('🚀 Bootstrapping authenticated session...');
  if (options.pantryOrder) await setPantryOrder(options.pantryOrder);
  if (options.guide) await replayTipsOnAccount();
  if (options.receiptPhotos) await agreeToReceiptPhotos();

  // Passed on BOTH launch paths below. `reloadReactNative` keeps the original
  // launch args, so passing them once holds for the file.
  const permissions: Detox.DevicePermissions = {
    notifications: 'YES',
    camera: 'YES',
    ...(options.photoLibrary ? { photos: 'YES' } : {}),
  };
  const preferenceArgs = {
    ...(options.apiUrl ? { detoxApiUrl: options.apiUrl } : {}),
    ...(options.guide ? { detoxGuide: options.guide } : {}),
  };

  try {
    const tokens = await getAuthTokens();
    console.log('🔑 Launching app with injected auth tokens...');

    await launchAppWithFabricWorkaround({
      newInstance: true,
      permissions,
      launchArgs: {
        detoxUserToken: tokens.accessToken,
        detoxRefreshToken: tokens.refreshToken,
        detoxUser: JSON.stringify(tokens.user),
        ...preferenceArgs,
      },
    });

    const loggedIn = await isLoggedIn();
    if (loggedIn) {
      console.log('✅ Token injection successful');
      await dismissBiometricPromptIfPresent();
      return;
    }

    console.log(
      '⚠️ Token injection did not result in logged-in state, falling back to UI login...',
    );
  } catch (error) {
    // The one failure the fallback cannot rescue: UI login posts to the same
    // endpoint. Surface it as itself instead of spending ~50s to report a
    // missing login screen.
    if (error instanceof ApiUnreachableError) {
      throw error;
    }

    console.log(
      `⚠️ Token injection failed: ${error}, falling back to UI login...`,
    );

    await launchAppWithFabricWorkaround({
      newInstance: true,
      permissions,
      launchArgs: preferenceArgs,
    });
  }

  const loggedIn = await isLoggedIn();

  if (loggedIn) {
    console.log('Already logged in, keeping session...');
  } else {
    console.log('Not logged in, creating new session...');
    await skipToLogin();
    await loginAsTestUser();
    await dismissBiometricPromptIfPresent();
  }

  // Settle on a known screen before handing back: a kept session may be on
  // any tab, a new one is on Today.
  try {
    await waitForScreen(todayTestIDs.screen, 3000);
  } catch {
    try {
      await waitForScreen(shoppingListTestIDs.screen, 3000);
    } catch {
      try {
        await waitForScreen(pantryTestIDs.screen, 3000);
      } catch {
        await tapByID(kitTestIDs.tab('ShoppingList'));
        await waitForScreen(shoppingListTestIDs.screen, TIMEOUTS.DEFAULT);
      }
    }
  }

  console.log('✅ Authenticated session ready');
}
