'use client';

import { useState } from 'react';
import { ChevronDown, ChevronUp, CheckCircle2, AlertCircle, Loader2, XCircle, Wifi } from 'lucide-react';

export type StepStatus = 'ok' | 'pending' | 'error' | 'warn';

export type DiagState = {
  // Supabase client
  supabaseConfig: StepStatus;           // env vars present?
  // Initial DB fetch
  dbFetch: StepStatus;                  // fetchInitial result
  dbFetchError?: string;
  // Realtime subscription
  realtimeSub: StepStatus;             // channel subscribe status
  realtimeSubError?: string;
  lastRealtimeEvent?: string;          // ISO timestamp of most recent event
  // GPS
  gps: StepStatus;
  gpsError?: string;
  gpsCoords?: { lat: number; lng: number };
  // DB write (own row upsert)
  dbWrite: StepStatus;
  dbWriteError?: string;
  dbWriteAt?: string;                  // ISO timestamp of last successful write
  // Own row found in DB
  selfInDb: StepStatus;
};

const STATUS_ICON: Record<StepStatus, React.ReactNode> = {
  ok:      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />,
  pending: <Loader2 className="h-3.5 w-3.5 text-yellow-400 shrink-0 animate-spin" />,
  warn:    <AlertCircle className="h-3.5 w-3.5 text-yellow-400 shrink-0" />,
  error:   <XCircle className="h-3.5 w-3.5 text-red-400 shrink-0" />,
};

const STATUS_COLOR: Record<StepStatus, string> = {
  ok:      'text-emerald-400',
  pending: 'text-yellow-400',
  warn:    'text-yellow-400',
  error:   'text-red-400',
};

function fmtTime(iso?: string) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function Row({
  label,
  status,
  value,
  detail,
}: {
  label: string;
  status: StepStatus;
  value: string;
  detail?: string;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-center gap-1.5">
        {STATUS_ICON[status]}
        <span className="text-[11px] font-medium text-muted-foreground w-24 shrink-0">{label}</span>
        <span className={`text-[11px] font-mono truncate ${STATUS_COLOR[status]}`}>{value}</span>
      </div>
      {detail && (
        <p className="ml-5 text-[10px] text-red-300/80 leading-tight">{detail}</p>
      )}
    </div>
  );
}

export function DiagnosticsBar({ diag }: { diag: DiagState }) {
  const [open, setOpen] = useState(true);

  // Overall health: any error → red, any pending → yellow, else green
  const hasError = Object.values(diag).includes('error' as StepStatus);
  const hasPending = !hasError && Object.values(diag).includes('pending' as StepStatus);
  const overallColor = hasError ? 'border-red-500/40 bg-red-950/40' : hasPending ? 'border-yellow-500/30 bg-yellow-950/20' : 'border-emerald-500/30 bg-emerald-950/20';
  const overallDot   = hasError ? 'bg-red-400' : hasPending ? 'bg-yellow-400' : 'bg-emerald-400';
  const overallLabel = hasError ? 'Issues detected' : hasPending ? 'Connecting…' : 'All systems live';

  return (
    <div className={`absolute top-14 left-0 right-0 z-30 mx-4 rounded-xl border backdrop-blur-xl overflow-hidden transition-all ${overallColor}`}>
      {/* Header — always visible, tap to expand/collapse */}
      <button
        className="flex w-full items-center gap-2 px-3 py-2"
        onClick={() => setOpen((v) => !v)}
      >
        <div className={`h-2 w-2 rounded-full shrink-0 ${overallDot} ${hasPending ? 'pulse-ring' : ''}`} />
        <Wifi className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
        <span className="text-[11px] font-semibold text-foreground flex-1 text-left">{overallLabel}</span>
        {open ? (
          <ChevronUp className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
        )}
      </button>

      {/* Expanded rows */}
      {open && (
        <div className="flex flex-col gap-2 px-3 pb-3 border-t border-border/30 pt-2">
          <Row
            label="Supabase cfg"
            status={diag.supabaseConfig}
            value={diag.supabaseConfig === 'ok' ? 'env vars present' : 'MISSING env vars'}
          />
          <Row
            label="GPS"
            status={diag.gps}
            value={
              diag.gpsCoords
                ? `${diag.gpsCoords.lat.toFixed(5)}, ${diag.gpsCoords.lng.toFixed(5)}`
                : diag.gps === 'pending' ? 'acquiring…' : diag.gpsError ?? 'unavailable'
            }
            detail={diag.gps === 'error' ? diag.gpsError : undefined}
          />
          <Row
            label="DB write"
            status={diag.dbWrite}
            value={
              diag.dbWrite === 'ok'
                ? `ok at ${fmtTime(diag.dbWriteAt)}`
                : diag.dbWrite === 'pending' ? 'writing…'
                : diag.dbWriteError ?? 'failed'
            }
            detail={diag.dbWrite === 'error' ? diag.dbWriteError : undefined}
          />
          <Row
            label="DB fetch"
            status={diag.dbFetch}
            value={
              diag.dbFetch === 'ok' ? 'snapshot loaded'
                : diag.dbFetch === 'pending' ? 'fetching…'
                : diag.dbFetchError ?? 'failed'
            }
            detail={diag.dbFetch === 'error' ? diag.dbFetchError : undefined}
          />
          <Row
            label="Self in DB"
            status={diag.selfInDb}
            value={diag.selfInDb === 'ok' ? 'row found' : diag.selfInDb === 'pending' ? 'not yet' : 'missing'}
          />
          <Row
            label="Realtime"
            status={diag.realtimeSub}
            value={
              diag.realtimeSub === 'ok'
                ? `live · last event ${fmtTime(diag.lastRealtimeEvent)}`
                : diag.realtimeSub === 'pending' ? 'subscribing…'
                : diag.realtimeSubError ?? 'disconnected'
            }
            detail={diag.realtimeSub === 'error' ? diag.realtimeSubError : undefined}
          />
        </div>
      )}
    </div>
  );
}
