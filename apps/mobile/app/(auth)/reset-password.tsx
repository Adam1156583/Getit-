import React, { useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { BrandLogo } from '../../src/components/BrandLogo';
import { Button } from '../../src/components/Button';
import { Card } from '../../src/components/Card';
import { useAuth } from '../../src/context/AuthContext';
import { COLORS } from '../../src/theme/tokens';

export default function ResetPasswordScreen() {
  const router = useRouter();
  const { updatePassword } = useAuth();

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const handleSave = async () => {
    setError(null);
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await updatePassword(password);
      setDone(true);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Unable to update password');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16, maxWidth: 520, alignSelf: 'center', width: '100%' }}>
        <BrandLogo size="md" />
        <Card style={{ gap: 12 }}>
          <Text style={{ fontSize: 22, fontWeight: '900', color: COLORS.dark }}>Set New Password</Text>
          {done ? (
            <>
              <Text style={{ fontSize: 14, color: COLORS.success, fontWeight: '700' }}>
                Password updated successfully!
              </Text>
              <Button title="Continue to getit!" onPress={() => router.replace('/(tabs)')} variant="lime" />
            </>
          ) : (
            <>
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="New password (min. 6 chars)"
                secureTextEntry
                style={inputStyle}
              />
              <TextInput
                value={confirm}
                onChangeText={setConfirm}
                placeholder="Confirm new password"
                secureTextEntry
                style={inputStyle}
              />
              {error && (
                <Text style={{ color: COLORS.danger, fontSize: 13, fontWeight: '700' }}>{error}</Text>
              )}
              <Button title="Save Password" onPress={handleSave} loading={busy} variant="lime" />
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
