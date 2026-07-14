'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase, supabaseConfigured, type ProxUser } from '@/lib/supabase';
import type { DiagState, StepStatus } from '@/components/diagnostics-bar';

const STORAGE_KEY = 'iprox_session';
const STALE_MS = 2 * 60 * 1000; // 2 minutes

export type SessionState = {
  id: string;
  name: string;
  isPublic: boolean;
};

function getSessionId(): string {
  if (typeof window === 'undefined') return '';
  let id = localStorage.getItem(STORAGE_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(STORAGE_KEY, id);
  }
  return id;
}

// ---------------------------------------------------------------------------
// useSession
// ---------------------------------------------------------------------------
export function useSession() {
  const [session, setSession] = useState<SessionState | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const watchIdRef = useRef<number | null>(null);

  // Hydrate from localStorage on mount
  useEffect(() => {
    const id = getSessionId();
    const savedName = localStorage.getItem('iprox_name') || '';
    const savedPublic = localStorage.getItem('iprox_public') === 'true';
    setSession({ id, name: savedName, isPublic: savedPublic });
    setHydrated(true);
  }, []);

  // If the page reloads while already public, restart the GPS watch immediately.
  useEffect(() => {
    if (!hydrated || !session) return;
    if (session.isPublic && watchIdRef.current === null) {
      startWatch(session.id, session.name);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, session?.isPublic, session?.id, session?.name]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation?.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, []);

  const startWatch = useCallback((id: string, name: string) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    if (watchIdRef.current !== null) return;

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        if (supabaseConfigured) {
          supabase.from('prox_users').upsert({
            id,
            name,
            role: 'public',
            lat: latitude,
            lng: longitude,
            last_seen: new Date().toISOString(),
          });
        }
      },
      (err) => {
        console.warn('Geolocation watch error:', err.message);
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );
  }, []);

  const stopWatch = useCallback(() => {
    if (watchIdRef.current !== null) {
      navigator.geolocation?.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  const goPublic = useCallback(
    async (name: string, coords?: { lat: number; lng: number }) => {
      if (!session) return;
      const trimmed = name.trim() || 'Anonymous';
      localStorage.setItem('iprox_name', trimmed);
      localStorage.setItem('iprox_public', 'true');

      if (supabaseConfigured) {
        await supabase.from('prox_users').upsert({
          id: session.id,
          name: trimmed,
          role: 'public',
          lat: coords?.lat ?? null,
          lng: coords?.lng ?? null,
          last_seen: new Date().toISOString(),
        });
      }

      // Set state AFTER the DB write so ProximityMap mounts with the row already written.
      setSession((s) => (s ? { ...s, name: trimmed, isPublic: true } : s));
      startWatch(session.id, trimmed);
    },
    [session, startWatch]
  );

  const goPrivate = useCallback(async () => {
    if (!session) return;
    localStorage.setItem('iprox_public', 'false');
    setSession((s) => (s ? { ...s, isPublic: false } : s));
    stopWatch();
    if (supabaseConfigured) {
      await supabase.from('prox_users').upsert({
        id: session.id,
        name: session.name,
        role: 'private',
        last_seen: new Date().toISOString(),
      });
    }
  }, [session, stopWatch]);

  const updateName = useCallback(
    async (name: string) => {
      if (!session) return;
      const trimmed = name.trim() || 'Anonymous';
      localStorage.setItem('iprox_name', trimmed);
      setSession((s) => (s ? { ...s, name: trimmed } : s));
      if (session.isPublic && supabaseConfigured) {
        await supabase.from('prox_users').upsert({
          id: session.id,
          name: trimmed,
          role: 'public',
          last_seen: new Date().toISOString(),
        });
      }
    },
    [session]
  );

  return {
    session,
    hydrated,
    goPublic,
    goPrivate,
    updateName,
    startWatch,
    stopWatch,
  };
}

// ---------------------------------------------------------------------------
// useActiveUsers  — now also returns a DiagState for the diagnostics panel
// ---------------------------------------------------------------------------
export function useActiveUsers(sessionId: string | undefined) {
  const [users, setUsers] = useState<ProxUser[]>([]);
  const [self, setSelf] = useState<ProxUser | null>(null);

  // ── Diagnostics state ──────────────────────────────────────────────────
  const [diag, setDiag] = useState<DiagState>({
    supabaseConfig: supabaseConfigured ? 'ok' : 'error',
    dbFetch: 'pending',
    realtimeSub: 'pending',
    gps: 'pending',
    dbWrite: 'pending',
    selfInDb: 'pending',
  });

  // Helpers to patch individual keys without clobbering everything else
  const patchDiag = useCallback((patch: Partial<DiagState>) => {
    setDiag((prev) => ({ ...prev, ...patch }));
  }, []);

  // GPS status is updated by ProximityMap via a callback we expose.
  // Keeping it here means page.tsx only needs to thread one diag object.
  const reportGps = useCallback(
    (status: StepStatus, coords?: { lat: number; lng: number }, error?: string) => {
      patchDiag({ gps: status, gpsCoords: coords, gpsError: error });
    },
    [patchDiag]
  );

  const refetch = useCallback(async () => {
    if (!sessionId || !supabaseConfigured) return;
    const { data, error } = await supabase
      .from('prox_users')
      .select('*')
      .order('last_seen', { ascending: false });

    if (error) {
      patchDiag({ dbFetch: 'error', dbFetchError: error.message });
      return;
    }
    if (!data) return;

    const now = Date.now();
    const records = data as ProxUser[];
    const isActive = (u: ProxUser) =>
      now - new Date(u.last_seen).getTime() < STALE_MS && u.role === 'public';

    const selfRecord = records.find((u) => u.id === sessionId);
    const selfActive = selfRecord && isActive(selfRecord);
    setSelf(selfActive ? selfRecord : null);
    setUsers(records.filter((u) => u.id !== sessionId && isActive(u)));

    patchDiag({
      dbFetch: 'ok',
      selfInDb: selfActive ? 'ok' : 'warn',
    });
  }, [sessionId, patchDiag]);

  useEffect(() => {
    if (!sessionId || !supabaseConfigured) {
      if (!supabaseConfigured) {
        patchDiag({
          supabaseConfig: 'error',
          dbFetch: 'error',
          dbFetchError: 'NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY missing',
          realtimeSub: 'error',
          realtimeSubError: 'No Supabase credentials',
          dbWrite: 'error',
          dbWriteError: 'No Supabase credentials',
          selfInDb: 'error',
        });
      }
      return;
    }

    let cancelled = false;

    const isActive = (u: ProxUser) =>
      Date.now() - new Date(u.last_seen).getTime() < STALE_MS && u.role === 'public';

    const fetchInitial = async () => {
      patchDiag({ dbFetch: 'pending' });
      const { data, error } = await supabase
        .from('prox_users')
        .select('*')
        .order('last_seen', { ascending: false });

      if (cancelled) return;

      if (error) {
        patchDiag({ dbFetch: 'error', dbFetchError: error.message });
        return;
      }
      if (!data) return;

      const records = data as ProxUser[];
      const selfRecord = records.find((u) => u.id === sessionId);
      const selfActive = selfRecord && isActive(selfRecord);

      if (selfActive) setSelf(selfRecord);
      setUsers(records.filter((u) => u.id !== sessionId && isActive(u)));

      patchDiag({
        dbFetch: 'ok',
        selfInDb: selfActive ? 'ok' : 'warn',
      });
    };

    fetchInitial();

    // Realtime subscription
    patchDiag({ realtimeSub: 'pending' });

    const channel = supabase
      .channel(`prox_users_${sessionId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'prox_users' },
        (payload) => {
          const now = Date.now();
          // Mark realtime as healthy each time an event arrives
          patchDiag({ realtimeSub: 'ok', lastRealtimeEvent: new Date().toISOString() });

          if (payload.eventType === 'DELETE') {
            const oldUser = payload.old as Partial<ProxUser>;
            if (oldUser.id) {
              setUsers((prev) => prev.filter((u) => u.id !== oldUser.id));
              setSelf((prev) => (prev?.id === oldUser.id ? null : prev));
            }
            return;
          }

          const user = payload.new as ProxUser;
          const stale = now - new Date(user.last_seen).getTime() > STALE_MS;

          if (user.id === sessionId) {
            const active = !stale && user.role === 'public';
            setSelf(active ? user : null);
            patchDiag({ selfInDb: active ? 'ok' : 'warn' });
          } else {
            setUsers((prev) => {
              const without = prev.filter((u) => u.id !== user.id);
              if (!stale && user.role === 'public') return [...without, user];
              return without;
            });
          }
        }
      )
      .subscribe((status, err) => {
        if (status === 'SUBSCRIBED') {
          patchDiag({ realtimeSub: 'ok' });
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          patchDiag({
            realtimeSub: 'error',
            realtimeSubError: err?.message ?? `Channel ${status.toLowerCase()}`,
          });
        }
      });

    // Periodic stale-user cleanup
    const interval = setInterval(async () => {
      const now = Date.now();
      setUsers((prev) =>
        prev.filter((u) => now - new Date(u.last_seen).getTime() < STALE_MS)
      );
      setSelf((prev) =>
        prev && now - new Date(prev.last_seen).getTime() < STALE_MS ? prev : null
      );
      const oldCutoff = new Date(now - 5 * 60 * 1000).toISOString();
      await supabase.from('prox_users').delete().lt('last_seen', oldCutoff);
    }, 30_000);

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
      clearInterval(interval);
    };
  }, [sessionId, patchDiag]);

  return { users, self, refetch, diag, reportGps };
}
