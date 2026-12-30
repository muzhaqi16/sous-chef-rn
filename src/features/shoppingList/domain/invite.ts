/** What the accept screen shows of an invite: who sent it, and to what. */
export interface InviteDisplay {
  /** The name the inviter gave the invite; null when none. */
  readonly inviterName: string | null;
  readonly inviter: {
    readonly displayName: string | null;
    readonly email: string | null;
    readonly profile: { readonly displayName: string | null } | null;
  } | null;
  /** The list's or the home's name. */
  readonly name: string;
  /** The list's description; a home has none. */
  readonly description: string | null;
}
