import React from 'react';
import { useReplicaState } from '#hooks/data/useReplicaState';
import { CollapsingHeroDetail } from './CollapsingHeroDetail';
import { Screen, type ScreenHeaderConfig } from './Screen';

type HeldDataGateProps = {
  testID?: string;
  children: React.ReactNode;
} & (
  | {
      /** The screen's own header, so the blocking state sits where it would. */
      header: ScreenHeaderConfig;
      hero?: undefined;
    }
  | {
      /** A hero screen's bar, drawn under the status bar as its content is. */
      hero: { title: string; onBack: () => void };
      header?: undefined;
    }
);

/**
 * A screen of what the device's store holds (lists, pantries, homes): its own
 * content, or, where the store did not open, one state that blocks it and
 * offers to open the store again or clear it.
 */
export const HeldDataGate: React.FC<HeldDataGateProps> = ({
  header,
  hero,
  testID,
  children,
}) => {
  const { unavailable, retry, reset } = useReplicaState();
  if (!unavailable) return children;
  if (hero) {
    return (
      <CollapsingHeroDetail
        title={hero.title}
        onBack={hero.onBack}
        testID={testID}
        state={{ value: 'unavailable', onRetry: retry, onReset: reset }}
      >
        {null}
      </CollapsingHeroDetail>
    );
  }
  return (
    <Screen
      header={header}
      scroll="none"
      testID={testID}
      state={{ value: 'unavailable', onRetry: retry, onReset: reset }}
    >
      {null}
    </Screen>
  );
};
