import type { MembershipRole } from '#entities/home/domain/home';

/** A home invitation the account was sent before signing up. */
export interface PendingInvite {
  readonly id: string;
  readonly homeName: string;
  /** The role the invitation grants in the home. */
  readonly role: MembershipRole;
  /** The name the sender goes by; null when none is known. */
  readonly inviterName: string | null;
}
