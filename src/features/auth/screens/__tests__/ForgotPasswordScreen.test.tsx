import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { RequestPasswordResetDocument } from '#operations/auth/auth.generated';
import { toastService } from '#services/toastService';
import { authTestIDs } from '#features/auth/testIDs';
import { ForgotPasswordScreen } from '../ForgotPasswordScreen';

jest.mock('#hooks/navigation/useAppNavigation');
jest.mock('#services/errorService');

const TEST_EMAIL = 'ada@example.com';

/** The API answers SENT whether or not the address has an account. */
const sending = () =>
  new EdgeServer().answers(RequestPasswordResetDocument, {
    requestPasswordReset: {
      __typename: 'RequestPasswordResetPayload',
      status: 'SENT',
    },
  });

function open(server = sending()) {
  renderOnDevice(<ForgotPasswordScreen />, { link: server.link });
  return server;
}

/** Types the address and sends the form. */
function send() {
  fireEvent.changeText(
    screen.getByTestId(authTestIDs.forgotPasswordEmailInput),
    TEST_EMAIL,
  );
  fireEvent.press(screen.getByTestId(authTestIDs.forgotPasswordSubmitButton));
}

const resendLink = () =>
  screen.getByTestId(authTestIDs.forgotPasswordResendLink);

beforeEach(() => {
  jest.clearAllMocks();
});

describe('ForgotPasswordScreen', () => {
  it('asks for the address, with a way back to sign in', async () => {
    const user = userEvent.setup();
    open();

    expect(screen.getByText('Forgot password')).toBeTruthy();
    expect(screen.getByText('Enter your email to reset')).toBeTruthy();
    expect(screen.getByText('Send Reset Link')).toBeTruthy();
    expect(
      screen.getByTestId(authTestIDs.forgotPasswordLoginLink),
    ).toHaveTextContent(/^Remembered it\? /);
    await user.press(screen.getByTestId(authTestIDs.forgotPasswordLoginLink));

    expect(useAppNavigation().toLogin).toHaveBeenCalledTimes(1);
  });

  it('confirms the send and stays, with a way back to sign in', async () => {
    const user = userEvent.setup();
    const server = open();

    send();
    await server.answered(RequestPasswordResetDocument);
    await act(async () => undefined);

    // The user gets confirmation and stays put, rather than being bounced to
    // sign-in with no feedback either way.
    expect(server.requestsFor(RequestPasswordResetDocument)).toEqual([
      { input: { email: TEST_EMAIL } },
    ]);
    expect(screen.getByText('Check your email')).toBeTruthy();
    expect(screen.getByText(TEST_EMAIL)).toBeTruthy();
    expect(useAppNavigation().toLogin).not.toHaveBeenCalled();

    await user.press(
      screen.getByTestId(authTestIDs.forgotPasswordBackToLoginButton),
    );
    expect(useAppNavigation().toLogin).toHaveBeenCalledTimes(1);
  });

  it('stays on the form and toasts when the server refuses', async () => {
    const server = open(
      new EdgeServer().answers(RequestPasswordResetDocument, {
        requestPasswordReset: {
          __typename: 'ValidationError',
          code: 'VALIDATION_FAILED',
          message: 'Email is invalid.',
        },
      }),
    );

    send();
    await server.answered(RequestPasswordResetDocument);
    await act(async () => undefined);

    // A union refusal resolves 200 with no transport error. The toast carries
    // the localized resolution of the payload, never its English `message`.
    expect(toastService.error).toHaveBeenCalledWith(
      'Something went wrong. Please try again.',
    );
    expect(toastService.error).not.toHaveBeenCalledWith('Email is invalid.');
    expect(screen.getByText('Forgot password')).toBeTruthy();
    expect(screen.queryByText('Check your email')).toBeNull();
  });

  describe('resending', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('locks the resend link for 30 seconds, then resends to the same address', async () => {
      const server = open();

      send();
      // Stops at the answer: a drain would run the countdown out.
      await act(() => jest.advanceTimersByTimeAsync(0));
      expect(resendLink()).toBeDisabled();
      expect(screen.getByText('Resend link (30s)')).toBeTruthy();

      await act(() => jest.advanceTimersByTimeAsync(31_000));
      expect(resendLink()).not.toBeDisabled();
      fireEvent.press(resendLink());
      await act(() => jest.advanceTimersByTimeAsync(0));

      // The resend targets the address the link already went to, rather than
      // re-reading a form that is off screen by this point.
      expect(server.requestsFor(RequestPasswordResetDocument)).toEqual([
        { input: { email: TEST_EMAIL } },
        { input: { email: TEST_EMAIL } },
      ]);
    });
  });
});
