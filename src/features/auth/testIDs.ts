/**
 * The auth screens' testIDs, shared by the app and the e2e page objects. No
 * imports: Detox's Jest reads this by relative path, outside the aliases.
 */
export const authTestIDs = {
  /** `AuthFormTemplate`'s title row: above the keyboard on every auth screen. */
  formTitleRow: 'auth-title-row',

  landingScreen: 'landing-auth-screen',
  landingLoginButton: 'landing-login-button',
  landingSignUpButton: 'landing-signup-button',
  landingWithoutAccountButton: 'landing-without-account-button',

  deviceUploadScreen: 'device-upload-screen',
  deviceUploadAddButton: 'device-upload-add-button',
  deviceUploadLeaveButton: 'device-upload-leave-button',
  deviceUploadProgress: 'device-upload-progress',
  deviceUploadDoneButton: 'device-upload-done-button',
  deviceUploadTryAgainButton: 'device-upload-try-again-button',
  deviceUploadSignOutButton: 'device-upload-sign-out-button',
  termsLink: 'landing-terms-link',
  privacyLink: 'landing-privacy-link',

  loginScreen: 'login-screen',
  loginEmailInput: 'login-email-input',
  loginPasswordInput: 'login-password-input',
  loginForgotPasswordLink: 'login-forgot-password-link',
  loginSubmitButton: 'login-submit-button',
  formSubmitError: 'auth-form-submit-error',
  loginSignUpLink: 'login-signup-link',

  signUpScreen: 'signup-screen',
  signUpNameInput: 'signup-name-input',
  signUpEmailInput: 'signup-email-input',
  signUpPasswordInput: 'signup-password-input',
  signUpSubmitButton: 'signup-submit-button',
  signUpLoginLink: 'signup-login-link',

  forgotPasswordScreen: 'forgot-password-screen',
  forgotPasswordEmailInput: 'forgot-password-email-input',
  forgotPasswordSubmitButton: 'forgot-password-submit-button',
  forgotPasswordLoginLink: 'forgot-password-login-link',
  forgotPasswordSentView: 'forgot-password-sent',
  forgotPasswordBackToLoginButton: 'forgot-password-back-to-login-button',
  forgotPasswordResendLink: 'forgot-password-resend-link',

  resetPasswordScreen: 'reset-password-screen',
  resetPasswordCheckingView: 'reset-password-checking',
  resetPasswordInvalidLinkView: 'reset-password-invalid-link',
  resetPasswordNewInput: 'reset-password-new-input',
  resetPasswordConfirmInput: 'reset-password-confirm-input',
  resetPasswordSubmitButton: 'reset-password-submit-button',
  resetPasswordSignsOutNote: 'reset-password-signs-out-note',
  resetPasswordDoneView: 'reset-password-done',
  resetPasswordSignInButton: 'reset-password-sign-in-button',

  codeVerificationScreen: 'code-verification-screen',
  codeVerificationResendLink: 'resend-code',
  codeVerificationOpenMail: 'code-verification-open-mail',
  codeVerificationSkipLink: 'skip-verification',
  codeVerificationSignInLink: 'code-verification-sign-in',

  emailVerifiedSignInButton: 'email-verified-sign-in',
  emailVerificationRetryButton: 'verification-retry',

  postLoginBiometricScreen: 'post-login-biometric-screen',
  /** The `BiometricSetupView` prefix; its buttons are `kitTestIDs.biometric*`. */
  postLoginBiometricView: 'post-login-biometric',
  postLoginRememberView: 'post-login-remember',
};
