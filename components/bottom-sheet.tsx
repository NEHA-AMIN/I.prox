'use client';

import { type ProxUser } from '@/lib/supabase';
import { MapPin, Clock, MessageCircle, X } from 'lucide-react';
import { useEffect } from 'react';

type BottomSheetProps = {
  user: ProxUser | null;
  isSelf: boolean;
  onClose: () => void;
  onMessage: (user: ProxUser) => void;
};

export function BottomSheet({ user, isSelf, onClose, onMessage }: BottomSheetProps) {
  useEffect(() => {
    if (user) {
      const handler = (e: TouchEvent) => {
        // Prevent body scroll when sheet open
      };
      document.addEventListener('touchmove', handler, { passive: true });
      return () => document.removeEventListener('touchmove', handler);
    }
  }, [user]);

  if (!user) return null;

  const initials = user.name.trim().slice(0, 2).toUpperCase();
  const lastSeenRel = getRelativeTime(user.last_seen);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm animate-fade-in-up"
        onClick={onClose}
      />

      {/* Sheet */}
      <div
        className="relative w-full max-w-md rounded-t-3xl border-t border-border/50 bg-card/95 backdrop-blur-2xl safe-left safe-right safe-bottom"
        style={{ animation: 'slide-up-sheet 0.3s cubic-bezier(0.32, 0.72, 0, 1) both' }}
      >
        {/* Grab handle */}
        <div className="flex justify-center pt-3 pb-1">
          <div className="h-1 w-10 rounded-full bg-muted-foreground/30" />
        </div>

        <div className="px-6 pb-8 pt-2">
          {/* Avatar + name */}
          <div className="flex flex-col items-center">
            <div
              className="relative mb-4 flex h-20 w-20 items-center justify-center rounded-full border-2 shadow-xl"
              style={{
                backgroundColor: 'hsl(165, 85%, 45%)',
                borderColor: 'rgba(255,255,255,0.2)',
              }}
            >
              <span className="text-xl font-bold text-white">{initials}</span>
              {isSelf && (
                <div className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-primary border-2 border-card">
                  <MapPin className="h-3 w-3 text-primary-foreground" />
                </div>
              )}
            </div>

            <h2 className="text-xl font-bold text-foreground">{user.name}</h2>
            <div className="mt-1 flex items-center gap-1.5">
              <span className="flex items-center gap-1 rounded-full bg-primary/15 px-2.5 py-0.5">
                <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                <span className="text-[11px] font-medium text-primary">
                  {isSelf ? 'This is you' : 'Active now'}
                </span>
              </span>
            </div>
          </div>

          {/* Details */}
          <div className="mt-6 space-y-3">
            <DetailRow icon={MapPin} label="Going as" value={user.name} />
            <DetailRow
              icon={Clock}
              label="Last seen"
              value={lastSeenRel}
            />
            {user.lat != null && user.lng != null && (
              <DetailRow
                icon={MapPin}
                label="Coordinates"
                value={`${user.lat.toFixed(4)}, ${user.lng.toFixed(4)}`}
              />
            )}
          </div>

          {/* Actions */}
          {!isSelf && (
            <button
              onClick={() => onMessage(user)}
              className="mt-6 flex w-full items-center justify-center gap-2 rounded-2xl bg-primary py-3.5 text-sm font-semibold text-primary-foreground shadow-lg shadow-primary/20 transition-transform active:scale-95"
            >
              <MessageCircle className="h-4 w-4" />
              Send a message
            </button>
          )}

          <button
            onClick={onClose}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl border border-border/50 bg-background/50 py-3 text-sm font-medium text-muted-foreground transition-colors active:scale-95"
          >
            <X className="h-4 w-4" />
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

function DetailRow({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border/40 bg-background/40 px-4 py-3">
      <Icon className="h-4 w-4 text-muted-foreground" />
      <div className="flex flex-col">
        <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
          {label}
        </span>
        <span className="text-sm font-medium text-foreground">{value}</span>
      </div>
    </div>
  );
}

function getRelativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const secs = Math.floor(diff / 1000);
  if (secs < 5) return 'just now';
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ago`;
}
