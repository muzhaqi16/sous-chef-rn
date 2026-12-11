import { errorService } from '#services/errorService';
import { registerSessionTeardown } from '#store/sessionTeardown';

/** What follows a password sign-in before the app opens, if anything. */
export type PostSignInGate = 'biometricSetup' | 'rememberMe' | null;

/** What became of a stored sign-in a password change revoked. */
export type StoredSignInRenewal = 'renewed' | 'dropped' | 'none';

/** The account a sign-in is for, as its post-sign-in offers read it. */
export interface SigningInAccount {
  id: string;
  email: string | null;
}

/**
 * What a host adds to a session. The core signs in and out; a host with a
 * device behind it also registers that device and guards the sign-in it
 * stores. A host with neither registers nothing.
 */
export interface SessionHost {
  /** After a sign-in commits, off its critical path. */
  afterSignIn(): void;
  /**
   * Decided before auth state changes, so the gate and the session commit
   * together; `signInToken` authorises any call it makes, the pair not yet
   * being stored.
   */
  postSignInGate(
    user: SigningInAccount,
    email: string,
    offerRememberMe: boolean,
    signInToken: string,
  ): Promise<PostSignInGate>;
  /**
   * Drops the sign-in stored for `email`. The first step of a sign-out, while
   * the session can still authorise a server-side revoke.
   */
  forgetStoredSignIn(email: string): Promise<void>;
  /**
   * After a password change this session survived. The change revoked every
   * stored sign-in, so the one held for `email` is issued again or dropped;
   * `none` when there was none.
   */
  renewStoredSignIn(email: string): Promise<StoredSignInRenewal>;
  /** As any session ends, before the transports stop: the host's own state. */
  onSessionEnd(): void;
}

/** What each step settles to when it fails: the session goes on without it. */
const NO_HOST_STEPS: SessionHost = {
  afterSignIn: () => {},
  postSignInGate: () => Promise.resolve(null),
  forgetStoredSignIn: () => Promise.resolve(),
  renewStoredSignIn: () => Promise.resolve('none'),
  onSessionEnd: () => {},
};

const reportStep = (step: keyof SessionHost, error: unknown): void => {
  errorService.reportError(error, { operation: `sessionHost.${step}` });
};

// The executor runs synchronously, so a step that throws as it is called
// rejects here too; a bare `.catch` only sees a step that rejects later.
const settleStep = <T>(
  step: keyof SessionHost,
  run: () => Promise<T>,
  fallback: () => Promise<T>,
): Promise<T> =>
  new Promise<T>(resolve => resolve(run())).catch((error: unknown) => {
    reportStep(step, error);
    return fallback();
  });

const guarded = (steps: SessionHost): SessionHost => ({
  afterSignIn: () => {
    try {
      steps.afterSignIn();
    } catch (error) {
      reportStep('afterSignIn', error);
    }
  },
  postSignInGate: (user, email, offerRememberMe, signInToken) =>
    settleStep(
      'postSignInGate',
      () => steps.postSignInGate(user, email, offerRememberMe, signInToken),
      () =>
        NO_HOST_STEPS.postSignInGate(user, email, offerRememberMe, signInToken),
    ),
  forgetStoredSignIn: email =>
    settleStep(
      'forgetStoredSignIn',
      () => steps.forgetStoredSignIn(email),
      () => NO_HOST_STEPS.forgetStoredSignIn(email),
    ),
  renewStoredSignIn: email =>
    settleStep(
      'renewStoredSignIn',
      () => steps.renewStoredSignIn(email),
      () => NO_HOST_STEPS.renewStoredSignIn(email),
    ),
  onSessionEnd: () => {
    try {
      steps.onSessionEnd();
    } catch (error) {
      reportStep('onSessionEnd', error);
    }
  },
});

let host: SessionHost = NO_HOST_STEPS;

/**
 * Called once by the host's composition root, before the first sign-in. A step
 * that fails is reported and settles as a host without it would, so no host can
 * strand a sign-in or keep a person signed in.
 */
export const registerSessionHost = (steps: SessionHost): void => {
  host = guarded(steps);
  registerSessionTeardown('session-host', () => {
    host.onSessionEnd();
  });
};

export const sessionHost = (): SessionHost => host;
