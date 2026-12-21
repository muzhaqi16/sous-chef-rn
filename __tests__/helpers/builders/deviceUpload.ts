/** An account taking the rows a phone used without one sends it. */
import type { EdgeServer } from './edgeServer';

/**
 * Takes each row the phone sends under a key of its own, with the answer the
 * schema gives first: the create's payload, or `AlreadyApplied`. A test states
 * a refusal over it.
 */
export const takingUploads = <TServer extends EdgeServer>(
  server: TServer,
): TServer =>
  server.answersMatching(
    ({ key }) => key !== undefined,
    () => ({}),
  );
