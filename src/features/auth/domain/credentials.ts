/** What a person signs in with. */
export interface SignInCredentials {
  email: string;
  password: string;
}

/** What a new account is made from. */
export interface NewAccount extends SignInCredentials {
  /** The name the person goes by. */
  name: string;
}
