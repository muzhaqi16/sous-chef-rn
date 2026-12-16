import { asc, ne } from 'drizzle-orm';
import { heldAccountRow } from '#entities/account/accountRow';
import { homeRows } from '#entities/home/homeRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import {
  replaceSelectedHome,
  selectedHomeId,
  signedInUserId,
} from '#store/accessors';

/**
 * The held home that takes `homeId`'s place: the account's default, else the
 * first other held home, as the homes list orders them.
 */
const nextHeldHome = (homeId: string): string | null => {
  const store = heldReplica();
  if (!store) return null;
  const userId = signedInUserId();
  const defaultHomeId = userId ? heldAccountRow(userId)?.defaultHomeId : null;
  const others = rowDb(store)
    .select({ id: homeRows.id })
    .from(homeRows)
    .where(ne(homeRows.id, homeId))
    .orderBy(asc(homeRows.createdAt), asc(homeRows.id))
    .all();
  const [first] = others;
  return (
    others.find(home => home.id === defaultHomeId)?.id ?? first?.id ?? null
  );
};

/**
 * Clears every pick that may name what a home that left the device held. Returns the home selected in its place, or null when the
 * selection stayed. The change feed calls it, so it announces nothing.
 */
export function dropHome(homeId: string): string | null {
  if (selectedHomeId() !== homeId) return null;

  const nextHomeId = nextHeldHome(homeId);
  replaceSelectedHome(nextHomeId);
  return nextHomeId;
}
