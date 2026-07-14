'use client';

import { useState } from 'react';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { MapPin, Radar, Zap, Shield } from 'lucide-react';

type OnboardingProps = {
  onGoPublic: (name: string, coords?: { lat: number; lng: number }) => void;
  initialName?: string;
};

export function Onboarding({ onGoPublic, initialName }: OnboardingProps) {
  const [name, setName] = useState(initialName || '');
  const [isPublic, setIsPublic] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [requesting, setRequesting] = useState(false);

  const handleToggle = async (checked: boolean) => {
    if (!checked) {
      setIsPublic(false);
      setPermissionDenied(false);
      return;
    }

    if (!name.trim()) {
      return;
    }

    setRequesting(true);

    if (!navigator.geolocation) {
      setPermissionDenied(true);
      setRequesting(false);
      return;
    }

    // Request permission by calling getCurrentPosition first.
    // We capture the first coordinate fix here and pass it to goPublic
    // so the DB never gets a null lat/lng — the race condition that caused
    // the single-dot bug.
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        setIsPublic(true);
        setPermissionDenied(false);
        setRequesting(false);
        onGoPublic(name, { lat: latitude, lng: longitude });
      },
      (err) => {
        setPermissionDenied(true);
        setIsPublic(false);
        setRequesting(false);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  };

  return (
    <div className="relative flex min-h-[100dvh] flex-col items-center justify-center px-6 safe-top safe-bottom safe-left safe-right">
      {/* Ambient background glow */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 -right-40 h-80 w-80 rounded-full bg-primary/20 blur-[100px]" />
        <div className="absolute -bottom-40 -left-40 h-80 w-80 rounded-full bg-accent/15 blur-[100px]" />
        <div className="absolute top-1/3 left-1/2 h-64 w-64 -translate-x-1/2 rounded-full bg-primary/10 blur-[80px]" />
      </div>

      <div className="relative z-10 flex w-full max-w-sm flex-col items-center">
        {/* Logo */}
        <div className="mb-8 flex flex-col items-center">
          <div className="relative mb-4">
            <div className="absolute inset-0 rounded-2xl bg-primary/30 pulse-ring" />
            <div className="relative flex h-20 w-20 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-accent shadow-lg shadow-primary/30">
              <Radar className="h-10 w-10 text-primary-foreground" strokeWidth={2.2} />
            </div>
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">
            i.prox
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            See everyone around you. In real time.
          </p>
        </div>

        {/* Feature pills */}
        <div className="mb-8 flex flex-wrap justify-center gap-2">
          <FeaturePill icon={Zap} label="Live sync" />
          <FeaturePill icon={MapPin} label="GPS pins" />
          <FeaturePill icon={Shield} label="Private by default" />
        </div>

        {/* Card */}
        <div className="w-full rounded-2xl border border-border/60 bg-card/50 p-5 backdrop-blur-xl">
          <label className="mb-2 block text-xs font-medium uppercase tracking-wider text-muted-foreground">
            I want to go as...
          </label>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. IBM, Founder, DJ"
            maxLength={24}
            className="mb-5 h-12 border-border/50 bg-background/60 text-base"
            autoFocus
          />

          <div className="flex items-center justify-between rounded-xl border border-border/40 bg-background/40 px-4 py-3.5">
            <div className="flex flex-col">
              <span className="text-sm font-semibold text-foreground">Go Public</span>
              <span className="text-xs text-muted-foreground">
                Share my live location
              </span>
            </div>
            <Switch
              checked={isPublic}
              onCheckedChange={handleToggle}
              disabled={requesting || !name.trim()}
              className="data-[state=checked]:bg-primary data-[state=unchecked]:bg-muted"
            />
          </div>

          {requesting && (
            <p className="mt-3 text-center text-xs text-primary animate-fade-in-up">
              Requesting location access...
            </p>
          )}

          {permissionDenied && (
            <div className="mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 animate-fade-in-up">
              <p className="text-xs text-destructive-foreground">
                Location permission denied. Enable location access in your browser
                settings to go public and see others nearby.
              </p>
              <Button
                variant="ghost"
                size="sm"
                className="mt-2 h-7 text-xs text-primary"
                onClick={() => {
                  setPermissionDenied(false);
                  setIsPublic(false);
                }}
              >
                Try again
              </Button>
            </div>
          )}
        </div>

        <p className="mt-6 max-w-[260px] text-center text-[11px] leading-relaxed text-muted-foreground/70">
          Your location is shared only while you're public. Stale pins disappear
          after 2 minutes. No account needed.
        </p>
      </div>
    </div>
  );
}

function FeaturePill({
  icon: Icon,
  label,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
}) {
  return (
    <div className="flex items-center gap-1.5 rounded-full border border-border/40 bg-card/30 px-3 py-1.5 backdrop-blur-sm">
      <Icon className="h-3.5 w-3.5 text-primary" />
      <span className="text-[11px] font-medium text-muted-foreground">{label}</span>
    </div>
  );
}
