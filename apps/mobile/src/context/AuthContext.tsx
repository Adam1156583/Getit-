import React, { createContext, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { HabitPillar, HealthPermissions, PillarTargets, UserProfile } from '@getit/shared';
import { api } from '../services/api';

const TOKEN_STORAGE_KEY = 'getit_auth_token';

interface AuthContextValue {
  token: string | null;
  user: UserProfile | null;
  loading: boolean;
  setUser: (user: UserProfile | null) => void;
  login: (email: string, password: string) => Promise<UserProfile>;
  demoLogin: () => Promise<UserProfile>;
  register: (payload: {
    email: string;
    password: string;
    displayName: string;
    dateOfBirth: string;
    gdprConsentAccepted: boolean;
    healthPermissions: HealthPermissions;
  }) => Promise<UserProfile>;
  completeOnboarding: (
    selectedPillars: HabitPillar[],
    pillarTargets?: Partial<PillarTargets>
  ) => Promise<UserProfile>;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const stored = await AsyncStorage.getItem(TOKEN_STORAGE_KEY);
        if (stored) {
          const res = await api.me(stored);
          setToken(stored);
          setUser(res.user);
        }
      } catch {
        await AsyncStorage.removeItem(TOKEN_STORAGE_KEY).catch(() => {});
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const persistSession = async (nextToken: string, nextUser: UserProfile) => {
    await AsyncStorage.setItem(TOKEN_STORAGE_KEY, nextToken);
    setToken(nextToken);
    setUser(nextUser);
  };

  const login = async (email: string, password: string) => {
    const res = await api.login(email, password);
    await persistSession(res.token, res.user);
    return res.user;
  };

  const demoLogin = async () => {
    return login('laura@getit.de', 'getit2026');
  };

  const register = async (payload: {
    email: string;
    password: string;
    displayName: string;
    dateOfBirth: string;
    gdprConsentAccepted: boolean;
    healthPermissions: HealthPermissions;
  }) => {
    const res = await api.register(payload);
    await persistSession(res.token, res.user);
    return res.user;
  };

  const completeOnboarding = async (
    selectedPillars: HabitPillar[],
    pillarTargets?: Partial<PillarTargets>
  ) => {
    if (!token) throw new Error('Not authenticated');
    const res = await api.completeOnboarding(token, selectedPillars, pillarTargets);
    setUser(res.user);
    return res.user;
  };

  const refreshUser = async () => {
    if (!token) return;
    const res = await api.me(token);
    setUser(res.user);
  };

  const logout = async () => {
    await AsyncStorage.removeItem(TOKEN_STORAGE_KEY).catch(() => {});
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
        demoLogin,
        register,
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
