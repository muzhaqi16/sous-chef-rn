import React from 'react';
import type { DocumentNode } from 'graphql';
import { useRoute } from '@react-navigation/native';
import { act, screen, userEvent } from '@testing-library/react-native';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { kitTestIDs } from '#components/testIDs';
import { AccountRowDocument } from '#entities/account/account.generated';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { VerifyEmailDocument } from '#operations/auth/auth.generated';
import { useStore } from '#store';
import { authTestIDs } from '#features/auth/testIDs';
import { EmailVerificationDeepLinkScreen } from '../EmailVerificationDeepLinkScreen';

jest.mock('#hooks/navigation/useAppNavigation');

const TOKEN = 'abc123def456';
const COOK = {
  id: 'user-1',
  email: 'cook@example.com',
  isEmailVerified: false,
  isOnboarded: true,
};
const REFUSED = 'Verification failed. The link may be expired or invalid.';

const navigation = jest.mocked(useAppNavigation)();

/** Verifies any link, for `userId`'s account. */
const verifying = (userId = COOK.id) =>
  new EdgeServer().answers(VerifyEmailDocument, {
    verifyEmail: {
      __typename: 'VerifyEmailPayload',
      user: { __typename: 'User', id: userId, isEmailVerified: true },
    },
  });

/**
 * Refuses the link as spent or unknown, `message` being the server's prose;
 * a re-read finds the signed-in account `verified` or not.
 */
const refusing = ({ verified = false, message = 'Code is invalid' } = {}) =>
  new EdgeServer()
    .answers(VerifyEmailDocument, {
      verifyEmail: {
        __typename: 'ValidationError',
        code: 'VALIDATION_FAILED',
        message,
        issues: [{ path: 'code' }],
      },
    })
    .answers(AccountRowDocument, {
      me: { __typename: 'User', id: COOK.id, isEmailVerified: verified },
    });

const linkWith = (token: string | undefined) =>
  jest.mocked(useRoute).mockReturnValue({
    params: token === undefined ? {} : { token },
    key: 'test-key',
    name: 'EmailVerificationDeepLink',
  });

/** Opens the link over `server`, until it has ruled on the token and on `reread`. */
async function open(server: EdgeServer, reread?: DocumentNode) {
  const view = renderOnDevice(<EmailVerificationDeepLinkScreen />, {
    link: server.link,
  });
  await server.answered(VerifyEmailDocument);
  if (reread) await server.answered(reread);
  await act(async () => undefined);
  return view;
}

const signedInVerified = () => useStore.getState().user?.isEmailVerified;

beforeEach(() => {
  jest.clearAllMocks();
  linkWith(TOKEN);
  useStore.setState({ user: COOK });
});

afterEach(() => {
  useStore.setState({ user: null });
});

describe('EmailVerificationDeepLinkScreen', () => {
  it('spends the link while it says it is verifying', async () => {
    const server = verifying().holds(VerifyEmailDocument);
    renderOnDevice(<EmailVerificationDeepLinkScreen />, { link: server.link });
    await server.receives(VerifyEmailDocument);

    expect(screen.getByLabelText('Verifying your email...')).toBeTruthy();
    expect(server.requestsFor(VerifyEmailDocument)).toEqual([
      { input: { code: TOKEN } },
    ]);
    await server.release(VerifyEmailDocument);
  });

  it('goes back when closed', async () => {
    const user = userEvent.setup();
    await open(verifying());

    await user.press(screen.getByTestId(kitTestIDs.headerCloseButton));

    expect(navigation.goBack).toHaveBeenCalledTimes(1);
  });

  it('says the address is verified and marks the signed-in account so', async () => {
    await open(verifying());

    expect(screen.getByText('Email Verified!')).toBeTruthy();
    expect(signedInVerified()).toBe(true);
  });

  it('spends the token exactly once even as the stored user changes identity', async () => {
    // Verifying writes `isEmailVerified` back to the store, which republishes
    // the user; were the effect to run again, it would spend another of the
    // 10 hourly `verifyEmail` requests until the API rate-limited it.
    const server = verifying();
    const view = await open(server);

    view.rerender(<EmailVerificationDeepLinkScreen />);
    view.rerender(<EmailVerificationDeepLinkScreen />);

    expect(server.requestsFor(VerifyEmailDocument)).toHaveLength(1);
    expect(screen.getByText('Email Verified!')).toBeTruthy();
  });

  it('does not mark the signed-in account verified for another account’s link', async () => {
    await open(verifying('account-b'));

    expect(screen.getByText('Email Verified!')).toBeTruthy();
    expect(signedInVerified()).toBe(false);
  });

  // A spent link (opened twice: mail app, then browser) is refused like a
  // wrong one; the signed-in account's own verification tells them apart.
  it('counts a spent link as verified once the signed-in account reads verified', async () => {
    await open(refusing({ verified: true }), AccountRowDocument);

    expect(screen.getByText('Email Verified!')).toBeTruthy();
    expect(signedInVerified()).toBe(true);
  });

  it('says a refused link failed while the signed-in account is unverified, never in the server’s words', async () => {
    await open(refusing({ message: 'SERVER PROSE' }), AccountRowDocument);

    expect(screen.getByText('Verification Failed')).toBeTruthy();
    expect(screen.getAllByText(REFUSED).length).toBeGreaterThan(0);
    // The refusal's `message` is English by construction.
    expect(screen.queryByText('SERVER PROSE')).toBeNull();
    expect(signedInVerified()).toBe(false);
  });

  it('keeps the failure on screen while retrying instead of blanking to the loader', async () => {
    // Progress belongs in the button alone: the full-page loader would take
    // away the failure the person is reading.
    const user = userEvent.setup();
    const server = refusing();
    await open(server, AccountRowDocument);
    server.holds(VerifyEmailDocument);

    await user.press(
      screen.getByTestId(authTestIDs.emailVerificationRetryButton),
    );
    await server.receives(VerifyEmailDocument, 2);

    expect(screen.getByText('Verification Failed')).toBeTruthy();
    expect(screen.getAllByText(REFUSED).length).toBeGreaterThan(0);
    expect(screen.queryByLabelText('Verifying your email...')).toBeNull();
    await server.release(VerifyEmailDocument);
  });

  it('fails a link that carries no token, asking nothing of the server', async () => {
    linkWith(undefined);
    const server = verifying();
    renderOnDevice(<EmailVerificationDeepLinkScreen />, { link: server.link });
    await act(async () => undefined);

    expect(screen.getByText('Verification Failed')).toBeTruthy();
    expect(screen.getByText('Try Again')).toBeTruthy();
    expect(server.received).toEqual([]);
  });
});

describe('EmailVerificationDeepLinkScreen - the hand-off', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  /** Opens the link and stops at its answer, before the hand-off. */
  async function verified() {
    const view = renderOnDevice(<EmailVerificationDeepLinkScreen />, {
      link: verifying().link,
    });
    await act(() => jest.advanceTimersByTimeAsync(0));
    expect(screen.getByText('Email Verified!')).toBeTruthy();
    return view;
  }

  it('steps aside once a signed-in user is verified', async () => {
    // The root navigator re-derives its target from `isEmailVerified`, but this
    // screen lives in the always-mounted deep-link group and would otherwise
    // stay on top of the destination it just unlocked.
    await verified();
    // Signed in, so the next step is the app, not the sign-in hand-off.
    expect(
      screen.queryByTestId(authTestIDs.emailVerifiedSignInButton),
    ).toBeNull();
    expect(navigation.goBack).not.toHaveBeenCalled();

    await act(() => jest.advanceTimersByTimeAsync(1500));

    expect(navigation.goBack).toHaveBeenCalledTimes(1);
    expect(navigation.replaceWithLogin).not.toHaveBeenCalled();
  });

  it('cancels the hand-off when the screen is closed first', async () => {
    const view = await verified();

    view.unmount();
    await act(() => jest.advanceTimersByTimeAsync(1500));

    expect(navigation.goBack).not.toHaveBeenCalled();
  });

  it('hands a reader with no session off to sign-in, since verifying opens none', async () => {
    useStore.setState({ user: null });
    await verified();

    expect(
      screen.getByTestId(authTestIDs.emailVerifiedSignInButton),
    ).toBeTruthy();
    expect(
      screen.getByText(
        /Your account is active — sign in with the password it already has\./,
      ),
    ).toBeTruthy();
    await act(() => jest.advanceTimersByTimeAsync(1500));

    // `replace`, not `navigate`: the deep-link group has no `if`, so a screen
    // merely navigated away from outlives the Auth group that signing in
    // removes and resurfaces as the top route right after login.
    expect(navigation.replaceWithLogin).toHaveBeenCalledTimes(1);
    expect(navigation.toLogin).not.toHaveBeenCalled();
  });
});
