import React, { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useRouter } from 'expo-router';
import { PILLAR_LABELS, getErrorMessage } from '@getit/shared';
import { BrandLogo } from '../../src/components/BrandLogo';
import { Button } from '../../src/components/Button';
import { Card } from '../../src/components/Card';
import { LimeBadge } from '../../src/components/LimeBadge';
import { useAuth } from '../../src/context/AuthContext';
import { useLanguage } from '../../src/context/LanguageContext';
import { COLORS } from '../../src/theme/tokens';

export default function WelcomeScreen() {
  const router = useRouter();
  const { login, user, token, loading, passwordRecoveryMode } = useAuth();
  const { lang, toggleLang, t } = useLanguage();
  const isDe = lang === 'de';

  const [showSignIn, setShowSignIn] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsVerificationEmail, setNeedsVerificationEmail] = useState<string | null>(null);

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

  const handleSignIn = async () => {
    setError(null);
    setNeedsVerificationEmail(null);
    if (!email.trim() || !password) {
      setError(
        isDe
          ? 'Bitte E-Mail-Adresse und Passwort eingeben.'
          : 'Please enter your email address and password.'
      );
      return;
    }
    setBusy(true);
    try {
      const u = await login(email.trim(), password);
      router.replace(u.onboardingCompleted ? '/(tabs)' : '/(auth)/onboarding');
    } catch (e: unknown) {
      const msg = getErrorMessage(
        e,
        isDe ? 'Anmeldung fehlgeschlagen.' : 'Sign in failed'
      );
      setError(msg);
      if (/email not confirmed/i.test(msg)) {
        setNeedsVerificationEmail(email.trim().toLowerCase());
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 18, maxWidth: 520, alignSelf: 'center', width: '100%' }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <BrandLogo size="lg" />
          <Pressable
            onPress={toggleLang}
            style={{ backgroundColor: COLORS.dark, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 }}
          >
            <Text style={{ color: COLORS.lime, fontWeight: '700', fontSize: 12 }}>
              {lang === 'en' ? 'EN / DE' : 'DE / EN'}
            </Text>
          </Pressable>
        </View>

        <Card variant="dark" style={{ gap: 12 }}>
          <LimeBadge label={t('freeBadge')} />
          <Text style={{ color: COLORS.textOnDark, fontSize: 28, fontWeight: '900', lineHeight: 34 }}>
            {t('tagline')}
          </Text>
          <Text style={{ color: COLORS.sage, fontSize: 14, lineHeight: 20 }}>
            {t('subTagline')}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
            <LimeBadge label={`1. ${PILLAR_LABELS[lang].movement.title}`} variant="muted" />
            <LimeBadge label={`2. ${PILLAR_LABELS[lang].nutrition.title}`} variant="muted" />
            <LimeBadge label={`3. ${PILLAR_LABELS[lang].sleep.title}`} variant="muted" />
            <LimeBadge label={`4. ${PILLAR_LABELS[lang].screen_time.title}`} variant="muted" />
          </View>
        </Card>

        {error && (
          <View style={{ backgroundColor: '#FEE2E2', padding: 12, borderRadius: 14, gap: 8 }}>
            <Text style={{ color: COLORS.danger, fontSize: 13, fontWeight: '700' }}>{error}</Text>
            {needsVerificationEmail && (
              <Button
                title={isDe ? 'Bestätigungs-E-Mail erneut senden →' : 'Resend Verification Email →'}
                onPress={() =>
                  router.push({
                    pathname: '/(auth)/verify-email',
                    params: { email: needsVerificationEmail },
                  })
                }
                variant="outline"
              />
            )}
          </View>
        )}

        <Button
          title={t('createAccount')}
          onPress={() => router.push('/(auth)/register')}
          variant="lime"
        />

        <Button
          title={t('signIn')}
          onPress={() => setShowSignIn((v) => !v)}
          variant="outline"
        />

        {showSignIn && (
          <Card style={{ gap: 12 }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: COLORS.dark }}>
              {t('welcomeBack')}
            </Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder={t('email')}
              autoCapitalize="none"
              keyboardType="email-address"
              style={inputStyle}
            />
            <TextInput
              value={password}
              onChangeText={setPassword}
              placeholder={t('password')}
              secureTextEntry
              style={inputStyle}
            />
            <Button title={t('signIn')} onPress={handleSignIn} loading={busy} variant="dark" />
            <Pressable onPress={() => router.push('/(auth)/forgot-password')} style={{ alignSelf: 'center', paddingVertical: 4 }}>
              <Text style={{ color: COLORS.textSecondary, fontSize: 13, fontWeight: '700' }}>
                {t('forgotPassword')}
              </Text>
            </Pressable>
          </Card>
        )}

        <Pressable
          onPress={() => router.push('/legal')}
          style={{ alignSelf: 'center', paddingVertical: 8 }}
        >
          <Text
            style={{
              color: COLORS.textSecondary,
              fontSize: 12,
              fontWeight: '700',
              textDecorationLine: 'underline',
              textAlign: 'center',
            }}
          >
            {lang === 'de'
              ? 'Impressum • Datenschutz (DSGVO) • AGB & Widerruf'
              : 'Impressum • Privacy Policy (GDPR) • Terms & Withdrawal'}
          </Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const inputStyle = {
  backgroundColor: '#F6F7F4',
  borderWidth: 1,
  borderColor: '#E5E9E2',
  borderRadius: 12,
  paddingHorizontal: 14,
  paddingVertical: 12,
  fontSize: 15,
  color: '#111C15',
};
