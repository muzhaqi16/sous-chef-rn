/** An invite as the person reaches it: by its id in their pending invites, or by the token of its link or notification. */
export type InviteReference =
  | { readonly id: string; readonly token?: never }
  | { readonly token: string; readonly id?: never };
