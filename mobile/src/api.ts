import { API_URL } from './config';
import { clearSession, saveSession } from './storage';
import type { Session } from './types';

export class ApiError extends Error {
  status: number;
  details?: { path: string; message: string }[];
  constructor(status: number, message: string, details?: { path: string; message: string }[]) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

let session: Session | null = null;
let onSessionLost: (() => void) | null = null;

export function setSession(s: Session | null) {
  session = s;
}
export function getSession() {
  return session;
}
export function setSessionLostHandler(fn: (() => void) | null) {
  onSessionLost = fn;
}

async function rawFetch(method: string, path: string, body?: unknown): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    return await fetch(API_URL + path, {
      method,
      signal: ctrl.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') {
      throw new ApiError(0, 'Hết thời gian chờ máy chủ');
    }
    throw new ApiError(0, 'Không kết nối được máy chủ');
  } finally {
    clearTimeout(timer);
  }
}

async function tryRefresh(): Promise<boolean> {
  if (!session) {
    return false;
  }
  try {
    const res = await rawFetch('POST', '/auth/refresh', { refresh_token: session.refresh_token });
    if (!res.ok) {
      return false;
    }
    const data = (await res.json()) as { access_token: string };
    session = { ...session, access_token: data.access_token };
    await saveSession(session);
    return true;
  } catch {
    return false;
  }
}

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  let res = await rawFetch(method, path, body);
  if (res.status === 401 && session && !path.startsWith('/auth/')) {
    if (await tryRefresh()) {
      res = await rawFetch(method, path, body);
    } else {
      session = null;
      await clearSession();
      onSessionLost?.();
    }
  }
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    // không có body
  }
  if (!res.ok) {
    throw new ApiError(res.status, data?.error ?? `Lỗi ${res.status}`, data?.details);
  }
  return data as T;
}

export const get = <T = unknown>(p: string) => api<T>('GET', p);
export const post = <T = unknown>(p: string, b?: unknown) => api<T>('POST', p, b ?? {});
export const patch = <T = unknown>(p: string, b?: unknown) => api<T>('PATCH', p, b ?? {});
export const del = <T = unknown>(p: string) => api<T>('DELETE', p);

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.details?.length) {
      return `${e.message}: ${e.details.map(d => d.message).join('; ')}`;
    }
    return e.message;
  }
  return (e as Error)?.message ?? 'Có lỗi xảy ra';
}
