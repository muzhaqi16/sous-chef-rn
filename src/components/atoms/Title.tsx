import React from 'react';
import type { StyleProp, TextStyle } from 'react-native';
import { Text } from './Text';

interface TitleProps {
  children: React.ReactNode;
  style?: StyleProp<TextStyle>;
}

export const Title: React.FC<TitleProps> = ({ children, style }) => {
  return (
    <Text role="title" accessibilityRole="header" style={style}>
      {children}
    </Text>
  );
};
