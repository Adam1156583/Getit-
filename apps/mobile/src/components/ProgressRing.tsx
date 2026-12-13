import React from 'react';
import { Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { COLORS } from '../theme/tokens';

interface ProgressRingProps {
  progress: number; // 0..1
  size?: number;
  strokeWidth?: number;
  label?: string;
  color?: string;
  trackColor?: string;
}

export function ProgressRing({
  progress,
  size = 64,
  strokeWidth = 7,
  label,
  color = COLORS.lime,
  trackColor = '#E5E9E2',
}: ProgressRingProps) {
  const safeProgress = Number.isFinite(progress) ? progress : 0;
  const clamped = Math.max(0, Math.min(1, safeProgress));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - clamped);

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ transform: [{ rotate: '-90deg' }] }}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={trackColor}
          strokeWidth={strokeWidth}
          fill="none"
        />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={color}
          strokeWidth={strokeWidth}
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          fill="none"
        />
      </Svg>
      <Text
        numberOfLines={1}
        style={{
          position: 'absolute',
          fontSize: (label ?? '').length > 4 ? 10 : 13,
          fontWeight: '800',
          color: COLORS.dark,
          textAlign: 'center',
          maxWidth: size - strokeWidth * 2,
        }}
      >
        {label ?? `${Math.round(clamped * 100)}%`}
      </Text>
    </View>
  );
}
