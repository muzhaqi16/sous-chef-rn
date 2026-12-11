let latest = 0;

/**
 * Now, as the replica orders its reads, sends and removals: strictly after
 * every earlier stamp, so a request sent in the millisecond a removal was
 * confirmed still reads as sent after it.
 */
export function replicaNow(): number {
  latest = Math.max(Date.now(), latest + 1);
  return latest;
}
