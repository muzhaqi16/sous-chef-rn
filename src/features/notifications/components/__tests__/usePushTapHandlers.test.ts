import { Platform } from 'react-native';
import PushNotificationIOS from '@react-native-community/push-notification-ios';
import {
  getInitialNotification,
  onNotificationOpenedApp,
} from '@react-native-firebase/messaging';
import { renderHook } from '@testing-library/react-native';
import { usePushTapHandlers } from '../usePushTapHandlers';

/** The hook over a session that `rerender` can end. */
const withSession = (userId: string | undefined) =>
  renderHook(
    ({ session }: { session: string | undefined }) =>
      usePushTapHandlers(session),
    { initialProps: { session: userId } },
  );

beforeEach(() => jest.clearAllMocks());

afterEach(() => jest.restoreAllMocks());

describe('usePushTapHandlers', () => {
  describe('on Android', () => {
    beforeEach(() => {
      jest.replaceProperty(Platform, 'OS', 'android');
    });

    it('listens for a tap on a push, and reads the tap that launched the app, for a session', () => {
      withSession('user-1');

      expect(onNotificationOpenedApp).toHaveBeenCalledTimes(1);
      expect(getInitialNotification).toHaveBeenCalledTimes(1);
    });

    // Reading the launching tap consumes it.
    it('leaves the launching tap unread without a session', () => {
      withSession(undefined);

      expect(onNotificationOpenedApp).not.toHaveBeenCalled();
      expect(getInitialNotification).not.toHaveBeenCalled();
    });

    it('stops listening when the session ends', () => {
      const stopListening = jest.fn();
      jest.mocked(onNotificationOpenedApp).mockReturnValueOnce(stopListening);
      const { rerender } = withSession('user-1');

      rerender({ session: undefined });

      expect(stopListening).toHaveBeenCalledTimes(1);
    });
  });

  describe('on iOS', () => {
    beforeEach(() => {
      jest.replaceProperty(Platform, 'OS', 'ios');
    });

    it('listens for a tap on a push, and reads the tap that launched the app, for a session', () => {
      withSession('user-1');

      expect(PushNotificationIOS.addEventListener).toHaveBeenCalledWith(
        'localNotification',
        expect.any(Function),
      );
      expect(PushNotificationIOS.getInitialNotification).toHaveBeenCalledTimes(
        1,
      );
    });

    it('leaves the launching tap unread without a session', () => {
      withSession(undefined);

      expect(PushNotificationIOS.addEventListener).not.toHaveBeenCalled();
      expect(PushNotificationIOS.getInitialNotification).not.toHaveBeenCalled();
    });

    it('stops listening when the session ends', () => {
      const { rerender } = withSession('user-1');

      rerender({ session: undefined });

      expect(PushNotificationIOS.removeEventListener).toHaveBeenCalledWith(
        'localNotification',
      );
    });
  });
});
