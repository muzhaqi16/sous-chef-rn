/** What a person signs in with. */
export interface SignInCredentials {
  email: string;
  password: string;
}

/**
 * A sign-in the server turned away for a reason a screen acts on: wrong
 * credentials stay on the form, and an unproven mailbox opens code entry.
 */
export type SignInRefusal =
  | { reason: 'credentialsInvalid'; message: string }
  | { reason: 'emailNotVerified' };

/** What a new account is made from. */
export interface NewAccount extends SignInCredentials {
  /** The name the person goes by. */
  name: string;
}
