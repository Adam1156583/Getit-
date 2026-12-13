import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import * as Linking from 'expo-linking';
import * as Notifications from 'expo-notifications';
import { HabitPillar, HealthPermissions, PillarTargets, UserProfile, getErrorMessage } from '@getit/shared';
import { supabase } from '../lib/supabase';
import { api } from '../services/api';

interface AuthContextValue {
  token: string | null;
  user: UserProfile | null;
  loading: boolean;
  setUser: (user: UserProfile | null) => void;
  login: (email: string, password: string) => Promise<UserProfile>;
  register: (payload: {
    email: string;
    password: string;
    displayName: string;
    dateOfBirth: string;
    gdprConsentAccepted: boolean;
    healthDataConsentAccepted?: boolean;
    termsAccepted?: boolean;
    consentVersion?: string;
    healthPermissions: HealthPermissions;
  }) => Promise<{ needsEmailConfirmation: boolean; user: UserProfile | null }>;
  resendVerification: (email: string) => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  updatePassword: (newPassword: string) => Promise<void>;
  passwordRecoveryMode: boolean;
  clearPasswordRecoveryMode: () => void;
  completeOnboarding: (
    selectedPillars: HabitPillar[],
    pillarTargets?: Partial<PillarTargets>
  ) => Promise<UserProfile>;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function getWebRedirectUrl(): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.origin) {
    const base = (process.env.EXPO_PUBLIC_BASE_URL ?? '').replace(/\/+$/, '');
    return `${window.location.origin}${base}`;
  }
  return 'getit://';
}

function detectWebRecoveryIntent(): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return false;
  const hash = window.location?.hash ?? '';
  const search = window.location?.search ?? '';
  return hash.includes('type=recovery') || search.includes('type=recovery');
}

function parseParamsFromUrl(rawUrl: string): URLSearchParams {
  const merged = new URLSearchParams();
  const qIdx = rawUrl.indexOf('?');
  const hIdx = rawUrl.indexOf('#');
  if (qIdx >= 0) {
    const qEnd = hIdx > qIdx ? hIdx : rawUrl.length;
    new URLSearchParams(rawUrl.slice(qIdx + 1, qEnd)).forEach((v, k) => merged.set(k, v));
  }
  if (hIdx >= 0) {
    new URLSearchParams(rawUrl.slice(hIdx + 1)).forEach((v, k) => merged.set(k, v));
  }
  return merged;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const initialRecoveryIntentRef = useRef(detectWebRecoveryIntent());
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [passwordRecoveryMode, setPasswordRecoveryMode] = useState(
    initialRecoveryIntentRef.current
  );
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);

  const loadSessionProfile = async (
    accessToken: string | null,
    userId: string | null,
    options?: { preserveOnError?: boolean }
  ) => {
    const seq = ++loadSeqRef.current;
    if (!mountedRef.current) return;
    if (!accessToken || !userId) {
      setToken(null);
      setUser(null);
      return;
    }
    try {
      const profile = await api.getProfile(userId);
      if (mountedRef.current && seq === loadSeqRef.current) {
        setToken(accessToken);
        setUser(profile);
      }
    } catch (err) {
      const msg = getErrorMessage(err, '').toLowerCase();
      const isAuthOrMissing =
        msg.includes('not found') ||
        msg.includes('jwt') ||
        msg.includes('unauthorized') ||
        msg.includes('401') ||
        msg.includes('403');
      if (options?.preserveOnError && !isAuthOrMissing) {
        if (mountedRef.current && seq === loadSeqRef.current) {
          setToken(accessToken);
        }
        return;
      }
      if (mountedRef.current && seq === loadSeqRef.current) {
        setToken(null);
        setUser(null);
      }
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    let active = true;

    const handleIncomingUrl = async (url: string | null) => {
      if (!url || !active) return;
      const params = parseParamsFromUrl(url);
      const accessToken = params.get('access_token');
      const refreshToken = params.get('refresh_token');
      const code = params.get('code');
      const isRecovery = params.get('type') === 'recovery' || url.includes('reset-password');

      try {
        if (accessToken && refreshToken) {
          const { data, error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (!error && data.session && isRecovery && mountedRef.current) {
            setPasswordRecoveryMode(true);
          }
        } else if (code) {
          const { data, error } = await supabase.auth.exchangeCodeForSession(code);
          if (!error && data.session && isRecovery && mountedRef.current) {
            setPasswordRecoveryMode(true);
          }
        }
      } catch {
        // Session exchange error will surface via reset screen state
      }
    };

    const init = async () => {
      try {
        if (Platform.OS !== 'web') {
          const initialUrl = await Linking.getInitialURL();
          await handleIncomingUrl(initialUrl);
        }
        const { data } = await supabase.auth.getSession();
        if (!active) return;
        const session = data.session;
        if (mountedRef.current) {
          if (session && initialRecoveryIntentRef.current) {
            setPasswordRecoveryMode(true);
          } else if (!session) {
            setPasswordRecoveryMode(false);
          }
        }
        await loadSessionProfile(session?.access_token ?? null, session?.user?.id ?? null);
      } finally {
        if (active) setLoading(false);
      }
    };

    init();

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') {
        return;
      }
      if (event === 'PASSWORD_RECOVERY' && mountedRef.current) {
        setPasswordRecoveryMode(true);
      }
      if (event === 'SIGNED_OUT') {
        loadSeqRef.current++;
        if (mountedRef.current) {
          setPasswordRecoveryMode(false);
          setToken(null);
          setUser(null);
        }
        return;
      }
      loadSessionProfile(session?.access_token ?? null, session?.user?.id ?? null, {
        preserveOnError: event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED',
      });
    });

    const urlSub =
      Platform.OS !== 'web'
        ? Linking.addEventListener('url', ({ url }) => {
            handleIncomingUrl(url);
          })
        : null;

    return () => {
      active = false;
      mountedRef.current = false;
      sub.subscription.unsubscribe();
      urlSub?.remove();
    };
  }, []);

  const login = async (email: string, password: string): Promise<UserProfile> => {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    if (error || !data.user || !data.session) {
      throw new Error(error?.message ?? 'Invalid email or password.');
    }
    const seq = ++loadSeqRef.current;
    const profile = await api.getProfile(data.user.id);
    if (mountedRef.current && seq === loadSeqRef.current) {
      setToken(data.session.access_token);
      setUser(profile);
    }
    return profile;
  };

  const register = async (payload: {
    email: string;
    password: string;
    displayName: string;
    dateOfBirth: string;
    gdprConsentAccepted: boolean;
    healthDataConsentAccepted?: boolean;
    termsAccepted?: boolean;
    consentVersion?: string;
    healthPermissions: HealthPermissions;
  }): Promise<{ needsEmailConfirmation: boolean; user: UserProfile | null }> => {
    const emailRedirectTo = getWebRedirectUrl();
    const { data, error } = await supabase.auth.signUp({
      email: payload.email.trim().toLowerCase(),
      password: payload.password,
      options: {
        emailRedirectTo,
        data: {
          display_name: payload.displayName.trim(),
          date_of_birth: payload.dateOfBirth.trim(),
          gdpr_consent_accepted: payload.gdprConsentAccepted,
          health_data_consent_accepted: Boolean(payload.healthDataConsentAccepted),
          terms_accepted: Boolean(payload.termsAccepted),
          consent_version: payload.consentVersion ?? '2026-12-v1',
          health_permissions: payload.healthPermissions,
        },
      },
    });
    if (error) {
      throw new Error(error.message);
    }
    if (!data.session || !data.user) {
      return { needsEmailConfirmation: true, user: null };
    }
    const seq = ++loadSeqRef.current;
    const profile = await api.getProfile(data.user.id);
    if (mountedRef.current && seq === loadSeqRef.current) {
      setToken(data.session.access_token);
      setUser(profile);
    }
    return { needsEmailConfirmation: false, user: profile };
  };

  const resendVerification = async (email: string) => {
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: email.trim().toLowerCase(),
      options: {
        emailRedirectTo: getWebRedirectUrl(),
      },
    });
    if (error) throw new Error(error.message);
  };

  const requestPasswordReset = async (email: string) => {
    const base = getWebRedirectUrl().replace(/\/+$/, '');
    const redirectTo = base.startsWith('http') ? `${base}/reset-password` : 'getit://reset-password';
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo,
    });
    if (error) throw new Error(error.message);
  };

  const updatePassword = async (newPassword: string) => {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw new Error(error.message);
    setPasswordRecoveryMode(false);
  };

  const completeOnboarding = async (
    selectedPillars: HabitPillar[],
    pillarTargets?: Partial<PillarTargets>
  ) => {
    const res = await api.completeOnboarding(selectedPillars, pillarTargets);
    setUser(res.user);
    return res.user;
  };

  const clearPasswordRecoveryMode = () => {
    if (mountedRef.current) {
      setPasswordRecoveryMode(false);
    }
  };

  const refreshUser = async () => {
    const seq = ++loadSeqRef.current;
    const { data } = await supabase.auth.getUser();
    if (!data.user || !mountedRef.current || seq !== loadSeqRef.current) return;
    const profile = await api.getProfile(data.user.id);
    if (mountedRef.current && seq === loadSeqRef.current) {
      setUser(profile);
    }
  };

  const logout = async () => {
    loadSeqRef.current++;
    if (Platform.OS !== 'web') {
      await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
    }
    try {
      await supabase.auth.signOut();
    } catch {
      // Clear local session even if signOut request fails offline
    } finally {
      if (mountedRef.current) {
        setPasswordRecoveryMode(false);
        setToken(null);
        setUser(null);
      }
    }
  };

  return (
    <AuthContext.Provider
      value={{
        token,
        user,
        loading,
        setUser,
        login,
        register,
        resendVerification,
        requestPasswordReset,
        updatePassword,
        passwordRecoveryMode,
        clearPasswordRecoveryMode,
        completeOnboarding,
        refreshUser,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
