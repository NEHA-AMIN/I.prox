'use client';

import { useSession, useActiveUsers } from '@/hooks/use-session';
import { Onboarding } from '@/components/onboarding';
import { ProximityMap } from '@/components/proximity-map';

export default function Home() {
  const { session, hydrated, goPublic, goPrivate } = useSession();
  const { users, self, refetch, diag, reportGps } = useActiveUsers(session?.id);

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
      sessionName={session.name}
      isPublic={session.isPublic}
      diag={diag}
      onMount={refetch}
      reportGps={reportGps}
      onTogglePublic={(next) => {
        if (next) {
          if (typeof navigator !== 'undefined' && navigator.geolocation) {
            navigator.geolocation.getCurrentPosition(
              (pos) => {
                goPublic(session.name, {
                  lat: pos.coords.latitude,
                  lng: pos.coords.longitude,
                });
              },
              () => { goPublic(session.name); },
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
