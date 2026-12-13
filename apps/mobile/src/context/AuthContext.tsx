import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { HabitPillar, HealthPermissions, PillarTargets, UserProfile } from '@getit/shared';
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
  completeOnboarding: (
    selectedPillars: HabitPillar[],
    pillarTargets?: Partial<PillarTargets>
  ) => Promise<UserProfile>;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function getWebRedirectUrl(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    const base = (process.env.EXPO_PUBLIC_BASE_URL ?? '').replace(/\/+$/, '');
    return `${window.location.origin}${base}`;
  }
  return 'getit://';
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [passwordRecoveryMode, setPasswordRecoveryMode] = useState(false);
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);

  const loadSessionProfile = async (accessToken: string | null, userId: string | null) => {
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
    } catch {
      if (mountedRef.current && seq === loadSeqRef.current) {
        setToken(null);
        setUser(null);
      }
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    let active = true;
    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        if (!active) return;
        const session = data.session;
        await loadSessionProfile(session?.access_token ?? null, session?.user?.id ?? null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' && mountedRef.current) {
        setPasswordRecoveryMode(true);
      }
      loadSessionProfile(session?.access_token ?? null, session?.user?.id ?? null);
    });

    return () => {
      active = false;
      mountedRef.current = false;
      sub.subscription.unsubscribe();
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
    setToken(data.session.access_token);
    const profile = await api.getProfile(data.user.id);
    setUser(profile);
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
    setToken(data.session.access_token);
    const profile = await api.getProfile(data.user.id);
    setUser(profile);
    return { needsEmailConfirmation: false, user: profile };
  };

  const resendVerification = async (email: string) => {
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: email.trim().toLowerCase(),
    });
    if (error) throw new Error(error.message);
  };

  const requestPasswordReset = async (email: string) => {
    const base = getWebRedirectUrl();
    const redirectTo = base.startsWith('http') ? base : 'getit://reset-password';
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

  const refreshUser = async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) return;
    const profile = await api.getProfile(data.user.id);
    setUser(profile);
  };

  const logout = async () => {
    loadSeqRef.current++;
    await supabase.auth.signOut();
    setPasswordRecoveryMode(false);
    setToken(null);
    setUser(null);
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
