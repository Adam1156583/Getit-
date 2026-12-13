import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { createClient } from '@supabase/supabase-js';
import { Database } from '@getit/shared';

const SUPABASE_URL =
  process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() || 'https://zhfxoktchfrbjszkkngq.supabase.co';
const SUPABASE_PUBLISHABLE_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
  'sb_publishable_ZukYmaz7Q9CZ_WTrsxYzrw_nqCJWcAb';

const CHUNK_SIZE = 900;
const webMemoryFallback = new Map<string, string>();

async function readChunkedNative(key: string): Promise<string | null> {
  try {
    const countRaw = await SecureStore.getItemAsync(`${key}__chunks`);
    if (countRaw !== null) {
      const count = Number.parseInt(countRaw, 10);
      if (!Number.isFinite(count) || count <= 0) {
        return AsyncStorage.getItem(key);
      }
      const parts: string[] = [];
      for (let i = 0; i < count; i++) {
        const part = await SecureStore.getItemAsync(`${key}__chunk_${i}`);
        if (part === null) {
          return AsyncStorage.getItem(key);
        }
        parts.push(part);
      }
      return parts.join('');
    }
    const single = await SecureStore.getItemAsync(key);
    if (single !== null) return single;
  } catch {
    // Fall back to AsyncStorage if SecureStore is unavailable
  }
  try {
    return await AsyncStorage.getItem(key);
  } catch {
    return null;
  }
}

async function writeChunkedNative(key: string, value: string): Promise<void> {
  let prevCount = 0;
  try {
    const prevCountRaw = await SecureStore.getItemAsync(`${key}__chunks`);
    prevCount = prevCountRaw ? Number.parseInt(prevCountRaw, 10) || 0 : 0;

    if (value.length <= CHUNK_SIZE) {
      await SecureStore.setItemAsync(key, value);
      await SecureStore.deleteItemAsync(`${key}__chunks`).catch(() => {});
      for (let i = 0; i < prevCount; i++) {
        await SecureStore.deleteItemAsync(`${key}__chunk_${i}`).catch(() => {});
      }
    } else {
      const totalChunks = Math.ceil(value.length / CHUNK_SIZE);
      for (let i = 0; i < totalChunks; i++) {
        await SecureStore.setItemAsync(
          `${key}__chunk_${i}`,
          value.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE)
        );
      }
      await SecureStore.setItemAsync(`${key}__chunks`, String(totalChunks));
      await SecureStore.deleteItemAsync(key).catch(() => {});
      for (let i = totalChunks; i < prevCount; i++) {
        await SecureStore.deleteItemAsync(`${key}__chunk_${i}`).catch(() => {});
      }
    }
    await AsyncStorage.removeItem(key).catch(() => {});
  } catch {
    const maxChunksToClear = Math.max(prevCount, Math.ceil(value.length / CHUNK_SIZE));
    await SecureStore.deleteItemAsync(`${key}__chunks`).catch(() => {});
    await SecureStore.deleteItemAsync(key).catch(() => {});
    for (let i = 0; i < maxChunksToClear; i++) {
      await SecureStore.deleteItemAsync(`${key}__chunk_${i}`).catch(() => {});
    }
    await AsyncStorage.setItem(key, value).catch(() => {});
  }
}

async function removeChunkedNative(key: string): Promise<void> {
  try {
    const prevCountRaw = await SecureStore.getItemAsync(`${key}__chunks`);
    const prevCount = prevCountRaw ? Number.parseInt(prevCountRaw, 10) || 0 : 0;
    await SecureStore.deleteItemAsync(`${key}__chunks`).catch(() => {});
    await SecureStore.deleteItemAsync(key).catch(() => {});
    for (let i = 0; i < prevCount; i++) {
      await SecureStore.deleteItemAsync(`${key}__chunk_${i}`).catch(() => {});
    }
  } catch {
    // ignore SecureStore errors
  }
  await AsyncStorage.removeItem(key).catch(() => {});
}

const crossPlatformStorage = {
  getItem: async (key: string): Promise<string | null> => {
    if (Platform.OS === 'web') {
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          return window.localStorage.getItem(key);
        }
      } catch {
        // Safari private mode / restricted WebView fallback
      }
      return webMemoryFallback.get(key) ?? null;
    }
    return readChunkedNative(key);
  },
  setItem: async (key: string, value: string): Promise<void> => {
    if (Platform.OS === 'web') {
      webMemoryFallback.set(key, value);
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.setItem(key, value);
        }
      } catch {
        // Ignore SecurityError / QuotaExceededError
      }
      return;
    }
    await writeChunkedNative(key, value);
  },
  removeItem: async (key: string): Promise<void> => {
    if (Platform.OS === 'web') {
      webMemoryFallback.delete(key);
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.removeItem(key);
        }
      } catch {
        // Ignore SecurityError
      }
      return;
    }
    await removeChunkedNative(key);
  },
};

export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    storage: crossPlatformStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: Platform.OS === 'web',
  },
});
