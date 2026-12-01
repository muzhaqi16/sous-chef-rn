import { useFragment } from '@apollo/client/react';
import { useUserId } from '#store/useAppStore';
import { UseDefaultHomeId_UserFragmentDoc } from './useDefaultHomeId.generated';

/** The signed-in account's default home, or null with none or no account. */
export function useDefaultHomeId(): string | null {
  const userId = useUserId();
  const { data, complete } = useFragment({
    fragment: UseDefaultHomeId_UserFragmentDoc,
    fragmentName: 'useDefaultHomeId_user',
    from: userId ? { __typename: 'User', id: userId } : null,
  });
  return complete ? data.defaultHomeId ?? null : null;
}
