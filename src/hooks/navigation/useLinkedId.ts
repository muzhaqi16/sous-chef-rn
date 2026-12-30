import { useEffect } from 'react';
import { CommonActions, useRoute } from '@react-navigation/native';
import { useAppNavigation } from './useAppNavigation';

/**
 * Hands `open` the id a link or a notification put in the route param `name`,
 * once: the param is then dropped, so naming the same id again opens it again
 * and a remount keeps what the person picked since.
 */
export function useLinkedId(name: string, open: (id: string) => void): void {
  const { navigation } = useAppNavigation();
  const { params } = useRoute();
  const named: unknown = params && Reflect.get(params, name);
  const id = typeof named === 'string' && named !== '' ? named : null;

  useEffect(() => {
    if (!id) return;
    open(id);
    navigation.dispatch(CommonActions.setParams({ [name]: undefined }));
  }, [id, name, open, navigation]);
}
