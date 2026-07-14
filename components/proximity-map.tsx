'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { type ProxUser } from '@/lib/supabase';
import { BottomSheet } from '@/components/bottom-sheet';
import { ChatModal } from '@/components/chat-modal';
import { DiagnosticsBar, type DiagState, type StepStatus } from '@/components/diagnostics-bar';
import { Crosshair, Eye, EyeOff, Users } from 'lucide-react';

type ProximityMapProps = {
  users: ProxUser[];
  self: ProxUser | null;
  sessionId: string;
  sessionName: string;
  isPublic: boolean;
  diag: DiagState;
  onMount: () => void;
  onTogglePublic: (next: boolean) => void;
  reportGps: (status: StepStatus, coords?: { lat: number; lng: number }, error?: string) => void;
};

type PinPos = { x: number; y: number };
type LiveCoords = { lat: number; lng: number } | null;

const EARTH_RADIUS_M = 6371000;

// The radar viewport represents this many real-world meters across its radius.
// 30 m ≈ Bluetooth range — friends in the same room always appear spread out.
const RADAR_RANGE_M = 30;

function haversine(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return EARTH_RADIUS_M * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Simple angle from self → friend using raw lat/lng diff (correct for room-scale).
// atan2(Δlng, Δlat) gives clockwise-from-north bearing, same as Haversine bearing
// but avoids floating-point collapse when the numbers are nearly identical.
function roomBearing(lat1: number, lng1: number, lat2: number, lng2: number): number {
  return Math.atan2(lng2 - lng1, lat2 - lat1);
}

// Deterministic per-user scatter used when GPS reports < 1 m separation
// (identical indoor coordinates). Hash the user's ID into a stable angle so
// the pin stays in the same place across re-renders instead of jumping.
function jitterOffset(userId: string, radiusPx: number): { x: number; y: number } {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) {
    hash = userId.charCodeAt(i) + ((hash << 5) - hash);
  }
  // Spread evenly around the ring at ~60 % of the radar radius so pins are
  // clearly visible but not pushed to the edge.
  const angle = (Math.abs(hash) % 628) / 100; // 0 – 2π
  const r = radiusPx * 0.6;
  return { x: Math.sin(angle) * r, y: -Math.cos(angle) * r };
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

function colorFromString(str: string): string {
  const palette = [
    'hsl(165, 85%, 45%)',
    'hsl(190, 90%, 50%)',
    'hsl(30, 80%, 55%)',
    'hsl(340, 75%, 55%)',
    'hsl(280, 65%, 60%)',
    'hsl(120, 60%, 50%)',
    'hsl(200, 80%, 55%)',
    'hsl(45, 85%, 50%)',
  ];
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  return palette[Math.abs(hash) % palette.length];
}

export function ProximityMap({
  users,
  self,
  sessionId,
  sessionName,
  isPublic,
  diag,
  onMount,
  onTogglePublic,
  reportGps,
}: ProximityMapProps) {
  const [containerSize, setContainerSize] = useState({ w: 0, h: 0 });
  const [pinPositions, setPinPositions] = useState<Record<string, PinPos>>({});
  const [selectedUser, setSelectedUser] = useState<ProxUser | null>(null);
  const [chatUser, setChatUser] = useState<ProxUser | null>(null);
  const [liveCoords, setLiveCoords] = useState<LiveCoords>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const watchIdRef = useRef<number | null>(null);
  const onMountRef = useRef(onMount);
  onMountRef.current = onMount;
  const reportGpsRef = useRef(reportGps);
  reportGpsRef.current = reportGps;

  // On mount: trigger DB refetch and start a local GPS watch.
  // reportGps is called at each step so the diagnostics bar shows live status.
  useEffect(() => {
    onMountRef.current();

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reportGpsRef.current('error', undefined, 'Geolocation API not available in this browser');
      return;
    }

    // Mark as pending immediately so the bar shows "acquiring…"
    reportGpsRef.current('pending');

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setLiveCoords(coords);
        reportGpsRef.current('ok', coords);
      },
      (err) => {
        const msg =
          err.code === err.PERMISSION_DENIED
            ? 'Location permission denied'
            : err.code === err.POSITION_UNAVAILABLE
            ? 'Position unavailable — check signal'
            : err.code === err.TIMEOUT
            ? 'GPS timed out — retrying'
            : err.message;
        reportGpsRef.current('error', undefined, msg);
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );

    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation?.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Track container size
  useEffect(() => {
    if (!containerRef.current) return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      setContainerSize({ w: entry.contentRect.width, h: entry.contentRect.height });
    });
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []);

  // Compute pin positions — fixed 30 m viewport so room-scale separation is always visible.
  useEffect(() => {
    if (containerSize.w === 0 || containerSize.h === 0) return;
    const refLat = liveCoords?.lat ?? self?.lat ?? null;
    const refLng = liveCoords?.lng ?? self?.lng ?? null;
    if (refLat == null || refLng == null) return;

    const cx = containerSize.w / 2;
    const cy = containerSize.h / 2;

    // Radar visual radius in pixels (70 % of the shorter screen dimension).
    const radarPx = Math.min(containerSize.w, containerSize.h) * 0.35;

    // Fixed scale: RADAR_RANGE_M real metres maps to radarPx pixels.
    // This means a friend 2 m away lands ~(2/30)*radarPx pixels from centre —
    // clearly visible even on a 375 px wide phone (≈ 8 px per metre).
    const pxPerMetre = radarPx / RADAR_RANGE_M;

    const positions: Record<string, PinPos> = {};
    positions[sessionId] = { x: cx, y: cy };

    users.forEach((u) => {
      if (u.id === sessionId || u.lat == null || u.lng == null) return;

      const distM = haversine(refLat, refLng, u.lat, u.lng);

      let dx: number;
      let dy: number;

      if (distM < 1) {
        // GPS is reporting < 1 m separation (identical indoor coordinates).
        // Use a deterministic jitter so each friend appears at a stable,
        // unique position instead of collapsing onto the centre dot.
        const jitter = jitterOffset(u.id, radarPx);
        dx = jitter.x;
        dy = jitter.y;
      } else {
        // Normal path: Haversine distance + atan2 bearing.
        // Cap at the radar edge so nobody flies off-screen.
        const distPx = Math.min(distM * pxPerMetre, radarPx);
        const angle = roomBearing(refLat, refLng, u.lat, u.lng);
        dx = Math.sin(angle) * distPx;
        dy = -Math.cos(angle) * distPx;
      }

      positions[u.id] = { x: cx + dx, y: cy + dy };
    });

    setPinPositions(positions);
  }, [users, self, liveCoords, containerSize, sessionId]);

  const handlePinTap = useCallback((user: ProxUser) => setSelectedUser(user), []);
  const handlePinLongPress = useCallback((user: ProxUser) => setChatUser(user), []);
  const recenter = useCallback(() => { if (navigator.vibrate) navigator.vibrate(20); }, []);

  const visibleUsers = users.filter(
    (u) => u.id !== sessionId && u.lat != null && u.lng != null
  );

  const radarPx = Math.min(containerSize.w || 0, containerSize.h || 0) * 0.35;

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-background">
      {/* Map canvas background */}
      <div ref={containerRef} className="absolute inset-0">
        <MapBackground radarPx={radarPx} />
      </div>

      {/* Pins layer */}
      {Object.entries(pinPositions).map(([id, pos]) => {
        const isSelf = id === sessionId;
        const user = isSelf
          ? (self ?? {
              id: sessionId,
              name: sessionName,
              role: 'public',
              lat: liveCoords?.lat ?? null,
              lng: liveCoords?.lng ?? null,
              last_seen: new Date().toISOString(),
            })
          : users.find((u) => u.id === id);
        if (!user) return null;
        return (
          <Pin
            key={id}
            x={pos.x}
            y={pos.y}
            name={user.name}
            isSelf={isSelf}
            color={isSelf ? 'hsl(165, 85%, 45%)' : colorFromString(user.name + user.id)}
            onTap={() => handlePinTap(user)}
            onLongPress={() => handlePinLongPress(user)}
          />
        );
      })}

      {/* Top bar */}
      <div className="absolute top-0 left-0 right-0 z-30 safe-top safe-left safe-right">
        <div className="flex items-center justify-between px-4 pt-3 pb-2">
          <div className="flex items-center gap-2 rounded-full border border-border/50 bg-card/70 px-3 py-1.5 backdrop-blur-xl">
            <div className="relative">
              <div className="h-2 w-2 rounded-full bg-primary" />
              <div className="absolute inset-0 h-2 w-2 rounded-full bg-primary pulse-ring" />
            </div>
            <span className="text-xs font-semibold text-foreground">i.prox</span>
            <span className="text-xs text-muted-foreground">
              · {visibleUsers.length + 1} live
            </span>
          </div>

          <button
            onClick={() => onTogglePublic(!isPublic)}
            className="flex items-center gap-1.5 rounded-full border border-border/50 bg-card/70 px-3 py-1.5 backdrop-blur-xl transition-colors active:scale-95"
          >
            {isPublic ? (
              <>
                <Eye className="h-3.5 w-3.5 text-primary" />
                <span className="text-xs font-medium text-primary">Public</span>
              </>
            ) : (
              <>
                <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />
                <span className="text-xs font-medium text-muted-foreground">Private</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Diagnostics bar — collapsible, shows every backend step */}
      <DiagnosticsBar diag={diag} />

      {/* Recenter button */}
      <button
        onClick={recenter}
        className="absolute bottom-24 right-4 z-30 flex h-11 w-11 items-center justify-center rounded-full border border-border/50 bg-card/80 backdrop-blur-xl shadow-lg active:scale-90 transition-transform"
      >
        <Crosshair className="h-5 w-5 text-primary" />
      </button>

      {/* Bottom info bar */}
      <div className="absolute bottom-0 left-0 right-0 z-20 safe-bottom safe-left safe-right">
        <div className="px-4 pb-3 pt-2">
          <div className="flex items-center justify-center gap-2 rounded-full border border-border/50 bg-card/70 px-4 py-2 backdrop-blur-xl">
            <Users className="h-3.5 w-3.5 text-muted-foreground" />
            <span className="text-xs text-muted-foreground">
              {isPublic ? "You're visible to others" : "You're hidden — go public to be seen"}
            </span>
          </div>
        </div>
      </div>

      <BottomSheet
        user={selectedUser}
        isSelf={selectedUser?.id === sessionId}
        onClose={() => setSelectedUser(null)}
        onMessage={(u) => { setSelectedUser(null); setChatUser(u); }}
      />
      <ChatModal
        user={chatUser}
        sessionId={sessionId}
        onClose={() => setChatUser(null)}
      />
    </div>
  );
}

// Ring labels correspond to the fixed 30 m radar viewport.
// radarPx = 35 % of min(w, h). On a 390 px wide phone that's ~136 px.
// Rings at 25 %, 50 %, 75 %, 100 % of radarPx → 7.5 m, 15 m, 22.5 m, 30 m.
const RING_FRACTIONS = [0.25, 0.5, 0.75, 1.0] as const;

function MapBackground({ radarPx }: { radarPx: number }) {
  return (
    <div className="absolute inset-0">
      <div className="absolute inset-0 bg-gradient-to-b from-background via-background to-secondary/30" />
      <div
        className="absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage: `
            linear-gradient(hsl(165 85% 45%) 1px, transparent 1px),
            linear-gradient(90deg, hsl(165 85% 45%) 1px, transparent 1px)
          `,
          backgroundSize: '40px 40px',
        }}
      />
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
        {RING_FRACTIONS.map((frac, i) => {
          const size = radarPx > 0 ? radarPx * 2 * frac : [60, 120, 200, 300][i];
          const isOuter = frac === 1.0;
          return (
            <div key={frac} className="absolute" style={{ width: size, height: size, left: -size / 2, top: -size / 2 }}>
              <div
                className="absolute inset-0 rounded-full border border-primary/10"
                style={{ opacity: 0.4 + frac * 0.3 }}
              />
              {isOuter && radarPx > 0 && (
                <span
                  className="absolute text-[9px] font-medium text-primary/40 select-none"
                  style={{ top: '50%', right: -24, transform: 'translateY(-50%)' }}
                >
                  30m
                </span>
              )}
            </div>
          );
        })}
        <div className="absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2">
          <div className="absolute inset-0 rounded-full bg-primary/40 pulse-ring" />
          <div className="absolute inset-0 rounded-full bg-primary/60" />
        </div>
      </div>
    </div>
  );
}

function Pin({
  x, y, name, isSelf, color, onTap, onLongPress,
}: {
  x: number; y: number; name: string; isSelf: boolean;
  color: string; onTap: () => void; onLongPress: () => void;
}) {
  const pressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressedRef = useRef(false);
  const initials = getInitials(name);

  const handleStart = () => {
    longPressedRef.current = false;
    pressTimerRef.current = setTimeout(() => {
      longPressedRef.current = true;
      onLongPress();
      if (navigator.vibrate) navigator.vibrate(50);
    }, 500);
  };

  const handleEnd = () => {
    if (pressTimerRef.current) { clearTimeout(pressTimerRef.current); pressTimerRef.current = null; }
    if (!longPressedRef.current) onTap();
  };

  const handleMove = () => {
    if (pressTimerRef.current) { clearTimeout(pressTimerRef.current); pressTimerRef.current = null; }
  };

  return (
    <div
      className="absolute z-20"
      style={{
        left: x, top: y,
        transform: 'translate(-50%, -50%)',
        transition: 'left 0.8s cubic-bezier(0.25, 1, 0.5, 1), top 0.8s cubic-bezier(0.25, 1, 0.5, 1)',
      }}
      onTouchStart={handleStart}
      onTouchEnd={handleEnd}
      onTouchMove={handleMove}
      onMouseDown={handleStart}
      onMouseUp={handleEnd}
      onMouseLeave={handleMove}
    >
      <div className="flex flex-col items-center gap-1 animate-pin-drop">
        {isSelf && (
          <div
            className="absolute top-5 h-10 w-10 rounded-full pulse-ring"
            style={{ backgroundColor: color, opacity: 0.3 }}
          />
        )}
        <div
          className="relative flex h-10 w-10 items-center justify-center rounded-full border-2 shadow-lg"
          style={{
            backgroundColor: color,
            borderColor: isSelf ? 'hsl(165, 85%, 60%)' : 'rgba(255,255,255,0.3)',
            boxShadow: isSelf
              ? `0 0 0 3px ${color}40, 0 4px 12px rgba(0,0,0,0.4)`
              : '0 4px 12px rgba(0,0,0,0.3)',
          }}
        >
          <span className="text-xs font-bold text-white">{initials}</span>
        </div>
        <div className="rounded-full border border-border/50 bg-card/90 px-2 py-0.5 backdrop-blur-md">
          <span className="text-[10px] font-medium text-foreground whitespace-nowrap">
            {isSelf ? `You (${name})` : name}
          </span>
        </div>
      </div>
    </div>
  );
}
