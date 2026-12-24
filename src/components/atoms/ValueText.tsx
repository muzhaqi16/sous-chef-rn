import React from 'react';
import { Text } from './Text';

export const ValueText: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => <Text tone="secondary">{children}</Text>;
