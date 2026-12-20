/**
 * The single source of truth for login/register/logout business logic, as a
 * non-React service. Every dependency is a singleton: the Apollo client,
 * toastService, errorService and the Zustand store via `getState()`. What a
 * device adds — its registration, a stored biometric sign-in — comes from the
 * steps its host registers (`sessionHost`).
 */

import { requireApolloClient } from '#apollo/clientRegistry';
import { queueManager } from '#apollo/offlineQueue/queueManager';
import { queueStore } from '#apollo/offlineQueue/queueStore';
import { reconnectWebSocket } from '#apollo/links/wsLink';
import { errorService, isTransportFailure } from '#services/errorService';
import { toastService } from '#services/toastService';
import {
  accountNavigationState,
  enterAppStage,
  holdPostSignInCredentials,
  recordAccountNavigationState,
  selectHomeAndPantry,
} from '#store/navigationAccessors';
import {
  preferredCurrency,
  setPreferredCurrency,
} from '#store/preferenceAccessors';
import {
  discardSignIn,
  endSession,
  holdsSessionTokens,
  setSigningIn,
  signedInUser,
  startSession,
  storeSessionTokens,
} from '#store/sessionAccessors';
import { logger } from '#utils/environment';
import { appliedPayload } from '#apollo/utils/mutationPayload';
import { getRateLimitDetails } from '#apollo/utils/rateLimit';
import {
  isDeadCredentialCode,
  isStaleSignInTokenCode,
} from '#apollo/utils/authErrorCodes';
import { recordSignIn } from '#store/tipAccessors';
import { trackFunnelStep } from '#services/telemetry/growthEvents';
import { registrationAcquisition } from '#services/telemetry/installReferral';
import { attributeInstallTo } from '#store/installReferralAccessors';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import {
  ExchangeDeviceCredentialDocument,
  IssueDeviceCredentialDocument,
  LoginDocument,
  RegisterDocument,
} from '#operations/auth/auth.generated';
import { ensureDeviceId } from '#services/auth/deviceId';
import { leaveDeviceProfile } from '#services/auth/deviceProfile';
import { revokeUnstartedSession } from '#services/auth/refreshTokenRevocation';
import { usesWithoutAccount } from '#store/accessors';
import {
  Account_RowFragmentDoc,
  type Account_RowFragment,
} from '#entities/account/account.generated';
import {
  landAccountAnswer,
  landRawAccountRow,
} from '#entities/account/accountRow';
import { mirroredFrom } from '#domain/serverSettings';
import { rawQuery } from '#apollo/feed/rowFeedParts';
import { isRecord } from '#utils/isRecord';
import {
  deviceRegionCurrency,
  isUnchosenCurrency,
} from '#domain/regionCurrency';
import type {
  NewAccount,
  SignInCredentials,
  SignInRefusal,
} from '#features/auth/domain/credentials';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import {
  LoginUserFragmentDoc,
  type LoginUserFragment,
} from '#operations/auth/userFragments.generated';
import { t } from '#i18n';
import { settleMutation } from '#apollo/utils/settleMutation';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { startTodayClock } from '#services/telemetry/todayReady';
import {
  type PostSignInGate,
  type StoredSignInRenewal,
  sessionHost,
} from '#services/auth/sessionHost';

// --- Store bootstrap (pre-populate Zustand from auth response) ---

// The home's default pantry is picked from its rows once the feed reads them
// in (`useDefaultHome`).
function bootstrapUserStore(user: LoginUserFragment): void {
  if (user.defaultHomeId) {
    selectHomeAndPantry(user.defaultHomeId, null);
  }
}

/**
 * Denominates a new account from the DEVICE REGION, once and silently: a cost
 * keeps the currency it was recorded in, so the answer must land before the
 * first one. A user who disagrees changes it in Profile.
 */
async function applyRegionCurrencyDefault(
  user: LoginUserFragment,
): Promise<void> {
  const navState = accountNavigationState(user.id);
  if (navState?.currencyDefaultApplied) return;

  // An account that HAS settings states a currency — its holder's, or this
  // write's from another device — so the server's own row is what stops this
  // running twice, and the flag below only stops it running twice here.
  if (!isUnchosenCurrency(user.settings?.preferredCurrency)) return;

  const inferred = deviceRegionCurrency();
  if (!inferred) return;

  const previous = preferredCurrency();
  // Ahead of the round trip so the money on screen is denominated at once;
  // reverted below if the server refuses.
  setPreferredCurrency(inferred);

  // Sent raw, never queued: a queued write would leave the money on screen in a
  // currency the account does not hold until some later replay. Its answer
  // lands on the account's row. A refusal or a failed send (offline, most
  // often) states no row, and reverts.
  const client = requireApolloClient();
  const { data, error } = await rawQuery(
    client,
    UpdateUserPreferencesDocument,
    {
      input: { regional: { preferredCurrency: inferred } },
    },
  );
  const payload = data?.updateSettings;
  const landed =
    isRecord(payload) && isRecord(payload.userSettings)
      ? landRawAccountRow(payload.userSettings.user)
      : null;
  if (landed) {
    recordAccountNavigationState(user.id, { currencyDefaultApplied: true });
    return;
  }

  setPreferredCurrency(previous);
  logger.warn('Could not apply the region currency default:', error ?? payload);
}

// The masked AuthPayload resolved into a plain LoginUser via the Apollo cache.
interface ResolvedAuthPayload {
  accessToken: string;
  refreshToken: string;
  user: LoginUserFragment;
  account: Account_RowFragment | null;
}

/**
 * The signed-in user as the store keeps it. Sign-in seeds the settings mirror
 * from it, so it states every mirrored setting: a new device paints the
 * account's values before any settings read.
 */
const authUserOf = ({ settings, ...user }: LoginUserFragment) => ({
  ...user,
  settings: settings && {
    ...mirroredFrom(settings),
    preferredCurrency: settings.preferredCurrency,
  },
});

// Resolve the masked AuthPayload.user ref into a plain LoginUser by reading
// from the Apollo cache. The mutation has already written the user entity to
// the normalized cache, so this read is synchronous.
function unmaskAuthPayload<
  T extends {
    session: { accessToken: string; refreshToken: string };
    user: { __typename: 'User'; id: string };
  },
>(payload: T): ResolvedAuthPayload | null {
  const user = requireApolloClient().cache.readFragment({
    fragment: LoginUserFragmentDoc,
    fragmentName: 'LoginUser',
    from: payload.user,
  });
  if (!user) return null;
  return {
    accessToken: payload.session.accessToken,
    refreshToken: payload.session.refreshToken,
    user,
    account: requireApolloClient().cache.readFragment({
      fragment: Account_RowFragmentDoc,
      fragmentName: 'account_row',
      from: payload.user,
    }),
  };
}

// --- Core auth operations ---

function handleAuthError(error: unknown, operation = 'Authentication'): void {
  try {
    const { message, code, isAuthError } =
      errorService.handleApolloError(error);
    errorService.reportError(error, { operation });

    toastService.error(message);

    // `clearAuth`, deliberately NOT `endSession` as the link layer does for the
    // same codes: this is a refused attempt to START a session, so a full reset
    // would drop selected-entity ids (breaking verification resume) for nothing.
    if (isAuthError && isStaleSignInTokenCode(code)) {
      discardSignIn();
    }
  } catch {
    toastService.error(t('errors.codes.genericRetry'));
  }
  setSigningIn(false);
}

// A refusal member of LoginResult resolves 200 with no transport error, so it
// toasts like handleAuthError and stays on sign-in, through the shared
// friendly-message table so it reads as the same top-level error does.
// The FALLBACK is the app's own copy: the payload's `message` is the server's
// English, which a code missing from the table would display.
const refusalCopy = (code: string) =>
  errorService.getUserFriendlyMessage(code, t('errors.codes.genericRetry'));

function handleRejectedAuthPayload(
  payload: { code: string; message: string },
  operation: string,
): void {
  logger.warn(`${operation} rejected by the server: ${payload.code}`);
  toastService.error(refusalCopy(payload.code));
  setSigningIn(false);
}

/** The sign-in refusals a screen acts on; any other stays a toast. */
function signInRefusalOf(code: ErrorCode): SignInRefusal | null {
  if (code === ErrorCode.AuthCredentialsInvalid) {
    return { reason: 'credentialsInvalid', message: refusalCopy(code) };
  }
  if (code === ErrorCode.AuthEmailNotVerified) {
    return { reason: 'emailNotVerified' };
  }
  return null;
}

/**
 * An account with no verified email does not take the place of data that is
 * only on this phone: signing in deletes it, and the person may yet give up.
 */
const waitsForItsEmail = (user: LoginUserFragment): boolean =>
  usesWithoutAccount() && !user.isEmailVerified;

/** False when the sign-in was discarded: a session end was still running. */
async function handleLogin(
  loginResponse: ResolvedAuthPayload,
  loginCredentials?: { email: string },
  showRememberPrompt = false,
): Promise<boolean> {
  const { user, account, accessToken, refreshToken } = loginResponse;
  // First, as the steps below ask the server, which a person with no account
  // never does. They were told that this phone's data goes once signed in.
  await leaveDeviceProfile('account');
  const previousUserId = queueStore.getCurrentUserId();

  // The gate resolves BEFORE auth state changes: RootNavigator routes from
  // `user`, so setting it first flashes main_app behind the gate. Deciding
  // first commits auth and the final navigation state together.
  let gate: PostSignInGate = null;
  if (loginCredentials && user.isEmailVerified && user.isOnboarded) {
    gate = await sessionHost().postSignInGate(
      user,
      loginCredentials.email,
      showRememberPrompt,
      accessToken,
    );
  }

  if (!startSession(authUserOf(user), accessToken, refreshToken)) return false;
  if (account) landAccountAnswer(account);
  queueManager.onUserChange(user.id, previousUserId);
  bootstrapUserStore(user);
  void applyRegionCurrencyDefault(user);

  logger.info('Auth success: Login successful');
  sessionHost().afterSignIn();
  recordSignIn(user.id);

  // Navigation flow control
  if (!user.isEmailVerified) {
    // A previous session's "skip for now" doesn't carry into a fresh login;
    // clearing it also keeps resolveNavTarget from routing past this screen.
    recordAccountNavigationState(user.id, { verificationSkipped: false });
    enterAppStage('verification');
    return true;
  }
  if (!user.isOnboarded) {
    enterAppStage('onboarding');
    return true;
  }

  // An eligible returning user gets one set-up step of its own (the
  // `biometric_setup` nav state), not a modal over PantryMain: biometrics, or
  // on a device without them, remembering the sign-in. The step enters
  // main_app on an answer.
  if (
    (gate === 'biometricSetup' || gate === 'rememberMe') &&
    loginCredentials
  ) {
    holdPostSignInCredentials({
      email: loginCredentials.email,
      offer: gate === 'biometricSetup' ? 'biometrics' : 'rememberSignIn',
    });
    enterAppStage('biometric_setup');
    return true;
  }

  startTodayClock('sign_in');
  enterAppStage('main_app');
  return true;
}

// --- Public API ---

async function login(
  input: SignInCredentials,
  options?: {
    showRememberPrompt?: boolean;
    /**
     * A refusal the CALLER can act on, such as an unproven mailbox, which the
     * emailed code clears. `true` means the caller shows it, so no toast fires.
     */
    onRefusal?: (refusal: SignInRefusal) => boolean;
    /** Logs a failure without telling the user, for a caller whose fallback does. */
    quiet?: boolean;
    /** The account is right but `waitsForItsEmail`, so no session started. */
    onWaitsForEmail?: (userId: string) => void;
  },
): Promise<boolean> {
  const showRememberPrompt = options?.showRememberPrompt ?? true;
  const quiet = options?.quiet ?? false;
  setSigningIn(true);

  const reportError = (error: unknown) => {
    if (quiet) logger.warn('Login failed', error);
    else handleAuthError(error);
  };
  const reportRefusal = (refusal: { code: ErrorCode; message: string }) => {
    const actionable = signInRefusalOf(refusal.code);
    const shownByCaller =
      actionable !== null && (options?.onRefusal?.(actionable) ?? false);
    if (quiet || shownByCaller) {
      logger.warn(`Login rejected by the server: ${refusal.code}`);
      setSigningIn(false);
    } else {
      handleRejectedAuthPayload(refusal, operationNameOf(LoginDocument));
    }
  };

  try {
    // `authLink` sends the id it already holds. A session minted without it is
    // bound to no device, and the server pushes only to a bound session.
    await ensureDeviceId();
    const result = await requireApolloClient().mutate({
      mutation: LoginDocument,
      variables: { input },
    });

    const payload = appliedPayload(result.data);

    if (payload) {
      // Only the email travels past the mutation: every downstream gate
      // identifies the account, and enrolment authorises off the session.
      const loginCredentials = { email: input.email };

      const unmaskedLogin = unmaskAuthPayload(payload);
      if (!unmaskedLogin) {
        // No session was opened: the 12-field LoginUser read came back
        // incomplete, so reporting success leaves the user on the form with
        // nothing said.
        logger.error('Login succeeded but the LoginUser read was incomplete');
        if (!quiet) toastService.error(t('errors.codes.genericRetry'));
        setSigningIn(false);
        return false;
      }

      if (waitsForItsEmail(unmaskedLogin.user)) {
        const { user, accessToken, refreshToken } = unmaskedLogin;
        revokeUnstartedSession({ accessToken, refreshToken });
        options?.onWaitsForEmail?.(user.id);
        reportRefusal({ code: ErrorCode.AuthEmailNotVerified, message: '' });
        return false;
      }

      // handleLogin owns all post-login routing — verification, onboarding,
      // the biometric gate, and the RememberMe gate (driven by
      // showRememberPrompt) — so navigation is decided in one place.
      const signedIn = await handleLogin(
        unmaskedLogin,
        loginCredentials,
        showRememberPrompt,
      );
      if (!signedIn && !quiet)
        toastService.error(t('errors.codes.genericRetry'));
      setSigningIn(false);
      return signedIn;
    }

    const refusal = result.data?.login;
    if (refusal && 'code' in refusal) {
      reportRefusal(refusal);
      return false;
    }

    if (result.error) {
      reportError(result.error);
      setSigningIn(false);
      return false;
    }

    setSigningIn(false);
    return false;
  } catch (error) {
    reportError(error);
    setSigningIn(false);
    return false;
  }
}

/**
 * `signedIn`: `login` admitted the new, unverified account, so the verification
 * gate and its skip take over. `verificationSent`: the address refused the
 * password just typed, as one held by another account or a deleted one does.
 */
type RegisterOutcome = 'signedIn' | 'verificationSent' | 'failed';

const recordSignUp = (userId: string): void => {
  attributeInstallTo(userId);
  trackFunnelStep('signup_completed', 'email_password');
};

/** The install's source is added to what the person signed up with. */
async function register(input: NewAccount): Promise<RegisterOutcome> {
  setSigningIn(true);

  // A refusal, a resolved error and a throw all toast the app's own copy and
  // keep the user on the sign-up screen. A refused attempt to START a session
  // clears a dead token rather than ending a session, as `handleAuthError` does.
  const settled = await settleMutation(
    async () => {
      // Bound to the device, as `login` explains.
      await ensureDeviceId();
      const tags = registrationAcquisition();
      return requireApolloClient().mutate({
        mutation: RegisterDocument,
        variables: {
          input: tags
            ? {
                ...input,
                acquisition: {
                  utmSource: tags.source,
                  utmMedium: tags.medium,
                  utmCampaign: tags.campaign,
                },
              }
            : input,
        },
      });
    },
    {
      document: RegisterDocument,
      fallback: t('errors.codes.genericRetry'),
      present: 'toast',
    },
  );

  if (settled.failure) {
    const { code } = settled.failure;
    if (code && isStaleSignInTokenCode(code)) discardSignIn();
    setSigningIn(false);
    return 'failed';
  }
  if (settled.status !== 'applied') {
    setSigningIn(false);
    return 'failed';
  }

  logger.info('Registration successful: verification email sent');

  // `register` issues no tokens, but `login` admits an unverified account.
  // Never after verifying instead: a deleted account is restored under its
  // ORIGINAL password, which this one need not be.
  const signedIn = await login(
    { email: input.email, password: input.password },
    { showRememberPrompt: false, quiet: true, onWaitsForEmail: recordSignUp },
  );
  if (!signedIn) return 'verificationSent';
  // `register` answers alike for an address that already has an account, so
  // only an unverified account admitted here is a sign-up.
  const user = signedInUser();
  if (user && !user.isEmailVerified) recordSignUp(user.id);
  return 'signedIn';
}

/**
 * What exchanging a device credential did; every failure is already reported.
 * `dead`: the credential will never authenticate again. `unreachable`: the
 * request never arrived, so the server refused nothing. `retryAfterMs` is the
 * server's own deadline.
 */
export type DeviceCredentialExchange =
  | { status: 'signedIn' }
  | { status: 'incomplete' }
  | { status: 'discarded' }
  | { status: 'dead' }
  | { status: 'refused' }
  | { status: 'unreachable' }
  | { status: 'failed'; retryAfterMs?: number };

/** Sign in with a device credential, bound to `deviceId`. */
async function exchangeDeviceCredential(
  credential: string,
  deviceId: string,
): Promise<DeviceCredentialExchange> {
  const operation = 'Auto-login';
  const result = await requireApolloClient().mutate({
    mutation: ExchangeDeviceCredentialDocument,
    variables: { input: { credential, deviceId } },
  });

  const payload = appliedPayload(result.data);
  if (payload) {
    const signIn = unmaskAuthPayload(payload);
    if (!signIn) {
      // The exchange spent one of the server's attempts and opened no session.
      logger.error(
        'Auto-login succeeded but the LoginUser read was incomplete',
      );
      toastService.error(t('errors.codes.genericRetry'));
      return { status: 'incomplete' };
    }
    if (!(await handleLogin(signIn))) {
      toastService.error(t('errors.codes.genericRetry'));
      return { status: 'discarded' };
    }
    return { status: 'signedIn' };
  }

  const refusal = result.data?.exchangeDeviceCredential;
  if (refusal && 'code' in refusal) {
    handleRejectedAuthPayload(refusal, operation);
    // A token-side refusal leaves THESE credentials good (isDeadCredentialCode).
    return isDeadCredentialCode(refusal.code)
      ? { status: 'dead' }
      : { status: 'refused' };
  }

  if (result.error) {
    handleAuthError(result.error, operation);
    const code = errorService.codeOf(result.error);
    if (isDeadCredentialCode(code)) return { status: 'dead' };
    if (isTransportFailure(result.error)) return { status: 'unreachable' };
    const rateLimit = getRateLimitDetails(result.error);
    return {
      status: 'failed',
      retryAfterMs: rateLimit?.retryAfter
        ? rateLimit.retryAfter * 1000
        : undefined,
    };
  }

  // An answer this client cannot read still spent one of the server's attempts.
  toastService.error(t('errors.codes.genericRetry'));
  return { status: 'failed' };
}

/**
 * A device credential for `deviceId`, issued from the live session alone.
 * `refused` is already reported.
 */
async function issueDeviceCredential(
  deviceId: string,
  { quiet = false }: { quiet?: boolean } = {},
): Promise<{ status: 'issued'; credential: string } | { status: 'refused' }> {
  const operation = 'Enrol device credential';
  const result = await requireApolloClient().mutate({
    mutation: IssueDeviceCredentialDocument,
    variables: { input: { deviceId } },
  });

  const payload = appliedPayload(result.data);
  if (payload) return { status: 'issued', credential: payload.credential };

  const refusal = result.data?.issueDeviceCredential;
  // `quiet`: the caller's own message says what the refusal costs.
  if (quiet) {
    logger.warn(`${operation} refused`, refusal ?? result.error);
  } else if (refusal && 'code' in refusal) {
    handleRejectedAuthPayload(refusal, operation);
  } else if (result.error) {
    handleAuthError(result.error, operation);
  }
  return { status: 'refused' };
}

/**
 * A password change this session survived. The server refused every earlier
 * token, this device's included, so the new pair is stored before anything
 * else sends on the old one; the host then renews the sign-in it stores.
 * `sentBy` is who sent the change: the pair is adopted only while that user is
 * still signed in. Not by refresh token, which a rotation during the change
 * replaces with one the change already revoked.
 */
async function adoptPasswordChangeSession(
  session: { accessToken: string; refreshToken: string },
  sentBy: string,
): Promise<StoredSignInRenewal | 'discarded'> {
  const user = signedInUser();
  if (user?.id !== sentBy || !holdsSessionTokens()) {
    logger.info(
      'Discarded a password-change session its sender no longer holds',
    );
    return 'discarded';
  }
  const write = storeSessionTokens({
    accessToken: session.accessToken,
    refreshToken: session.refreshToken,
  });
  if (write !== 'stored') return 'discarded';
  // As a refresh does: the socket was opened on a token the change revoked.
  reconnectWebSocket();
  const { email } = user;
  if (!email) return 'none';
  return sessionHost().renewStoredSignIn(email);
}

interface LogoutOptions {
  /**
   * KEEP the sign-in the host stores across the sign-out — on mobile a
   * biometric slot holding a revocable device credential, not the password.
   * FALSE has the host drop it and revoke it server-side.
   */
  keepBiometricCredentials?: boolean;
  /**
   * KEEP the account's queued offline writes for its next sign-in: the session
   * ends, but the account did not choose to sign out (a password-reset link).
   */
  keepQueuedWrites?: boolean;
}

async function logout(options?: LogoutOptions): Promise<void> {
  const user = signedInUser();

  try {
    const currentUserEmail = user?.email;
    const currentUserId = user?.id;

    // Done FIRST: everything below can throw into a catch that only logs, so a
    // security-relevant deletion parked at the end may silently not happen.
    if (!options?.keepBiometricCredentials && currentUserEmail) {
      // A host step settles even when it fails (`registerSessionHost`), so it
      // cannot fall into the catch below and skip the sign-out.
      await sessionHost().forgetStoredSignIn(currentUserEmail);
    }

    // The one session-end body every end runs. Deliberate: only a sign-out
    // the person chose may discard the offline queue's unsynced work.
    const discardsQueue = !!currentUserId && !options?.keepQueuedWrites;
    await endSession('signed_out', {
      deliberate: {
        handOffQueue: discardsQueue
          ? () => queueManager.onLogout(currentUserId)
          : undefined,
      },
    });
  } catch (error) {
    logger.error('Logout error:', error);
  }
}

export const authService = {
  login,
  register,
  logout,
  adoptPasswordChangeSession,
  exchangeDeviceCredential,
  issueDeviceCredential,
};
