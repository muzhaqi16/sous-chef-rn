// Whether a mail app opens is the device's to say.
let mockMailAppOpens = false;
const mockOpenMailApp = jest.fn(() => Promise.resolve(true));
jest.mock('#native/mailApp', () => ({
  canOpenMailApp: () => Promise.resolve(mockMailAppOpens),
  openMailApp: () => mockOpenMailApp(),
}));

import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { settledInAct } from '#/test-utils/settledInAct';
import { translateIn } from '#i18n';
import { useStore } from '#store';
import { alertService } from '#services/alertService';
import { authService } from '#services/authService';
import { toastService } from '#services/toastService';
import { kitTestIDs } from '#components/testIDs';
import {
  ResendVerificationEmailDocument,
  VerifyEmailDocument,
} from '#operations/auth/auth.generated';
import { AccountRowDocument } from '#entities/account/account.generated';
import {
  EdgeServer,
  renderOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { authTestIDs } from '#features/auth/testIDs';
import {
  CodeVerificationScreen,
  type VerificationContext,
} from '../CodeVerificationScreen';

const t = translateIn('auth');

const COOK = {
  id: 'u1',
  email: 'cook@example.com',
  isEmailVerified: false,
  isOnboarded: true,
};
const CODE = '123456';

/**
 * Verifies a code and resends one; a refused code's re-read of the account
 * fails, so it cannot show the account verified.
 */
const answering = () =>
  new EdgeServer()
    .answers(VerifyEmailDocument, {
      verifyEmail: {
        __typename: 'VerifyEmailPayload',
        user: { __typename: 'User', id: COOK.id, isEmailVerified: true },
      },
    })
    .answers(ResendVerificationEmailDocument, {
      resendVerificationEmail: {
        __typename: 'ResendVerificationEmailPayload',
        user: { __typename: 'User', id: COOK.id },
      },
    })
    .fails(AccountRowDocument, new Error('Network request failed'));

/** The server's ruling on a code: wrong, spent and expired read alike. */
const refusingCodes = () =>
  answering().answers(VerifyEmailDocument, {
    verifyEmail: {
      __typename: 'ValidationError',
      code: 'VALIDATION_FAILED',
      disposition: 'FAIL',
      message: 'Invalid code',
      issues: [{ path: 'code' }],
    },
  });

interface Visit {
  server?: EdgeServer;
  email?: string;
  /** Who is signed in; sign-up has no one. */
  user?: typeof COOK | null;
  /**
   * Opened from inside the app with nothing beneath it, so the screen draws
   * its own back; over Profile, the platform draws it.
   */
  alone?: boolean;
}

async function openCodeEntry(
  context: VerificationContext,
  {
    server = answering(),
    email,
    user = context === 'signup' ? null : COOK,
    alone = false,
  }: Visit = {},
) {
  useStore.setState({ user, accessToken: user ? 'at' : null });
  const view = renderOnDevice(
    <CodeVerificationScreen context={context} email={email} />,
    {
      // In the app, an in-app visit is pushed over Profile.
      ...(context === 'inApp' && !alone && { from: { name: 'Profile' } }),
      screens: { Home: standIn, Auth: standIn },
      link: server.link,
    },
  );
  // The question whether a mail app opens is answered.
  await act(async () => undefined);
  return { view, server };
}

const typeCode = (code = CODE) =>
  fireEvent.changeText(
    screen.getByLabelText(t('auth.verificationCodeInputLabel')),
    code,
  );

/** Waits for the server's answer to `document`, and what it renders. */
async function answered(
  server: EdgeServer,
  document: Parameters<EdgeServer['answered']>[0],
) {
  await server.answered(document);
  await act(async () => undefined);
}

/** Presses the alert's button as the person would. */
const answerAlert = async (label: string) => {
  const [, , buttons] = jest.mocked(alertService.alert).mock.lastCall ?? [];
  const button = buttons?.find(each => each.text === label);
  if (!button) throw new Error(`the alert offers no "${label}"`);
  await act(async () => {
    button.onPress?.();
  });
};

/** The code entry, while it shows. */
const codeEntry = () =>
  screen.queryByTestId(authTestIDs.codeVerificationScreen);

/** The auth screen it has left for, once it shows. */
const authScreen = (opened: 'Login' | 'ForgotPassword') =>
  screen.queryByText(standInText('Auth', { screen: opened }));

/** The text of the next error toast, once it shows. */
const nextErrorToast = () =>
  new Promise<string>(resolve => {
    jest.mocked(toastService.error).mockImplementationOnce(message => {
      resolve(message);
    });
  });

beforeEach(() => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
  mockMailAppOpens = false;
  useStore.getState().clearAuth();
  useStore.setState({ isOnline: true, apiReachable: true });
});

describe('the sign-in gate', () => {
  it('names the address the code went to, with a resend', async () => {
    await openCodeEntry('gate');

    expect(screen.getByText(t('auth.enterCode'))).toBeTruthy();
    expect(screen.getByText(COOK.email)).toBeTruthy();
    expect(screen.getByText(t('labels.submit'))).toBeTruthy();
    expect(
      screen.getByTestId(authTestIDs.codeVerificationResendLink),
    ).toHaveTextContent(`${t('auth.didntGetEmail')} ${t('auth.resendCode')}`);
  });

  it('offers to open Mail where a mail app opens, the code being in the email', async () => {
    mockMailAppOpens = true;
    await openCodeEntry('gate');

    fireEvent.press(screen.getByTestId(authTestIDs.codeVerificationOpenMail));

    expect(mockOpenMailApp).toHaveBeenCalledTimes(1);
  });

  it('offers no Open Mail where no mail app opens', async () => {
    await openCodeEntry('gate');

    expect(
      screen.queryByTestId(authTestIDs.codeVerificationOpenMail),
    ).not.toBeOnTheScreen();
  });

  it('verifies the code once all six digits are in, and lets the user through', async () => {
    const { server } = await openCodeEntry('gate');

    typeCode();
    await answered(server, VerifyEmailDocument);

    expect(server.requestsFor(VerifyEmailDocument)).toEqual([
      { input: { code: CODE, email: COOK.email } },
    ]);
    expect(useStore.getState().user?.isEmailVerified).toBe(true);
    // The root navigator swaps the gate away; it draws nothing meanwhile.
    expect(codeEntry()).toBeNull();
  });

  it('says a refused code under the field, and clears it for the next', async () => {
    const { server } = await openCodeEntry('gate', {
      server: refusingCodes(),
    });

    typeCode();
    await answered(server, VerifyEmailDocument);
    await answered(server, AccountRowDocument);

    expect(screen.getByText(t('auth.codeInvalidOrExpired'))).toBeTruthy();
    expect(
      screen.getByLabelText(t('auth.verificationCodeInputLabel')),
    ).toHaveDisplayValue('');
    expect(useStore.getState().user?.isEmailVerified).toBe(false);
  });

  it('says a code that never reached the server failed, instead of doing nothing', async () => {
    const { server } = await openCodeEntry('gate', {
      server: answering().fails(
        VerifyEmailDocument,
        new Error('Network request failed'),
      ),
    });

    typeCode();
    await answered(server, VerifyEmailDocument);

    expect(toastService.error).toHaveBeenCalledWith(
      t('errors.codes.genericRetry'),
    );
  });

  it('asks for six digits before sending anything', async () => {
    const { server } = await openCodeEntry('gate');

    typeCode('123');
    fireEvent.press(screen.getByText(t('labels.submit')));
    // The resolver checks the code asynchronously.
    await act(async () => undefined);

    expect(screen.getByText(t('auth.codeMustBeSixDigits'))).toBeTruthy();
    expect(server.requestsFor(VerifyEmailDocument)).toEqual([]);
  });

  it('resends to the signed-in address, then waits out a cooldown', async () => {
    const { server } = await openCodeEntry('gate');
    const link = screen.getByTestId(authTestIDs.codeVerificationResendLink);

    fireEvent.press(link);
    await answered(server, ResendVerificationEmailDocument);
    fireEvent.press(link);

    expect(server.requestsFor(ResendVerificationEmailDocument)).toEqual([
      { input: { email: COOK.email } },
    ]);
    expect(link).toBeDisabled();
    expect(link).toHaveTextContent(/\(\d+s\)/);
    expect(toastService.error).not.toHaveBeenCalled();
  });

  it('says a resend that failed, the cooldown already running', async () => {
    const { server } = await openCodeEntry('gate', {
      server: answering().fails(
        ResendVerificationEmailDocument,
        new Error('Network request failed'),
      ),
    });

    fireEvent.press(screen.getByTestId(authTestIDs.codeVerificationResendLink));
    await answered(server, ResendVerificationEmailDocument);

    expect(toastService.error).toHaveBeenCalledTimes(1);
  });

  it('asks before signing out, the only way back without a code', async () => {
    const logout = jest.spyOn(authService, 'logout').mockResolvedValue();
    await openCodeEntry('gate');

    fireEvent.press(screen.getByTestId(kitTestIDs.headerBackButton));

    expect(alertService.alert).toHaveBeenCalledWith(
      t('auth.exitVerificationTitle'),
      t('auth.exitVerificationMessage'),
      expect.anything(),
    );
    expect(logout).not.toHaveBeenCalled();
    await answerAlert(t('auth.exitVerificationConfirm'));
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('states the cost of skipping, and defers verification once confirmed', async () => {
    await openCodeEntry('gate');

    fireEvent.press(screen.getByTestId(authTestIDs.codeVerificationSkipLink));

    expect(alertService.alert).toHaveBeenCalledWith(
      t('auth.skipVerificationTitle'),
      t('auth.skipVerificationMessage'),
      expect.anything(),
    );
    expect(
      useStore.getState().getUserNavigationState(COOK.id)?.verificationSkipped,
    ).toBeFalsy();
    await answerAlert(t('auth.skipVerification'));
    expect(
      useStore.getState().getUserNavigationState(COOK.id)?.verificationSkipped,
    ).toBe(true);
  });

  it('draws nothing for a verified user or with no one signed in', async () => {
    const verified = await openCodeEntry('gate', {
      user: { ...COOK, isEmailVerified: true },
    });
    expect(codeEntry()).toBeNull();
    verified.view.unmount();

    await openCodeEntry('gate', { user: null });
    expect(codeEntry()).toBeNull();
  });
});

describe('opened from inside the app', () => {
  it('goes back instead of signing out, with no skip: backing out is the skip', async () => {
    const logout = jest.spyOn(authService, 'logout').mockResolvedValue();
    await openCodeEntry('inApp', { alone: true });

    expect(
      screen.queryByTestId(authTestIDs.codeVerificationSkipLink),
    ).not.toBeOnTheScreen();
    fireEvent.press(screen.getByTestId(kitTestIDs.headerBackButton));

    expect(alertService.alert).not.toHaveBeenCalled();
    expect(logout).not.toHaveBeenCalled();
    // Alone, back leaves for the screen the app starts on.
    expect(screen.getByText(standInText('Home'))).toBeVisible();
  });

  it('says the address is verified and returns where the user was', async () => {
    const { server } = await openCodeEntry('inApp');

    typeCode();
    await answered(server, VerifyEmailDocument);

    expect(useStore.getState().user?.isEmailVerified).toBe(true);
    expect(toastService.success).toHaveBeenCalledWith(
      t('auth.emailVerifiedToast'),
    );
    expect(screen.getByText(standInText('Profile'))).toBeVisible();
  });

  it('resends to the signed-in address, never a stale one it was handed', async () => {
    const { server } = await openCodeEntry('inApp', {
      email: 'stale@example.com',
    });

    fireEvent.press(screen.getByTestId(authTestIDs.codeVerificationResendLink));
    await answered(server, ResendVerificationEmailDocument);

    expect(server.requestsFor(ResendVerificationEmailDocument)).toEqual([
      { input: { email: COOK.email } },
    ]);
  });
});

describe('rendered from sign-up, with no session', () => {
  const NEW_ADDRESS = 'new@example.com';

  it('says it needs a connection offline, sends nothing, and keeps the code', async () => {
    const server = answering();
    renderOnDevice(
      <CodeVerificationScreen context="signup" email={NEW_ADDRESS} />,
      { link: server.link, realLinks: true },
    );
    await act(async () => undefined);
    act(() => {
      useStore.setState({ isOnline: false, apiReachable: null });
    });

    const toast = nextErrorToast();
    typeCode();

    expect(await settledInAct(() => toast)).toBe(
      t('errors.codes.needsConnection'),
    );
    expect(server.received).toEqual([]);
    expect(
      screen.getByLabelText(t('auth.verificationCodeInputLabel')),
    ).toHaveDisplayValue(CODE);
  });

  it('takes the address it was handed, with no back and no skip', async () => {
    await openCodeEntry('signup', { email: NEW_ADDRESS });

    expect(screen.getByText(NEW_ADDRESS)).toBeTruthy();
    expect(
      screen.queryByTestId(kitTestIDs.headerBackButton),
    ).not.toBeOnTheScreen();
    expect(
      screen.queryByTestId(authTestIDs.codeVerificationSkipLink),
    ).not.toBeOnTheScreen();
  });

  it('opens inside the first cooldown, so the first tap cannot resend', async () => {
    const { server } = await openCodeEntry('signup', { email: NEW_ADDRESS });
    const link = screen.getByTestId(authTestIDs.codeVerificationResendLink);

    fireEvent.press(link);

    expect(link).toBeDisabled();
    expect(link).toHaveTextContent(/\(\d+s\)/);
    expect(server.requestsFor(ResendVerificationEmailDocument)).toEqual([]);
  });

  it('leaves for sign in from the footer, its only way off', async () => {
    await openCodeEntry('signup', { email: NEW_ADDRESS });

    fireEvent.press(screen.getByTestId(authTestIDs.codeVerificationSignInLink));

    expect(authScreen('Login')).toBeVisible();
  });

  // A deleted account comes back under its ORIGINAL password, so the one
  // typed at re-registration may not be the one that signs in.
  it('names the account password on the way to sign in, with reset one tap away', async () => {
    const { server } = await openCodeEntry('signup', { email: NEW_ADDRESS });

    typeCode();
    await answered(server, VerifyEmailDocument);

    expect(server.requestsFor(VerifyEmailDocument)).toEqual([
      { input: { code: CODE, email: NEW_ADDRESS } },
    ]);
    expect(authScreen('Login')).toBeVisible();
    const [message, options] =
      jest.mocked(toastService.success).mock.lastCall ?? [];
    expect(message).toBe(t('auth.emailVerifiedToastSignIn'));
    expect(options?.action?.label).toBe(t('auth.forgotPassword'));
    act(() => {
      options?.action?.onPress();
    });
    expect(authScreen('ForgotPassword')).toBeVisible();
  });
});
