'use client';

import { useSession, useActiveUsers } from '@/hooks/use-session';
import { Onboarding } from '@/components/onboarding';
import { ProximityMap } from '@/components/proximity-map';

export default function Home() {
  const { session, hydrated, goPublic, goPrivate } = useSession();
  const { users, self } = useActiveUsers(session?.id);

  if (!hydrated || !session) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-background">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  if (!session.isPublic) {
    return <Onboarding onGoPublic={goPublic} initialName={session.name} />;
  }

  return (
    <ProximityMap
      users={users}
      self={self}
      sessionId={session.id}
      isPublic={session.isPublic}
      onTogglePublic={(next) => {
        if (next) {
          // Re-toggling public from the map: request a fresh GPS fix so we
          // don't write a null-lat row again (same path as onboarding).
          if (typeof navigator !== 'undefined' && navigator.geolocation) {
            navigator.geolocation.getCurrentPosition(
              (pos) => {
                goPublic(session.name, {
                  lat: pos.coords.latitude,
                  lng: pos.coords.longitude,
                });
              },
              () => {
                // Permission denied or error — go public without coords,
                // watchPosition will fill them in on next fix.
                goPublic(session.name);
              },
              { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
            );
          } else {
            goPublic(session.name);
          }
        } else {
          goPrivate();
        }
      }}
    />
  );
}
