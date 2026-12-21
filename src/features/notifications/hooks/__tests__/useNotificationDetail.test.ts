import { aRefusal } from '#/test-utils/builders/edgeServer';
import { aNotification } from '#/test-utils/builders/notification';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { TopLevelErrorCode } from '#graphql/generated/schemaTypes';
import { useStore } from '#store';
import { NotificationDetailDocument } from '../useNotificationDetail.generated';
import { useNotificationDetail } from '../useNotificationDetail';

afterEach(() => {
  useStore.setState({ isOnline: true, apiReachable: null });
});

const openDetail = (server: EdgeServer, held = false) =>
  renderHookOnDevice(() => useNotificationDetail('n1'), {
    seed: held ? [aNotification({ id: 'n1' })] : [],
    link: server.link,
  });

// A push opens the detail with an id alone, often before the feed holds it.
describe('useNotificationDetail', () => {
  it('shows a notification the device holds without asking', () => {
    const server = new EdgeServer();
    const { result } = openDetail(server, true);

    expect(server.requestsFor(NotificationDetailDocument)).toEqual([]);
    expect(result.current.notification?.id).toBe('n1');
    expect(result.current.state).toBe('ready');
  });

  it('asks the server for one the device does not hold, and shows it', async () => {
    const server = new EdgeServer().answers(NotificationDetailDocument, {
      notification: { __typename: 'Notification', id: 'n1' },
    });
    const { result } = openDetail(server);

    await server.answered(NotificationDetailDocument);

    expect(result.current.notification?.id).toBe('n1');
    expect(result.current.state).toBe('ready');
  });

  it('says one answered beside a failure could not be loaded', async () => {
    const server = new EdgeServer().answers(
      NotificationDetailDocument,
      { notification: { __typename: 'Notification', id: 'n1' } },
      { errors: [aRefusal(TopLevelErrorCode.InternalServerError)] },
    );
    const { result } = openDetail(server);

    await server.answered(NotificationDetailDocument);

    expect(result.current.notification).toBeNull();
    expect(result.current.state).toBe('error');
  });

  it('says it is not available offline, never that it was not found', () => {
    useStore.setState({ isOnline: false, apiReachable: null });
    const { result } = openDetail(new EdgeServer());

    expect(result.current.notification).toBeNull();
    expect(result.current.state).toBe('offline');
  });
});
