import type { StaticParamList } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { stackScreenOptions } from '#navigation/stackScreenOptions';
import { authScreens } from '#features/auth/screens/registration';
import { topInsetScreenLayout } from '#navigation/layouts/TopInsetLayout';
import { motion } from '#theme/motion';

export const AuthStack = createNativeStackNavigator({
  // Per-screen top inset (see TopInsetLayout); nothing immersive here.
  screenLayout: topInsetScreenLayout,
  screenOptions: ({ theme }) => ({
    ...stackScreenOptions(theme),
    animation: 'slide_from_right',
    animationDuration: motion.timing.MODERATE,
    fullScreenGestureEnabled: true,
  }),
  screens: { ...authScreens },
});

export type AuthStackParams = StaticParamList<typeof AuthStack>;
