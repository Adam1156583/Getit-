import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { getErrorMessage } from '@getit/shared';
import { BrandLogo } from '../../src/components/BrandLogo';
import { Button } from '../../src/components/Button';
import { Card } from '../../src/components/Card';
import { useAuth } from '../../src/context/AuthContext';
import { useLanguage } from '../../src/context/LanguageContext';
import { COLORS } from '../../src/theme/tokens';

export default function VerifyEmailScreen() {
  const { email: rawEmail } = useLocalSearchParams<{ email?: string | string[] }>();
  const email = (Array.isArray(rawEmail) ? rawEmail[0] : rawEmail)?.trim();
  const router = useRouter();
  const { resendVerification, loading, user, token, passwordRecoveryMode } = useAuth();
  const { lang, t } = useLanguage();
  const isDe = lang === 'de';

  const [busy, setBusy] = useState(false);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = setInterval(() => {
      setCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSec]);

  if (loading) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator size="large" color={COLORS.lime} />
        </View>
      </SafeAreaView>
    );
  }

  if (passwordRecoveryMode) {
    return <Redirect href="/(auth)/reset-password" />;
  }

  if (user && token) {
    return <Redirect href={user.onboardingCompleted ? '/(tabs)' : '/(auth)/onboarding'} />;
  }

  const handleResend = async () => {
    if (!email || busy || cooldownSec > 0) return;
    setBusy(true);
    setMsg(null);
    setError(null);
    try {
      await resendVerification(email);
      setMsg(
        isDe ? 'Bestätigungs-E-Mail erneut gesendet!' : 'Confirmation email resent!'
      );
      setCooldownSec(60);
    } catch (e: unknown) {
      const rawMsg = getErrorMessage(
        e,
        isDe ? 'E-Mail konnte nicht erneut gesendet werden.' : 'Unable to resend email'
      );
      if (isDe && /rate|seconds|limit/i.test(rawMsg)) {
        setError('Bitte warte kurz (~60 Sekunden), bevor du die E-Mail erneut anforderst.');
      } else {
        setError(rawMsg);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 18, maxWidth: 520, alignSelf: 'center', width: '100%' }}>
        <BrandLogo size="md" />
        <Card variant="dark" style={{ gap: 12, alignItems: 'center', paddingVertical: 28 }}>
          <Ionicons name="mail-open-outline" size={44} color={COLORS.lime} />
          <Text style={{ color: COLORS.textOnDark, fontSize: 22, fontWeight: '900', textAlign: 'center' }}>
            {t('verifyEmailTitle')}
          </Text>
          <Text style={{ color: COLORS.sage, fontSize: 14, textAlign: 'center', lineHeight: 20 }}>
            {t('verifyEmailHint')}
          </Text>
          {email ? (
            <Text style={{ color: COLORS.lime, fontWeight: '800', fontSize: 14 }}>{email}</Text>
          ) : null}
        </Card>

        {msg && (
          <View style={{ backgroundColor: '#EEF8DC', padding: 12, borderRadius: 14 }}>
            <Text style={{ color: COLORS.dark, fontWeight: '700', fontSize: 13 }}>{msg}</Text>
          </View>
        )}

        {error && (
          <View style={{ backgroundColor: '#FEE2E2', padding: 12, borderRadius: 14 }}>
            <Text style={{ color: COLORS.danger, fontWeight: '700', fontSize: 13 }}>{error}</Text>
          </View>
        )}

        {email ? (
          <Button
            title={cooldownSec > 0 ? `${t('resendVerification')} (${cooldownSec}s)` : t('resendVerification')}
            onPress={handleResend}
            loading={busy}
            disabled={busy || cooldownSec > 0}
            variant="outline"
          />
        ) : null}

        <Button title={t('signIn')} onPress={() => router.replace('/(auth)/welcome')} variant="lime" />
      </ScrollView>
    </SafeAreaView>
  );
}
