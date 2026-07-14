'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { type ProxUser } from '@/lib/supabase';
import { BottomSheet } from '@/components/bottom-sheet';
import { ChatModal } from '@/components/chat-modal';
import { MapPin, Crosshair, Eye, EyeOff, Users } from 'lucide-react';

type ProximityMapProps = {
  users: ProxUser[];
  self: ProxUser | null;
  sessionId: string;
  isPublic: boolean;
  onTogglePublic: (next: boolean) => void;
};

type PinPos = {
  x: number;
  y: number;
};

const EARTH_RADIUS_M = 6371000;

function haversine(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return EARTH_RADIUS_M * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Bearing from point 1 to point 2, in radians (0 = north, clockwise).
function bearing(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const φ1 = toRad(lat1);
  const φ2 = toRad(lat2);
  const Δλ = toRad(lng2 - lng1);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x =
    Math.cos(φ1) * Math.sin(φ2) -
    Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return toDeg(Math.atan2(y, x));
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

// Deterministic color from a string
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
  isPublic,
  onTogglePublic,
}: ProximityMapProps) {
  const [containerSize, setContainerSize] = useState({ w: 0, h: 0 });
  const [pinPositions, setPinPositions] = useState<Record<string, PinPos>>({});
  const [selectedUser, setSelectedUser] = useState<ProxUser | null>(null);
  const [chatUser, setChatUser] = useState<ProxUser | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Track container size
  useEffect(() => {
    if (!containerRef.current) return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      setContainerSize({
        w: entry.contentRect.width,
        h: entry.contentRect.height,
      });
    });
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []);

  // Compute pin positions relative to self using Haversine distance + bearing.
  // This accurately projects GPS coordinates onto the radar canvas so that
  // users in the same room appear scattered naturally around the center.
  useEffect(() => {
    if (containerSize.w === 0 || containerSize.h === 0) return;
    // Use null-safe check: lat/lng can be 0 (valid equator coords), so
    // check for null/undefined explicitly rather than falsy.
    if (self == null || self.lat == null || self.lng == null) return;

    const refLat = self.lat;
    const refLng = self.lng;
    const cx = containerSize.w / 2;
    const cy = containerSize.h / 2;

    // First pass: compute Haversine distance + bearing for every other user.
    const projections: { id: string; dist: number; bearingDeg: number }[] = [];
    users.forEach((u) => {
      if (u.id === sessionId) return;
      if (u.lat == null || u.lng == null) return;
      const dist = haversine(refLat, refLng, u.lat, u.lng);
      const bearingDeg = bearing(refLat, refLng, u.lat, u.lng);
      projections.push({ id: u.id, dist, bearingDeg });
    });

    // Auto-scale: find the max distance among visible users. We want the
    // farthest user to sit at ~70% of the canvas radius so everyone is visible.
    // If everyone is very close (room-scale), use a minimum scale so pins
    // don't collapse onto the center dot.
    const maxRadiusPx = Math.min(containerSize.w, containerSize.h) * 0.35;
    const maxDist = Math.max(...projections.map((p) => p.dist), 5); // min 5m
    // pxPerMeter: how many pixels per meter. For a 10m room, this gives
    // enough spread to see people clearly.
    const pxPerMeter = Math.max(maxRadiusPx / maxDist, maxRadiusPx / 50);
    // Clamp so pins don't fly off-screen if someone is very far away.
    const effectivePxPerMeter = Math.min(pxPerMeter, maxRadiusPx / 5);

    const positions: Record<string, PinPos> = {};

    // Self pin at center
    positions[self.id] = { x: cx, y: cy };

    projections.forEach(({ id, dist, bearingDeg }) => {
      // Convert bearing to screen angle: 0° = north = up (negative y).
      // Screen x = sin(bearing) * distPx, y = -cos(bearing) * distPx.
      const distPx = Math.min(dist * effectivePxPerMeter, maxRadiusPx);
      const bearingRad = (bearingDeg * Math.PI) / 180;
      const x = cx + Math.sin(bearingRad) * distPx;
      const y = cy - Math.cos(bearingRad) * distPx;
      positions[id] = { x, y };
    });

    setPinPositions(positions);
  }, [users, self, containerSize, sessionId]);

  const handlePinTap = useCallback((user: ProxUser) => {
    setSelectedUser(user);
  }, []);

  const handlePinLongPress = useCallback((user: ProxUser) => {
    setChatUser(user);
  }, []);

  const recenter = useCallback(() => {
    // The radar is always centered on self, so this is a visual pulse
    // to confirm the user's position is active.
    if (navigator.vibrate) navigator.vibrate(20);
  }, []);

  const visibleUsers = users.filter(
    (u) => u.id !== sessionId && u.lat != null && u.lng != null
  );

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-background">
      {/* Map canvas background */}
      <div
        ref={containerRef}
        className="absolute inset-0"
      >
        <MapBackground />
      </div>

      {/* Pins */}
      {Object.entries(pinPositions).map(([id, pos]) => {
        const user =
          id === sessionId
            ? self
            : users.find((u) => u.id === id);
        if (!user) return null;
        const isSelf = id === sessionId;
        const color = isSelf ? 'hsl(165, 85%, 45%)' : colorFromString(user.name + user.id);

        return (
          <Pin
            key={id}
            x={pos.x}
            y={pos.y}
            name={user.name}
            isSelf={isSelf}
            color={color}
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
              · {visibleUsers.length + (self ? 1 : 0)} live
            </span>
          </div>

          {/* Public/Private toggle */}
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
              {isPublic
                ? 'You\'re visible to others'
                : 'You\'re hidden — go public to be seen'}
            </span>
          </div>
        </div>
      </div>

      {/* Bottom sheet for single tap */}
      <BottomSheet
        user={selectedUser}
        isSelf={selectedUser?.id === sessionId}
        onClose={() => setSelectedUser(null)}
        onMessage={(u) => {
          setSelectedUser(null);
          setChatUser(u);
        }}
      />

      {/* Chat modal for long press */}
      <ChatModal
        user={chatUser}
        sessionId={sessionId}
        onClose={() => setChatUser(null)}
      />
    </div>
  );
}

function MapBackground() {
  return (
    <div className="absolute inset-0">
      {/* Gradient base */}
      <div className="absolute inset-0 bg-gradient-to-b from-background via-background to-secondary/30" />

      {/* Grid lines */}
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

      {/* Concentric range rings */}
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
        {[60, 120, 200, 300, 450].map((size, i) => (
          <div
            key={size}
            className="absolute rounded-full border border-primary/10"
            style={{
              width: size,
              height: size,
              left: -size / 2,
              top: -size / 2,
              opacity: 1 - i * 0.15,
            }}
          />
        ))}
        {/* Center pulse */}
        <div className="absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2">
          <div className="absolute inset-0 rounded-full bg-primary/40 pulse-ring" />
          <div className="absolute inset-0 rounded-full bg-primary/60" />
        </div>
      </div>
    </div>
  );
}

function Pin({
  x,
  y,
  name,
  isSelf,
  color,
  onTap,
  onLongPress,
}: {
  x: number;
  y: number;
  name: string;
  isSelf: boolean;
  color: string;
  onTap: () => void;
  onLongPress: () => void;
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
    if (pressTimerRef.current) {
      clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
    if (!longPressedRef.current) {
      onTap();
    }
  };

  const handleMove = () => {
    if (pressTimerRef.current) {
      clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
  };

  // The pin-drop entrance animation uses transform (translateY + scale).
  // Applying it on the same element as the smooth-move transition (which also
  // uses transform for translate(-50%,-50%)) causes the two to fight.
  // Solution: wrap with an outer div that handles the positioning + transition,
  // and an inner div that handles only the entrance animation.
  return (
    <div
      className="absolute z-20"
      style={{
        left: x,
        top: y,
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
        {/* Pulse ring for self */}
        {isSelf && (
          <div
            className="absolute top-5 h-10 w-10 rounded-full pulse-ring"
            style={{ backgroundColor: color, opacity: 0.3 }}
          />
        )}

        {/* Avatar circle */}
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
          <span className="text-xs font-bold text-white">
            {initials}
          </span>
        </div>

        {/* Label */}
        <div className="rounded-full border border-border/50 bg-card/90 px-2 py-0.5 backdrop-blur-md">
          <span className="text-[10px] font-medium text-foreground whitespace-nowrap">
            {isSelf ? `You (${name})` : name}
          </span>
        </div>
      </div>
    </div>
  );
}
