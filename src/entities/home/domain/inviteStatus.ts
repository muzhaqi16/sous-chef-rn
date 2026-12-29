import type { InviteStatus } from './home';

/**
 * Where an invite stands at `now`. The API keeps a lapsed one PENDING until
 * someone tries to answer it.
 */
export const inviteStatusAt = (
  { status, expiresAt }: { status: InviteStatus; expiresAt: string },
  now = new Date(),
): InviteStatus =>
  status === 'PENDING' && new Date(expiresAt) <= now ? 'EXPIRED' : status;
