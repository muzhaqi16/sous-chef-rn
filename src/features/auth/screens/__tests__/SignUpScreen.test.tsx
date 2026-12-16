jest.mock('#native/storage/keychain', () =>
  jest.requireActual('#/test-utils/memoryKeychain').memoryKeychainModule(),
);
// Registering the device runs in the background over native device APIs;
// `deviceRegistration.test.ts` covers it.
jest.mock('#services/device/deviceRegistration', () => ({
  registerDeviceInBackground: jest.fn(),
}));
jest.mock('#hooks/navigation/useAppNavigation');
// Whether a mail app opens is the device's to say.
jest.mock('#native/mailApp', () => ({
  canOpenMailApp: () => Promise.resolve(false),
  openMailApp: jest.fn(),
}));

import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { settledInAct } from '#/test-utils/settledInAct';
import { t } from '#i18n';
import { useStore } from '#store';
import { toastService } from '#services/toastService';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { ErrorCode, ErrorDisposition } from '#graphql/generated/schemaTypes';
import {
  LoginDocument,
  RegisterDocument,
  ResendVerificationEmailDocument,
} from '#operations/auth/auth.generated';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { memoryKeychain } from '#/test-utils/memoryKeychain';
import { registerMobileSessionHost } from '#app/mobileSessionHost';
import { authTestIDs } from '#features/auth/testIDs';
import { lightTheme } from '#theme/themes';
import { SignUpScreen } from '../SignUpScreen';

registerMobileSessionHost();

const navigation = jest.mocked(useAppNavigation)();

const NEW_COOK = {
  name: 'Ada Cook',
  email: 'ada@example.com',
  password: 'Kitchen42x',
};

/** An access token that never expires, so nothing refreshes it. */
const SESSION_TOKEN = 'e30.eyJleHAiOjQxMDI0NDQ4MDB9.signed-up';

/** Creates the account, mails the code, and admits the new account unverified. */
const answering = () =>
  new EdgeServer()
    .answers(RegisterDocument, {
      register: {
        __typename: 'RegisterPayload',
        message: 'A verification link was sent.',
      },
    })
    .answers(LoginDocument, {
      login: {
        __typename: 'AuthPayload',
        session: { accessToken: SESSION_TOKEN, refreshToken: 'rt' },
        user: {
          __typename: 'User',
          id: 'u1',
          email: NEW_COOK.email,
          isEmailVerified: false,
          isOnboarded: false,
        },
      },
    })
    .answers(ResendVerificationEmailDocument, {
      resendVerificationEmail: {
        __typename: 'ResendVerificationEmailPayload',
        user: { __typename: 'User', id: 'u1' },
      },
    });

/** The address is another account's, or a deleted one's: it refuses this password. */
const refusingTheNewPassword = () =>
  answering().answers(LoginDocument, {
    login: {
      __typename: 'AuthenticationError',
      code: ErrorCode.AuthCredentialsInvalid,
      disposition: ErrorDisposition.Fail,
      message: 'Refused',
    },
  });

function openSignUp(server = answering()) {
  renderOnDevice(<SignUpScreen />, { link: server.link, realLinks: true });
  return server;
}

function fillIn(values: Partial<typeof NEW_COOK> = NEW_COOK) {
  const typeInto = (testID: string, value: string | undefined) => {
    if (value !== undefined) {
      fireEvent.changeText(screen.getByTestId(testID), value);
    }
  };
  typeInto(authTestIDs.signUpNameInput, values.name);
  typeInto(authTestIDs.signUpEmailInput, values.email);
  typeInto(authTestIDs.signUpPasswordInput, values.password);
}

const submit = () =>
  fireEvent.press(screen.getByTestId(authTestIDs.signUpSubmitButton));

/** The text of the next error toast, once it shows. */
const nextErrorToast = () =>
  new Promise<string>(resolve => {
    jest.mocked(toastService.error).mockImplementationOnce(message => {
      resolve(message);
    });
  });

beforeEach(() => {
  jest.clearAllMocks();
  memoryKeychain.reset();
  useStore.setState({
    isOnline: true,
    apiReachable: true,
    navigationState: 'auth',
  });
});

it('asks for a name, an email and a new password, and links to sign in', () => {
  openSignUp();

  expect(screen.getByRole('header', { name: t('auth.signUp') })).toBeTruthy();
  expect(screen.getByText(t('auth.signupSubtitle'))).toBeTruthy();
  expect(screen.getByTestId(authTestIDs.signUpNameInput)).toBeTruthy();
  expect(screen.getByTestId(authTestIDs.signUpEmailInput)).toBeTruthy();
  expect(screen.getByTestId(authTestIDs.signUpPasswordInput)).toBeTruthy();
  fireEvent.press(screen.getByTestId(authTestIDs.signUpLoginLink));

  expect(navigation.toLogin).toHaveBeenCalledTimes(1);
});

it('reports what is missing on the fields, and sends nothing', async () => {
  const server = openSignUp();

  fillIn({ email: 'not-an-address', password: 'short' });
  await act(async () => {
    submit();
  });

  expect(screen.getByText(t('auth.fullNameRequired'))).toBeTruthy();
  expect(screen.getByText(t('commonValidation.passwordMin'))).toBeTruthy();
  expect(server.requestsFor(RegisterDocument)).toEqual([]);
});

it('outlines each field left empty in the error colour', async () => {
  openSignUp();

  await act(async () => {
    submit();
  });

  // The bordered box an input sits in: its nearest host view.
  const boxOf = (testID: string) => {
    let node = screen.getByTestId(testID).parent;
    while (node && typeof node.type !== 'string') node = node.parent;
    return node;
  };
  for (const field of [
    authTestIDs.signUpEmailInput,
    authTestIDs.signUpPasswordInput,
  ]) {
    expect(boxOf(field)).toHaveStyle({ borderColor: lightTheme.colors.error });
  }
});

it('creates the account with what was typed, leaving the signed-in account to the verification gate', async () => {
  const server = openSignUp();

  fillIn();
  submit();
  await server.answered(LoginDocument);

  expect(server.requestsFor(RegisterDocument)).toEqual([{ input: NEW_COOK }]);
  expect(server.requestsFor(LoginDocument)).toEqual([
    { input: { email: NEW_COOK.email, password: NEW_COOK.password } },
  ]);
  expect(useStore.getState().navigationState).toBe('verification');
  expect(
    screen.queryByTestId(authTestIDs.codeVerificationScreen),
  ).not.toBeOnTheScreen();
});

it('says the account is being created until the server answers', async () => {
  const server = openSignUp(answering().holds(RegisterDocument));

  fillIn();
  submit();
  await server.receives(RegisterDocument);

  const button = screen.getByTestId(authTestIDs.signUpSubmitButton);
  expect(button).toHaveAccessibleName(t('auth.creatingAccount'));
  expect(button).toBeBusy();

  await server.release(RegisterDocument);
  await server.answered(LoginDocument);
});

describe('an address that refuses the new password', () => {
  // Taken, or a deleted account's: the mail carries a code AND a link, so the
  // code can be entered here rather than leaving for the inbox.
  it('offers code entry for that address', async () => {
    const server = openSignUp(refusingTheNewPassword());

    fillIn();
    submit();
    await server.answered(LoginDocument);

    expect(screen.getByTestId(authTestIDs.codeVerificationScreen)).toBeTruthy();
    expect(screen.getByText(t('auth.enterCode'))).toBeTruthy();
    expect(screen.getByText(NEW_COOK.email)).toBeTruthy();
    expect(useStore.getState().user).toBeNull();
  });

  it('opens inside the first cooldown, the mail having just gone out', async () => {
    const server = openSignUp(refusingTheNewPassword());

    fillIn();
    submit();
    await server.answered(LoginDocument);
    const resendLink = screen.getByTestId(
      authTestIDs.codeVerificationResendLink,
    );
    fireEvent.press(resendLink);

    expect(resendLink).toBeDisabled();
    expect(server.requestsFor(ResendVerificationEmailDocument)).toEqual([]);
  });
});

it('says it needs a connection offline, sends nothing, and keeps what was typed', async () => {
  const server = openSignUp();
  act(() => {
    useStore.setState({ isOnline: false, apiReachable: null });
  });

  fillIn();
  const toast = nextErrorToast();
  submit();

  expect(await settledInAct(() => toast)).toBe(
    t('errors.codes.needsConnection'),
  );
  expect(server.received).toEqual([]);
  expect(screen.getByTestId(authTestIDs.signUpNameInput)).toHaveDisplayValue(
    NEW_COOK.name,
  );
  expect(screen.getByTestId(authTestIDs.signUpEmailInput)).toHaveDisplayValue(
    NEW_COOK.email,
  );
  expect(
    screen.getByTestId(authTestIDs.signUpPasswordInput),
  ).toHaveDisplayValue(NEW_COOK.password);
});

it('stays on the form when the account cannot be created', async () => {
  const server = openSignUp(
    answering().fails(RegisterDocument, new Error('Network request failed')),
  );

  fillIn();
  submit();
  await server.answered(RegisterDocument);

  expect(toastService.error).toHaveBeenCalledWith(
    t('errors.codes.genericRetry'),
  );
  expect(screen.getByTestId(authTestIDs.signUpScreen)).toBeTruthy();
  expect(
    screen.queryByTestId(authTestIDs.codeVerificationScreen),
  ).not.toBeOnTheScreen();
  expect(
    screen.getByTestId(authTestIDs.signUpSubmitButton),
  ).toHaveAccessibleName(t('auth.signUp'));
});
