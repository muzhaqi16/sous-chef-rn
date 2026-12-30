import { useEffect } from 'react';
import { CommonActions, useRoute } from '@react-navigation/native';
import { useAppNavigation } from './useAppNavigation';

/** The id a link or a notification put in a route param, until it is used. */
interface LinkedParam {
  id: string | null;
  drop: () => void;
}

/**
 * The id in the route param `name`. Dropped once used, naming the same id again
 * opens it again, and a remount keeps what the person picked since.
 */
export function useLinkedParam(name: string): LinkedParam {
  const { navigation } = useAppNavigation();
  const { params } = useRoute();
  const named: unknown = params && Reflect.get(params, name);
  return {
    id: typeof named === 'string' && named !== '' ? named : null,
    drop: () => {
      navigation.dispatch(CommonActions.setParams({ [name]: undefined }));
    },
  };
}

/** Hands `open` the id in the route param `name`, once. */
export function useLinkedId(name: string, open: (id: string) => void): void {
  const { id, drop } = useLinkedParam(name);

  useEffect(() => {
    if (!id) return;
    open(id);
    drop();
  }, [id, open, drop]);
}
