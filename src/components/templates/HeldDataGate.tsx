import React from 'react';
import { useReplicaState } from '#hooks/data/useReplicaState';
import { Screen, type ScreenHeaderConfig } from './Screen';

interface HeldDataGateProps {
  /** The screen's own header, so the blocking state sits where it would. */
  header: ScreenHeaderConfig;
  testID?: string;
  children: React.ReactNode;
}

/**
 * A screen of what the device's store holds (lists, pantries, homes): its own
 * content, or, where the store did not open, one state that blocks it and
 * offers to open the store again or clear it.
 */
export const HeldDataGate: React.FC<HeldDataGateProps> = ({
  header,
  testID,
  children,
}) => {
  const { unavailable, retry, reset } = useReplicaState();
  if (!unavailable) return children;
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
