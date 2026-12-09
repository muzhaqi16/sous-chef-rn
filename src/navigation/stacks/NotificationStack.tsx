import type { StaticParamList } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { stackScreenOptions } from '#navigation/stackScreenOptions';
import { notificationScreens } from '#features/notifications/screens/registration';
import { topInsetScreenLayout } from '#navigation/layouts/TopInsetLayout';
import { motion } from '#theme/motion';

export const NotificationStack = createNativeStackNavigator({
  // Per-screen top inset (see TopInsetLayout); nothing immersive here.
  screenLayout: topInsetScreenLayout,
  screenOptions: ({ theme }) => ({
    ...stackScreenOptions(theme),
    animation: 'fade_from_bottom',
    animationDuration: motion.timing.STANDARD,
    fullScreenGestureEnabled: true,
  }),
  screens: { ...notificationScreens },
});

export type NotificationStackParams = StaticParamList<typeof NotificationStack>;
