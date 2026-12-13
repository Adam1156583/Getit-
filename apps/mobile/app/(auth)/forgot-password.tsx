import React, { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { getErrorMessage } from '@getit/shared';
import { BrandLogo } from '../../src/components/BrandLogo';
import { Button } from '../../src/components/Button';
import { Card } from '../../src/components/Card';
import { useAuth } from '../../src/context/AuthContext';
import { useLanguage } from '../../src/context/LanguageContext';
import { COLORS } from '../../src/theme/tokens';

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const { requestPasswordReset, loading, user, token, passwordRecoveryMode } = useAuth();
  const { lang, t } = useLanguage();

  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async () => {
    setError(null);
    setMsg(null);
    if (!email.trim()) {
      setError(
        lang === 'de' ? 'Bitte gib deine E-Mail-Adresse ein.' : 'Please enter your email address.'
      );
      return;
    }
    setBusy(true);
    try {
      await requestPasswordReset(email.trim());
      setMsg(t('resetLinkSent'));
    } catch (e: unknown) {
      setError(
        getErrorMessage(
          e,
          lang === 'de' ? 'Reset-Link konnte nicht gesendet werden.' : 'Unable to send reset link'
        )
      );
    } finally {
      setBusy(false);
    }
  };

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

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 18, maxWidth: 520, alignSelf: 'center', width: '100%' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Pressable
            onPress={() => {
              if (router.canGoBack()) {
                router.back();
              } else {
                router.replace('/(auth)/welcome');
              }
            }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
          >
            <Ionicons name="arrow-back" size={20} color={COLORS.dark} />
            <Text style={{ fontWeight: '700', color: COLORS.dark }}>
              {lang === 'de' ? 'Zurück' : 'Back'}
            </Text>
          </Pressable>
          <BrandLogo size="sm" />
        </View>

        <Card style={{ gap: 12 }}>
          <Text style={{ fontSize: 20, fontWeight: '900', color: COLORS.dark }}>{t('resetPasswordTitle')}</Text>
          <Text style={{ fontSize: 13, color: COLORS.textSecondary }}>{t('resetPasswordHint')}</Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder={t('email')}
            autoCapitalize="none"
            keyboardType="email-address"
            style={{
              backgroundColor: '#F6F7F4',
              borderWidth: 1,
              borderColor: '#E5E9E2',
              borderRadius: 12,
              paddingHorizontal: 14,
              paddingVertical: 12,
              fontSize: 15,
              color: '#111C15',
            }}
          />
          <Button title={t('sendResetLink')} onPress={handleSubmit} loading={busy} variant="lime" />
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
      </ScrollView>
    </SafeAreaView>
  );
}
