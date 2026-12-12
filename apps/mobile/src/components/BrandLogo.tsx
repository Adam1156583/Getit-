import React from 'react';
import { Text, View } from 'react-native';
import { COLORS } from '../theme/tokens';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  darkSurface?: boolean;
}

export function BrandLogo({ size = 'md', darkSurface = false }: BrandLogoProps) {
  const fontSize = size === 'lg' ? 42 : size === 'sm' ? 22 : 30;
  const mainColor = darkSurface ? COLORS.textOnDark : COLORS.dark;

  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
      <Text
        style={{
          fontSize,
          fontWeight: '800',
          letterSpacing: -1.2,
          color: mainColor,
        }}
      >
        getit
      </Text>
      <Text
        style={{
          fontSize,
          fontWeight: '900',
          color: darkSurface ? COLORS.lime : COLORS.sage,
          marginLeft: 1,
        }}
      >
        !
      </Text>
    </View>
  );
}
