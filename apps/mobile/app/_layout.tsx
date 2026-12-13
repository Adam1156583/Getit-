import '../global.css';
import React, { useEffect } from 'react';
import { Stack, useRootNavigationState, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '../src/context/AuthContext';
import { LanguageProvider } from '../src/context/LanguageContext';
import { COLORS } from '../src/theme/tokens';

function PasswordRecoveryGuard() {
  const { passwordRecoveryMode } = useAuth();
  const router = useRouter();
  const segments = useSegments();
  const rootNavState = useRootNavigationState();

  useEffect(() => {
    if (!passwordRecoveryMode || !rootNavState?.key) return;
    const isAlreadyReset = segments.some((s) => s === 'reset-password');
    if (!isAlreadyReset) {
      router.replace('/(auth)/reset-password');
    }
  }, [passwordRecoveryMode, segments, router, rootNavState?.key]);

  return null;
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <LanguageProvider>
        <AuthProvider>
          <PasswordRecoveryGuard />
          <StatusBar style="dark" />
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: COLORS.canvas },
            }}
          />
        </AuthProvider>
      </LanguageProvider>
    </SafeAreaProvider>
  );
}
