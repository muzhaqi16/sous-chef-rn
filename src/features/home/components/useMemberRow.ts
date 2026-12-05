import { HOME_MEMBERSHIP_TABLE } from '#entities/home/homeRows.generated';
import { useRow } from '#replica/useRow';

/** A member's row, live; null until the device holds all of it. */
export const useMemberRow = (memberId: string) =>
  useRow(HOME_MEMBERSHIP_TABLE, memberId);
