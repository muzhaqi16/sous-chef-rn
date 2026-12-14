/** The signed-in user, as the membership and its `user` record name them. */
export type HomeCreator = {
  id: string;
  email?: string | null;
  displayName?: string | null;
};

/** The id a placeholder membership carries: the server mints the real one. */
export const placeholderMembershipId = (homeId: string) => `${homeId}:owner`;
