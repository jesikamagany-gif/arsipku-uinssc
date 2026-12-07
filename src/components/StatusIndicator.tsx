import { BadgeCheck, Clock, Inbox, PenTool, XCircle } from 'lucide-react';
import type { LetterStatus } from '../types.ts';

interface StatusIndicatorProps {
  status: LetterStatus;
  compact?: boolean;
}

const STATUS_CONFIG: Record<
  LetterStatus,
  {
    colorClass: string;
    dotClass: string;
    icon: typeof Inbox;
  }
> = {
  Diterima: {
    colorClass: 'text-blue-700 bg-blue-50/90 border-blue-200',
    dotClass: 'bg-blue-600',
    icon: Inbox,
  },
  'Dalam Proses': {
    colorClass: 'text-amber-700 bg-amber-50/90 border-amber-200',
    dotClass: 'bg-amber-500',
    icon: Clock,
  },
  'Menunggu Tanda Tangan': {
    colorClass: 'text-purple-700 bg-purple-50/90 border-purple-200',
    dotClass: 'bg-purple-600',
    icon: PenTool,
  },
  Selesai: {
    colorClass: 'text-emerald-700 bg-emerald-50/90 border-emerald-200',
    dotClass: 'bg-emerald-600',
    icon: BadgeCheck,
  },
  Ditolak: {
    colorClass: 'text-rose-700 bg-rose-50/90 border-rose-200',
    dotClass: 'bg-rose-600',
    icon: XCircle,
  },
};

export function StatusIndicator({ status, compact = false }: StatusIndicatorProps) {
  const cfg = STATUS_CONFIG[status] || STATUS_CONFIG.Diterima;
  const Icon = cfg.icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border font-medium whitespace-nowrap shrink-0 ${
        compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
      } ${cfg.colorClass}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{status}</span>
    </span>
  );
}
