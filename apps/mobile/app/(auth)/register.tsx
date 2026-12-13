import React, { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ALL_PILLARS, HealthPermissions, LEGAL_POLICY_VERSION, PILLAR_LABELS, getErrorMessage, isAtLeast16 } from '@getit/shared';
import { BrandLogo } from '../../src/components/BrandLogo';
import { Button } from '../../src/components/Button';
import { Card } from '../../src/components/Card';
import { LimeBadge } from '../../src/components/LimeBadge';
import { useAuth } from '../../src/context/AuthContext';
import { useLanguage } from '../../src/context/LanguageContext';
import { COLORS } from '../../src/theme/tokens';

export default function RegisterScreen() {
  const router = useRouter();
  const { register, loading, user, token, passwordRecoveryMode } = useAuth();
  const { lang, t } = useLanguage();

  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [gdprConsent, setGdprConsent] = useState(false);
  const [healthDataConsent, setHealthDataConsent] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [permissions, setPermissions] = useState<HealthPermissions>({
    movement: true,
    nutrition: true,
    sleep: true,
    screen_time: true,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dobValid16Plus = isAtLeast16(dateOfBirth);
  const anyHealthEnabled = Object.values(permissions).some(Boolean);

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

  const handleSubmit = async () => {
    setError(null);
    if (!dobValid16Plus) {
      setError(t('ageGateError'));
      return;
    }
    if (!gdprConsent) {
      setError(
        lang === 'de'
          ? 'Bitte stimme der EU-DSGVO-Datenverarbeitung zu.'
          : 'Please accept the EU GDPR data processing consent.'
      );
      return;
    }
    if (anyHealthEnabled && !healthDataConsent) {
      setError(
        lang === 'de'
          ? 'Bitte erteile die gesonderte Einwilligung für Wellness-/Gesundheitsdaten (Art. 9 Abs. 2 lit. a DSGVO) oder deaktiviere die Freigaben.'
          : 'Please grant separate explicit consent for wellness/health data (Art. 9(2)(a) GDPR) or switch off health permissions.'
      );
      return;
    }
    if (!termsAccepted) {
      setError(
        lang === 'de'
          ? 'Bitte akzeptiere die Nutzungsbedingungen (AGB) und den Hinweis „Kein Medizinprodukt“.'
          : 'Please accept the Terms of Use and the Non-Medical Wellness Disclaimer.'
      );
      return;
    }
    if (!email.trim() || password.length < 6) {
      setError(
        lang === 'de'
          ? 'Bitte gib eine gültige E-Mail-Adresse und ein Passwort mit mindestens 6 Zeichen ein.'
          : 'Please enter a valid email and a password of at least 6 characters.'
      );
      return;
    }
    setBusy(true);
    try {
      const result = await register({
        email: email.trim(),
        password,
        displayName: displayName.trim() || 'getit! Member',
        dateOfBirth: dateOfBirth.trim(),
        gdprConsentAccepted: gdprConsent,
        healthDataConsentAccepted: healthDataConsent,
        termsAccepted,
        consentVersion: LEGAL_POLICY_VERSION,
        healthPermissions: permissions,
      });
      if (result.needsEmailConfirmation) {
        router.replace({ pathname: '/(auth)/verify-email', params: { email: email.trim() } });
      } else {
        router.replace('/(auth)/onboarding');
      }
    } catch (e: unknown) {
      setError(
        getErrorMessage(e, lang === 'de' ? 'Registrierung fehlgeschlagen.' : 'Registration failed')
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16, maxWidth: 520, alignSelf: 'center', width: '100%' }}>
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

        <Text style={{ fontSize: 24, fontWeight: '900', color: COLORS.dark }}>{t('createAccount')}</Text>

        <Card style={{ gap: 12 }}>
          <Text style={labelStyle}>{t('displayName')}</Text>
          <TextInput
            value={displayName}
            onChangeText={setDisplayName}
            placeholder={lang === 'de' ? 'z. B. Max Mustermann' : 'e.g. Max Mustermann'}
            style={inputStyle}
          />

          <Text style={labelStyle}>{t('email')}</Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="max@uni-muenchen.de"
            autoCapitalize="none"
            keyboardType="email-address"
            style={inputStyle}
          />

          <Text style={labelStyle}>{t('password')}</Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder={lang === 'de' ? 'Mind. 6 Zeichen' : 'Min. 6 characters'}
            secureTextEntry
            style={inputStyle}
          />
        </Card>

        <Card style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 15, fontWeight: '800', color: COLORS.dark }}>{t('ageGateTitle')}</Text>
            <LimeBadge
              label={
                dobValid16Plus
                  ? '16+ OK'
                  : dateOfBirth.trim().length > 0
                    ? '< 16'
                    : '16+'
              }
              variant={dobValid16Plus ? 'lime' : 'dark'}
            />
          </View>
          <Text style={{ fontSize: 12, color: COLORS.textSecondary }}>{t('ageGateHint')}</Text>
          <Text style={labelStyle}>{t('dateOfBirth')}</Text>
          <TextInput
            value={dateOfBirth}
            onChangeText={setDateOfBirth}
            placeholder={lang === 'de' ? 'JJJJ-MM-TT' : 'YYYY-MM-DD'}
            style={inputStyle}
          />
          {!dobValid16Plus && dateOfBirth.trim().length > 0 && (
            <Text style={{ fontSize: 12, color: COLORS.danger, fontWeight: '700' }}>
              {t('ageGateError')}
            </Text>
          )}
        </Card>

        <Card style={{ gap: 10 }}>
          <Text style={{ fontSize: 15, fontWeight: '800', color: COLORS.dark }}>
            {t('healthPermissionsTitle')}
          </Text>
          {ALL_PILLARS.map((p) => (
            <View
              key={p}
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4 }}
            >
              <Text style={{ fontSize: 14, fontWeight: '600', color: COLORS.dark }}>
                {PILLAR_LABELS[lang][p].title}
              </Text>
              <Switch
                value={permissions[p]}
                onValueChange={(val) => setPermissions((prev) => ({ ...prev, [p]: val }))}
                trackColor={{ false: '#D1D5DB', true: COLORS.lime }}
                thumbColor={COLORS.dark}
              />
            </View>
          ))}

          <Pressable
            onPress={() => setGdprConsent((v) => !v)}
            style={{
              flexDirection: 'row',
              alignItems: 'flex-start',
              gap: 10,
              marginTop: 8,
              backgroundColor: gdprConsent ? '#EEF8DC' : '#F6F7F4',
              padding: 12,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: gdprConsent ? COLORS.lime : COLORS.border,
            }}
          >
            <Ionicons
              name={gdprConsent ? 'checkbox' : 'square-outline'}
              size={22}
              color={COLORS.dark}
            />
            <Text style={{ flex: 1, fontSize: 12, color: COLORS.dark, lineHeight: 18 }}>
              {t('gdprConsentLabel')}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setHealthDataConsent((v) => !v)}
            style={{
              flexDirection: 'row',
              alignItems: 'flex-start',
              gap: 10,
              backgroundColor: healthDataConsent ? '#EEF8DC' : '#F6F7F4',
              padding: 12,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: healthDataConsent ? COLORS.lime : COLORS.border,
            }}
          >
            <Ionicons
              name={healthDataConsent ? 'checkbox' : 'square-outline'}
              size={22}
              color={COLORS.dark}
            />
            <Text style={{ flex: 1, fontSize: 12, color: COLORS.dark, lineHeight: 18 }}>
              {lang === 'de'
                ? 'Ausdrückliche Einwilligung (Art. 9 Abs. 2 lit. a DSGVO): Ich willige in die Verarbeitung meiner gewählten Wellness-/Gewohnheitsdaten (Schritte, Schlaf, Ernährung, Bildschirmzeit) ein. Widerruf jederzeit im Profil möglich.'
                : 'Explicit Consent (Art. 9(2)(a) GDPR): I explicitly consent to processing my selected wellness/habit metrics (steps, sleep, nutrition, screen time). Revocable anytime in Profile.'}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setTermsAccepted((v) => !v)}
            style={{
              flexDirection: 'row',
              alignItems: 'flex-start',
              gap: 10,
              backgroundColor: termsAccepted ? '#EEF8DC' : '#F6F7F4',
              padding: 12,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: termsAccepted ? COLORS.lime : COLORS.border,
            }}
          >
            <Ionicons
              name={termsAccepted ? 'checkbox' : 'square-outline'}
              size={22}
              color={COLORS.dark}
            />
            <Text style={{ flex: 1, fontSize: 12, color: COLORS.dark, lineHeight: 18 }}>
              {lang === 'de'
                ? 'Ich akzeptiere die AGB, die Widerrufsbelehrung und bestätige, dass getit! eine Lifestyle-App und kein Medizinprodukt (EU MDR) ist.'
                : 'I accept the Terms of Use, Withdrawal Notice, and acknowledge that getit! is a lifestyle app and not a medical device (EU MDR).'}
            </Text>
          </Pressable>
        </Card>

        {error && (
          <View style={{ backgroundColor: '#FEE2E2', padding: 12, borderRadius: 14 }}>
            <Text style={{ color: COLORS.danger, fontSize: 13, fontWeight: '700' }}>{error}</Text>
          </View>
        )}

        <Button title={t('createAccount')} onPress={handleSubmit} loading={busy} variant="lime" />

        <Pressable onPress={() => router.push('/legal')} style={{ alignSelf: 'center', paddingVertical: 6 }}>
          <Text style={{ color: COLORS.textSecondary, fontSize: 12, fontWeight: '700', textDecorationLine: 'underline' }}>
            {lang === 'de' ? 'Datenschutzerklärung & Impressum (DSGVO)' : 'Privacy Policy & Impressum (EU GDPR)'}
          </Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const labelStyle = {
  fontSize: 12,
  fontWeight: '700' as const,
  color: '#516056',
};

const inputStyle = {
  backgroundColor: '#F6F7F4',
  borderWidth: 1,
  borderColor: '#E5E9E2',
  borderRadius: 12,
  paddingHorizontal: 14,
  paddingVertical: 11,
  fontSize: 15,
  color: '#111C15',
};
