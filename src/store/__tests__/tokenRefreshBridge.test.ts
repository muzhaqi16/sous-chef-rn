import {
  clearTokenRefreshBridge,
  registerTokenRefreshBridge,
  scheduleProactiveRefresh,
  type TokenRefreshBridge,
} from '#store/tokenRefreshBridge';

const bridge = (): TokenRefreshBridge & { schedule: jest.Mock } => ({
  schedule: jest.fn(),
  cancel: jest.fn(),
  refreshNow: jest.fn(() => Promise.resolve()),
});

afterEach(clearTokenRefreshBridge);

it('after a clear, holds a schedule for the next registration', () => {
  const previous = bridge();
  registerTokenRefreshBridge(previous);
  clearTokenRefreshBridge();

  scheduleProactiveRefresh('access-token');
  const next = bridge();
  registerTokenRefreshBridge(next);

  expect(previous.schedule).not.toHaveBeenCalled();
  expect(next.schedule).toHaveBeenCalledWith('access-token');
});

it('drops a held schedule at a clear', () => {
  scheduleProactiveRefresh('access-token');
  clearTokenRefreshBridge();
  const next = bridge();
  registerTokenRefreshBridge(next);

  expect(next.schedule).not.toHaveBeenCalled();
});
