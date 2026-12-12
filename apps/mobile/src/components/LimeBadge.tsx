import React from 'react';
import { Text, View, ViewStyle } from 'react-native';
import { COLORS } from '../theme/tokens';

interface LimeBadgeProps {
  label: string;
  variant?: 'lime' | 'dark' | 'muted';
  style?: ViewStyle;
}

export function LimeBadge({ label, variant = 'lime', style }: LimeBadgeProps) {
  const bg =
    variant === 'lime'
      ? COLORS.lime
      : variant === 'dark'
        ? COLORS.dark
        : '#E8ECE5';

  const color = variant === 'dark' ? COLORS.lime : COLORS.dark;

  return (
    <View
      style={[
        {
          backgroundColor: bg,
          paddingHorizontal: 10,
          paddingVertical: 4,
          borderRadius: 999,
          alignSelf: 'flex-start',
        },
        style,
      ]}
    >
      <Text style={{ color, fontSize: 12, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}
