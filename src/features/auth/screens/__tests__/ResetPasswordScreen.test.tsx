import React from 'react';
import { act, screen, userEvent } from '@testing-library/react-native';
import {
  EdgeServer,
  renderOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { kitTestIDs } from '#components/testIDs';
import { translateIn } from '#i18n';
import {
  ResetPasswordDocument,
  ValidatePasswordResetTokenDocument,
} from '#operations/auth/auth.generated';
import { authService } from '#services/authService';
import { navigationRef } from '#services/NavigationService';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { authTestIDs } from '#features/auth/testIDs';
import { ResetPasswordScreen } from '../ResetPasswordScreen';

const t = translateIn('auth');

const TOKEN = 'valid-token-0123456789';

type Status = 'SENT' | 'INVALID_OR_EXPIRED' | 'COMPLETED';

/** The server's verdict on the link's token, and on the reset if one is sent. */
const ruling = (token: Status | Error = 'SENT') => {
  const server = new EdgeServer();
  return token instanceof Error
    ? server.fails(ValidatePasswordResetTokenDocument, token)
    : server.answers(ValidatePasswordResetTokenDocument, {
        validatePasswordResetToken: {
          __typename: 'ValidatePasswordResetTokenPayload',
          status: token,
        },
      });
};

const resetAnswers = (status: Status) =>
  ruling().answers(ResetPasswordDocument, {
    resetPassword: { __typename: 'ResetPasswordPayload', status },
  });

/** The token the link carries; none with `undefined`. */
let linked: string | undefined;
const linkTo = (token: string | undefined) => {
  linked = token;
};

/** The link's screen, opened over the app's start screen; sign-in a stand-in. */
const showLink = (
  options: NonNullable<Parameters<typeof renderOnDevice>[1]> = {},
) =>
  renderOnDevice(<ResetPasswordScreen />, {
    route: {
      name: 'ResetPassword',
      params: linked === undefined ? {} : { token: linked },
    },
    from: { name: 'Home' },
    screens: { Auth: standIn },
    ...options,
  });

/** Sign-in, once the screen has left for it. */
const signIn = () =>
  screen.queryByText(standInText('Auth', { screen: 'Login' }));

/** The screen the link was opened over, once the screen has gone back to it. */
const opener = () => screen.queryByText(standInText('Home'));

/** The screen over `server`, once it has ruled on the token. */
async function open(server = ruling()) {
  showLink({ link: server.link });
  await server.answered(ValidatePasswordResetTokenDocument);
  await act(async () => undefined);
  return server;
}

const newPassword = () => screen.getByTestId(authTestIDs.resetPasswordNewInput);
const confirmation = () =>
  screen.getByTestId(authTestIDs.resetPasswordConfirmInput);

async function submit(
  user: ReturnType<typeof userEvent.setup>,
  password = 'Test123!',
  confirmed = password,
) {
  await user.type(newPassword(), password);
  if (confirmed) await user.type(confirmation(), confirmed);
  await user.press(screen.getByTestId(authTestIDs.resetPasswordSubmitButton));
  await act(async () => undefined);
}

const signedIn = (yes: boolean) =>
  useStore.setState(
    yes
      ? { accessToken: 'live-access', refreshToken: 'live' }
      : { accessToken: null, refreshToken: null },
  );

let logout: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  logout = jest.spyOn(authService, 'logout').mockResolvedValue(undefined);
  // Signed in: the case the session rules below are about.
  signedIn(true);
  linkTo(TOKEN);
});

afterEach(() => {
  logout.mockRestore();
  signedIn(false);
  useStore.setState({ isOnline: true, apiReachable: null });
});

describe('ResetPasswordScreen', () => {
  // Any web page can present a link, and it may be another account's: opening
  // one, genuine or not, leaves the session alone. Only a completed reset ends it.
  it('keeps the session while the token is checked, and once it is accepted', async () => {
    const server = ruling().holds(ValidatePasswordResetTokenDocument);
    showLink({ link: server.link });
    await server.receives(ValidatePasswordResetTokenDocument);

    expect(
      screen.getByTestId(authTestIDs.resetPasswordCheckingView),
    ).toBeTruthy();
    await server.release(ValidatePasswordResetTokenDocument);
    await act(async () => undefined);

    expect(server.requestsFor(ValidatePasswordResetTokenDocument)).toEqual([
      { input: { token: TOKEN } },
    ]);
    expect(screen.getByText('Reset your password')).toBeTruthy();
    expect(screen.getByText(/Enter your new password below/)).toBeTruthy();
    expect(screen.getByText('New password')).toBeTruthy();
    expect(screen.getByText('Confirm password')).toBeTruthy();
    expect(logout).not.toHaveBeenCalled();
  });

  it('tells a signed-in reader that finishing signs them out here', async () => {
    await open();

    expect(
      screen.getByTestId(authTestIDs.resetPasswordSignsOutNote),
    ).toBeTruthy();
  });

  it('has nothing to warn about when nobody is signed in', async () => {
    signedIn(false);
    await open();

    expect(
      screen.queryByTestId(authTestIDs.resetPasswordSignsOutNote),
    ).toBeNull();
  });

  it('keeps the session and shows the invalid-link view for a spent token', async () => {
    await open(ruling('INVALID_OR_EXPIRED'));

    expect(screen.getByText('Invalid reset link')).toBeTruthy();
    expect(logout).not.toHaveBeenCalled();
  });

  // No ruling is proof of neither: no form to fill in, and no verdict on the link.
  it('says a link it could not check needs a connection, and checks it again on a retry', async () => {
    useStore.setState({ isOnline: false, apiReachable: null });
    const server = ruling();
    showLink({ link: server.link, realLinks: true });

    expect(
      await screen.findByText(t('errors.codes.needsConnection')),
    ).toBeTruthy();
    expect(server.received).toEqual([]);
    expect(screen.queryByText('Invalid reset link')).toBeNull();
    expect(screen.queryByText('Reset your password')).toBeNull();
    expect(logout).not.toHaveBeenCalled();

    act(() => {
      useStore.setState({ isOnline: true, apiReachable: true });
    });
    await userEvent.setup().press(screen.getByText(t('labels.tryAgain')));

    expect(await screen.findByText('Reset your password')).toBeTruthy();
  });

  it('gives no verdict on a link whose check the network lost', async () => {
    await open(ruling(new Error('network down')));

    expect(screen.getByText(t('errors.networkError'))).toBeTruthy();
    expect(screen.queryByText('Invalid reset link')).toBeNull();
    expect(logout).not.toHaveBeenCalled();
  });

  it('keeps the session and asks nothing of the server when the link carries no token', () => {
    linkTo(undefined);
    const server = ruling();
    showLink({ link: server.link });

    expect(screen.getByText('Invalid reset link')).toBeTruthy();
    expect(server.received).toEqual([]);
    expect(logout).not.toHaveBeenCalled();
  });

  it('checks a link opened over another, and asks for its password afresh', async () => {
    const SPENT = 'spent-token-0123456789';
    const server = new EdgeServer().answersFrom(
      ValidatePasswordResetTokenDocument,
      ({ input }) => ({
        validatePasswordResetToken: {
          __typename: 'ValidatePasswordResetTokenPayload',
          status: Object(input).token === SPENT ? 'INVALID_OR_EXPIRED' : 'SENT',
        },
      }),
    );
    linkTo(SPENT);
    await open(server);
    expect(screen.getByText('Invalid reset link')).toBeTruthy();

    act(() => navigationRef.navigate('ResetPassword', { token: TOKEN }));
    await server.answered(ValidatePasswordResetTokenDocument, 2);
    await userEvent.setup().type(newPassword(), 'Test123!');

    act(() =>
      navigationRef.navigate('ResetPassword', { token: `${TOKEN}-other` }),
    );
    await server.answered(ValidatePasswordResetTokenDocument, 3);
    expect(newPassword()).toHaveDisplayValue('');
  });

  it('goes back to where the link was opened from when closed', async () => {
    const user = userEvent.setup();
    await open();

    await user.press(screen.getByTestId(kitTestIDs.headerCloseButton));

    expect(opener()).toBeVisible();
  });

  describe('the form', () => {
    it('shows no mismatch under a confirmation the user has not reached', async () => {
      const user = userEvent.setup();
      await open();

      await user.type(newPassword(), 'N');

      expect(screen.queryByText(t('auth.passwordsMustMatch'))).toBeNull();
    });

    it('reports the mismatch under the confirmation once it has been reached', async () => {
      const user = userEvent.setup();
      await open();

      await user.type(newPassword(), 'NewPass123');
      await user.type(confirmation(), 'NewPass123');
      expect(screen.queryByText(t('auth.passwordsMustMatch'))).toBeNull();

      // The fix belongs to the OTHER field: the rule reports on the
      // confirmation while reading the new password.
      await user.type(newPassword(), '4');

      expect(screen.getByText(t('auth.passwordsMustMatch'))).toBeTruthy();
    });

    it('says on the confirmation that it is needed, its submit never greyed out', async () => {
      const user = userEvent.setup();
      const server = await open();
      expect(
        screen.getByTestId(authTestIDs.resetPasswordSubmitButton),
      ).toBeEnabled();

      await submit(user, 'Test123!', '');

      expect(
        screen.getByText(t('auth.newPasswordConfirmRequired')),
      ).toBeTruthy();
      expect(server.requestsFor(ResetPasswordDocument)).toEqual([]);
    });

    it('says on the password what a password failing complexity lacks, and sends nothing', async () => {
      const user = userEvent.setup();
      const server = await open();

      await submit(user, 'alllowercase');

      expect(
        screen.getByText(t('commonValidation.passwordUppercase')),
      ).toBeTruthy();
      expect(server.requestsFor(ResetPasswordDocument)).toEqual([]);
    });
  });

  describe('a sent reset', () => {
    it('shows the invalid-link view when the server reports the token spent', async () => {
      const user = userEvent.setup();
      const server = await open(resetAnswers('INVALID_OR_EXPIRED'));

      await submit(user);
      await server.answered(ResetPasswordDocument);
      await act(async () => undefined);

      // A spent link must take the user off the form: it can never succeed.
      expect(screen.getByText('Invalid reset link')).toBeTruthy();
    });

    // The server ended every session of the link's account, perhaps this one,
    // so the session here ends through the one sign-out, without its discards.
    it('signs the session out once the reset completes, keeping its work, and offers sign-in', async () => {
      const user = userEvent.setup();
      const server = await open(resetAnswers('COMPLETED'));

      await submit(user);
      await server.answered(ResetPasswordDocument);
      await act(async () => undefined);

      expect(server.requestsFor(ResetPasswordDocument)).toEqual([
        { input: { token: TOKEN, newPassword: 'Test123!' } },
      ]);
      expect(screen.getByText('Password reset')).toBeTruthy();
      expect(logout).toHaveBeenCalledTimes(1);
      expect(logout).toHaveBeenCalledWith({
        keepBiometricCredentials: true,
        keepQueuedWrites: true,
      });

      await user.press(
        screen.getByTestId(authTestIDs.resetPasswordSignInButton),
      );
      expect(signIn()).toBeVisible();
    });

    it('signs nobody out after a reset when no session is held', async () => {
      signedIn(false);
      const user = userEvent.setup();
      const server = await open(resetAnswers('COMPLETED'));

      await submit(user);
      await server.answered(ResetPasswordDocument);
      await act(async () => undefined);

      expect(screen.getByText('Password reset')).toBeTruthy();
      expect(logout).not.toHaveBeenCalled();
    });

    it('reports a refused password on the field, in the reader’s language', async () => {
      const SERVER_PROSE = 'Password must contain an uppercase letter';
      const user = userEvent.setup();
      const server = await open(
        ruling().answers(ResetPasswordDocument, {
          resetPassword: {
            __typename: 'ValidationError',
            code: 'VALIDATION_FAILED',
            message: SERVER_PROSE,
            issues: [{ path: 'newPassword' }],
          },
        }),
      );

      await submit(user);
      await server.answered(ResetPasswordDocument);
      await act(async () => undefined);

      expect(
        screen.getByText(
          'That password doesn’t meet the rules: 8–72 characters, with an uppercase letter, a lowercase letter and a number.',
        ),
      ).toBeTruthy();
      // The server's own prose is English by construction and must never render.
      expect(screen.queryByText(SERVER_PROSE)).toBeNull();
      expect(toastService.error).not.toHaveBeenCalledWith(SERVER_PROSE);
    });
  });
});

describe('ResetPasswordScreen - a token too short to be one', () => {
  beforeEach(() => {
    linkTo('short');
  });

  it('takes a signed-out reader to sign-in', async () => {
    signedIn(false);
    const user = userEvent.setup();
    showLink();

    expect(screen.getByText('Invalid reset link')).toBeTruthy();
    await user.press(screen.getByText('Back to sign in'));

    expect(signIn()).toBeVisible();
  });

  // Signed in, there is no sign-in screen to return to.
  it('takes a signed-in reader back to where the link was opened', async () => {
    const user = userEvent.setup();
    showLink();

    await user.press(screen.getByText('Go back'));

    expect(opener()).toBeVisible();
    expect(signIn()).toBeNull();
  });
});
