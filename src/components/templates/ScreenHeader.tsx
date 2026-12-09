import React from 'react';
import { NavigationContext } from '@react-navigation/native';
import { ExpandChevron } from '#components/atoms/ExpandChevron';
import { Header } from '#components/organisms/Header';
import { NativeHeader, type HeaderOverlay } from './NativeHeader';
import type { ScreenHeaderConfig } from './Screen';

/**
 * A scaffold's standard header: the platform's bar on a route, the kit's
 * `Header` outside a navigator, as in a test. The context is read directly,
 * since `useNavigation` throws outside one.
 */
export const ScreenHeader: React.FC<{
  header: ScreenHeaderConfig;
  overlay?: HeaderOverlay;
}> = ({ header, overlay }) =>
  React.use(NavigationContext) ? (
    <NativeHeader header={header} overlay={overlay} />
  ) : (
    <Header
      title={header.title ?? ''}
      onBack={header.back}
      onClose={header.close}
      rightActions={header.actions}
      onTitlePress={header.switchable?.onPress}
      titleAccessory={
        header.switchable ? (
          <ExpandChevron
            expanded={header.switchable.open ?? false}
            tone="textPrimary"
          />
        ) : undefined
      }
      centerTitle
    />
  );
