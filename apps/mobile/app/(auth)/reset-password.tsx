import React, { useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { getErrorMessage } from '@getit/shared';
import { BrandLogo } from '../../src/components/BrandLogo';
import { Button } from '../../src/components/Button';
import { Card } from '../../src/components/Card';
import { useAuth } from '../../src/context/AuthContext';
import { useLanguage } from '../../src/context/LanguageContext';
import { COLORS } from '../../src/theme/tokens';

export default function ResetPasswordScreen() {
  const router = useRouter();
  const { loading, token, user, updatePassword, clearPasswordRecoveryMode } = useAuth();
  const { lang } = useLanguage();
  const isDe = lang === 'de';

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const handleSave = async () => {
    setError(null);
    if (password.length < 6) {
      setError(
        isDe
          ? 'Das Passwort muss mindestens 6 Zeichen lang sein.'
          : 'Password must be at least 6 characters.'
      );
      return;
    }
    if (password !== confirm) {
      setError(
        isDe ? 'Die Passwörter stimmen nicht überein.' : 'Passwords do not match.'
      );
      return;
    }
    setBusy(true);
    try {
      await updatePassword(password);
      setDone(true);
    } catch (e: unknown) {
      setError(
        getErrorMessage(
          e,
          isDe ? 'Passwort konnte nicht gespeichert werden.' : 'Unable to update password'
        )
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <ScrollView
        contentContainerStyle={{
          padding: 20,
          gap: 16,
          maxWidth: 520,
          alignSelf: 'center',
          width: '100%',
        }}
      >
        <BrandLogo size="md" />
        <Card style={{ gap: 12 }}>
          <Text style={{ fontSize: 22, fontWeight: '900', color: COLORS.dark }}>
            {isDe ? 'Neues Passwort festlegen' : 'Set New Password'}
          </Text>
          {loading && !done ? (
            <View style={{ paddingVertical: 20, alignItems: 'center' }}>
              <ActivityIndicator size="large" color={COLORS.lime} />
            </View>
          ) : !token && !done ? (
            <>
              <Text style={{ fontSize: 13, color: COLORS.textSecondary, lineHeight: 19 }}>
                {isDe
                  ? 'Keine aktive Wiederherstellungs-Sitzung gefunden. Bitte öffne diese Seite über den Link in deiner Reset-E-Mail.'
                  : 'No active password recovery session found. Please open the reset link from your email inbox.'}
              </Text>
              <Button
                title={isDe ? 'Zur Anmeldung' : 'Back to Sign In'}
                onPress={() => {
                  clearPasswordRecoveryMode();
                  router.replace('/(auth)/welcome');
                }}
                variant="dark"
              />
            </>
          ) : done ? (
            <>
              <Text style={{ fontSize: 14, color: COLORS.success, fontWeight: '700' }}>
                {isDe ? 'Passwort erfolgreich aktualisiert!' : 'Password updated successfully!'}
              </Text>
              <Button
                title={isDe ? 'Weiter zu getit!' : 'Continue to getit!'}
                onPress={() =>
                  router.replace(
                    user?.onboardingCompleted
                      ? '/(tabs)'
                      : user
                        ? '/(auth)/onboarding'
                        : '/(auth)/welcome'
                  )
                }
                variant="lime"
              />
            </>
          ) : (
            <>
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder={isDe ? 'Neues Passwort (min. 6 Zeichen)' : 'New password (min. 6 chars)'}
                secureTextEntry
                style={inputStyle}
              />
              <TextInput
                value={confirm}
                onChangeText={setConfirm}
                placeholder={isDe ? 'Neues Passwort bestätigen' : 'Confirm new password'}
                secureTextEntry
                style={inputStyle}
              />
              {error && (
                <View style={{ backgroundColor: '#FEE2E2', padding: 10, borderRadius: 12 }}>
                  <Text style={{ color: COLORS.danger, fontSize: 13, fontWeight: '700' }}>{error}</Text>
                </View>
              )}
              <Button
                title={isDe ? 'Passwort speichern' : 'Save Password'}
                onPress={handleSave}
                loading={busy}
                variant="lime"
              />
            </>
          )}
        </Card>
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
