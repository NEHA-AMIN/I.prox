'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase, supabaseConfigured, type ProxUser } from '@/lib/supabase';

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
    if (watchIdRef.current !== null) return; // already watching

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        // Always write explicit lat/lng — never null.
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
      setSession((s) => (s ? { ...s, name: trimmed, isPublic: true } : s));

      if (supabaseConfigured) {
        // Write the initial row WITH coordinates if we have them — eliminates
        // the race condition where a null-lat row was written before watchPosition
        // resolved its first fix.
        await supabase.from('prox_users').upsert({
          id: session.id,
          name: trimmed,
          role: 'public',
          lat: coords?.lat ?? null,
          lng: coords?.lng ?? null,
          last_seen: new Date().toISOString(),
        });
      }

      // Start continuous GPS watch for ongoing coordinate updates.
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

export function useActiveUsers(sessionId: string | undefined) {
  const [users, setUsers] = useState<ProxUser[]>([]);
  const [self, setSelf] = useState<ProxUser | null>(null);

  useEffect(() => {
    // Don't start the subscription until we have a real session ID.
    // This prevents a stale subscription from mounting with `undefined`
    // and never re-subscribing when the real ID becomes available.
    if (!sessionId || !supabaseConfigured) return;

    let cancelled = false;

    const isActive = (u: ProxUser) =>
      Date.now() - new Date(u.last_seen).getTime() < STALE_MS &&
      u.role === 'public';

    const fetchInitial = async () => {
      const { data } = await supabase
        .from('prox_users')
        .select('*')
        .order('last_seen', { ascending: false });
      if (cancelled || !data) return;

      const records = data as ProxUser[];
      // Seed self from the DB snapshot — this is what provides the reference
      // lat/lng for the Haversine projection even before a subscription UPDATE.
      const selfRecord = records.find((u) => u.id === sessionId);
      if (selfRecord && isActive(selfRecord)) {
        setSelf(selfRecord);
      }
      setUsers(records.filter((u) => u.id !== sessionId && isActive(u)));
    };

    fetchInitial();

    // Subscribe to ALL events (INSERT, UPDATE, DELETE) on prox_users.
    // Supabase requires REPLICA IDENTITY FULL on the table to receive
    // full `old` row data on UPDATE/DELETE — see the migration.
    const channel = supabase
      .channel(`prox_users_${sessionId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'prox_users' },
        (payload) => {
          const now = Date.now();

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
            // Keep self in sync so refLat/refLng for radar projection stays
            // up to date as our own GPS updates come in.
            setSelf(!stale && user.role === 'public' ? user : null);
          } else {
            setUsers((prev) => {
              const without = prev.filter((u) => u.id !== user.id);
              if (!stale && user.role === 'public') {
                return [...without, user];
              }
              return without;
            });
          }
        }
      )
      .subscribe();

    // Periodic stale-user cleanup: purge from local state every 30s,
    // and hard-delete DB rows older than 5 minutes.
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
  }, [sessionId]);  // Re-run only when sessionId changes (undefined → real ID)

  return { users, self };
}
