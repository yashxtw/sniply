import React from "react";
import {
  AlertCircle,
  CheckCircle2,
  CloudOff,
  HardDrive,
  Loader2,
  LogIn,
  RefreshCw,
} from "lucide-react";
import type { SyncStatus } from "@margin/types";

interface SyncStatusBadgeProps {
  status: SyncStatus;
  pendingCount?: number;
  lastError?: string | null;
  onRetry?: () => void;
  compact?: boolean;
}

export const SyncStatusBadge: React.FC<SyncStatusBadgeProps> = ({
  status,
  pendingCount = 0,
  lastError,
  onRetry,
  compact = false,
}) => {
  const config: Record<
    SyncStatus,
    { label: string; colorClass: string; icon: React.ReactNode }
  > = {
    saved_locally: {
      label: pendingCount > 0 ? `Saved locally (${pendingCount})` : "Saved locally",
      colorClass: "text-[var(--margin-muted)]",
      icon: <HardDrive className="h-3 w-3 shrink-0" />,
    },
    synchronizing: {
      label: "Syncing…",
      colorClass: "text-[var(--margin-accent)]",
      icon: <Loader2 className="h-3 w-3 shrink-0 animate-spin" />,
    },
    synced: {
      label: "Synced",
      colorClass: "text-[#16A34A]",
      icon: <CheckCircle2 className="h-3 w-3 shrink-0" />,
    },
    offline: {
      label: pendingCount > 0 ? `Offline (${pendingCount})` : "Offline",
      colorClass: "text-[#D97706]",
      icon: <CloudOff className="h-3 w-3 shrink-0" />,
    },
    failed: {
      label: "Sync failed",
      colorClass: "text-[#DC2626]",
      icon: <AlertCircle className="h-3 w-3 shrink-0" />,
    },
    sign_in_required: {
      label: "Local only",
      colorClass: "text-[var(--margin-muted)]",
      icon: <LogIn className="h-3 w-3 shrink-0" />,
    },
  };

  const current = config[status];

  return (
    <div
      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-medium ${current.colorClass}`}
      title={lastError ?? current.label}
    >
      {current.icon}
      {!compact && <span>{current.label}</span>}
      {status === "failed" && onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="ml-1 inline-flex items-center gap-0.5 rounded border border-[var(--margin-ink)] bg-[var(--margin-surface)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--margin-text)] shadow-brutal-sm transition-transform hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none"
          title="Retry synchronization"
        >
          <RefreshCw className="h-2.5 w-2.5" />
          Retry
        </button>
      )}
    </div>
  );
};
