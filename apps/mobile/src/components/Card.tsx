import React from 'react';
import { View, ViewStyle } from 'react-native';
import { COLORS } from '../theme/tokens';

interface CardProps {
  children: React.ReactNode;
  variant?: 'surface' | 'dark' | 'lime';
  style?: ViewStyle;
}

export function Card({ children, variant = 'surface', style }: CardProps) {
  const bg =
    variant === 'dark'
      ? COLORS.dark
      : variant === 'lime'
        ? COLORS.lime
        : COLORS.surface;

  const borderColor =
    variant === 'surface' ? COLORS.border : 'transparent';

  return (
    <View
      style={[
        {
          backgroundColor: bg,
          borderRadius: 22,
          padding: 18,
          borderWidth: variant === 'surface' ? 1 : 0,
          borderColor,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}
