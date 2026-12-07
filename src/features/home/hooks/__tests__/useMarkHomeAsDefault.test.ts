import { act } from '@testing-library/react-native';
import { useDefaultHomeSyncStore } from '#features/home/store/useDefaultHomeSyncStore';
import { CreateHomeDocument } from '#operations/home/home.generated';
import { isRecord } from '#utils/isRecord';
import { anAccount } from '#/test-utils/builders/account';
import { noHomes } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useCreateHome } from '../useCreateHome';
import { useMarkHomeAsDefault } from '../useMarkHomeAsDefault';

const pendingDefault = () =>
  useDefaultHomeSyncStore.getState().pendingDefaultHomeId;

afterEach(() => useDefaultHomeSyncStore.getState().clearPending());

// The default is refused with the create, so its own settling never runs.
it('leaves no pending default when the home’s create is refused', async () => {
  const server = new EdgeServer()
    .holds(CreateHomeDocument)
    .answers(CreateHomeDocument, {
      createHome: { __typename: 'ForbiddenError', message: 'No' },
    });
  const { result } = renderHookOnDevice(
    () => ({ ...useCreateHome(), ...useMarkHomeAsDefault() }),
    { seed: [anAccount({ id: 'user-1' }), noHomes], link: server.link },
  );

  let created: Promise<unknown> = Promise.resolve();
  act(() => {
    created = result.current.createHome({ name: 'Cabin' });
  });
  await server.receives(CreateHomeDocument);
  const [sent] = server.requestsFor(CreateHomeDocument);
  const homeId = isRecord(sent?.input) ? String(sent.input.id) : '';

  let marking: Promise<{ status: string }> = Promise.resolve({ status: '' });
  act(() => {
    marking = result.current.markAsDefault(homeId);
  });
  expect(pendingDefault()).toBe(homeId);

  await server.release(CreateHomeDocument);
  await act(async () => {
    await created;
    await expect(marking).resolves.toMatchObject({ status: 'failed' });
  });

  expect(pendingDefault()).toBeNull();
});
