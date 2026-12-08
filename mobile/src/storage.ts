import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from './types';

// BASELINE: lưu phiên đăng nhập bằng AsyncStorage (không mã hóa).
// Giai đoạn 6 sẽ thay bằng Android Keystore (react-native-keychain).
const KEY = 'musicbox.session';

export async function saveSession(s: Session): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(s));
}

export async function loadSession(): Promise<Session | null> {
  const v = await AsyncStorage.getItem(KEY);
  if (!v) {
    return null;
  }
  try {
    return JSON.parse(v) as Session;
  } catch {
    return null;
  }
}

export async function clearSession(): Promise<void> {
  await AsyncStorage.removeItem(KEY);
}
