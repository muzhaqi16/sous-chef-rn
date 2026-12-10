import type { DocumentNode } from 'graphql';
import { byOperation } from '#apollo/utils/documentOperation';
import { FEATURE_ONLINE_WRITES } from '#features/registry.data';
import type { OnlineWrite, OnlineWriteNeed } from './defineOnlineWrite';
import { SHARED_ONLINE_WRITES } from './sharedOnlineWrites';

const ONLINE_WRITES: Readonly<Record<string, OnlineWriteNeed>> = byOperation(
  [...SHARED_ONLINE_WRITES, ...FEATURE_ONLINE_WRITES].map(
    ({
      document,
      needs,
    }: OnlineWrite): readonly [DocumentNode, OnlineWriteNeed] => [
      document,
      needs,
    ],
  ),
);

/** Why only the server can decide this write; `undefined` for a row write. */
export const onlineWriteNeed = (
  operationName: string | null | undefined,
): OnlineWriteNeed | undefined =>
  operationName ? ONLINE_WRITES[operationName] : undefined;
