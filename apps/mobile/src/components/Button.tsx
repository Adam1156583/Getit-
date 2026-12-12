import React from 'react';
import { ActivityIndicator, Pressable, Text, ViewStyle } from 'react-native';
import { COLORS } from '../theme/tokens';

interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: 'lime' | 'dark' | 'outline' | 'danger';
  disabled?: boolean;
  loading?: boolean;
  style?: ViewStyle;
}

export function Button({
  title,
  onPress,
  variant = 'lime',
  disabled = false,
  loading = false,
  style,
}: ButtonProps) {
  const bg =
    variant === 'lime'
      ? COLORS.lime
      : variant === 'dark'
        ? COLORS.dark
        : variant === 'danger'
          ? COLORS.danger
          : 'transparent';

  const textColor =
    variant === 'lime'
      ? COLORS.dark
      : variant === 'outline'
        ? COLORS.dark
        : COLORS.textOnDark;

  const borderColor = variant === 'outline' ? COLORS.dark : 'transparent';

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        {
          backgroundColor: bg,
          borderColor,
          borderWidth: variant === 'outline' ? 1.5 : 0,
          borderRadius: 999,
          paddingVertical: 14,
          paddingHorizontal: 20,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: disabled ? 0.5 : pressed ? 0.88 : 1,
          transform: [{ scale: pressed && !disabled ? 0.98 : 1 }],
          ...(variant === 'lime' || variant === 'dark'
            ? {
                shadowColor: '#111C15',
                shadowOpacity: 0.08,
                shadowRadius: 8,
                shadowOffset: { width: 0, height: 3 },
                elevation: 2,
              }
            : {}),
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={textColor} />
      ) : (
        <Text style={{ color: textColor, fontWeight: '700', fontSize: 15 }}>
          {title}
        </Text>
      )}
    </Pressable>
  );
}
