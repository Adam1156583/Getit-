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
    variant === 'surface' ? COLORS.border : variant === 'dark' ? '#223528' : 'transparent';

  return (
    <View
      style={[
        {
          backgroundColor: bg,
          borderRadius: 22,
          padding: 18,
          borderWidth: variant === 'lime' ? 0 : 1,
          borderColor,
          ...(variant === 'surface'
            ? {
                shadowColor: '#111C15',
                shadowOpacity: 0.06,
                shadowRadius: 14,
                shadowOffset: { width: 0, height: 6 },
                elevation: 2,
              }
            : {}),
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}
