import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Lock, Unlock, X } from 'lucide-react';
import { cn } from '../lib/utils';

interface DetailSheetModalProps {
  open: boolean;
  onClose: () => void;
  eyebrow: string;
  metricValue: string;
  metricDelta?: string;
  metricDeltaPositive?: boolean;
  subtitle: string;
  description: string;
  footerLabel?: string;
  locked?: boolean;
  onLockClick?: () => void;
  children: React.ReactNode;
}

export function DetailSheetModal({
  open,
  onClose,
  eyebrow,
  metricValue,
  metricDelta,
  metricDeltaPositive = true,
  subtitle,
  description,
  footerLabel = 'Ringkasan langsung',
  locked,
  onLockClick,
  children,
}: DetailSheetModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-3 backdrop-blur-md sm:items-center sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={subtitle}
        >
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md overflow-hidden rounded-[28px] border border-white/[0.12] bg-[#161618]/95 p-6 shadow-[0_24px_80px_rgba(0,0,0,0.85)] backdrop-blur-2xl"
          >
            {/* Top Eyebrow + Lock/Close Action */}
            <div className="flex items-center justify-between gap-4">
              <span className="text-[11px] font-medium tracking-wider text-[#8E8E93]">
                {eyebrow}
              </span>
              <div className="flex items-center gap-1.5">
                {onLockClick && (
                  <button
                    type="button"
                    onClick={onLockClick}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] text-[#8E8E93] transition-colors hover:bg-white/[0.12] hover:text-white"
                    aria-label={locked ? 'Buka akses operator' : 'Akses operator aktif'}
                    title={locked ? 'Buka akses operator' : 'Akses operator aktif'}
                  >
                    {locked ? (
                      <Lock className="h-3.5 w-3.5" />
                    ) : (
                      <Unlock className="h-3.5 w-3.5 text-[#30D158]" />
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] text-[#8E8E93] transition-colors hover:bg-white/[0.12] hover:text-white"
                  aria-label="Tutup detail"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Primary Giant Metric + Delta */}
            <div className="mt-4">
              <div className="flex items-baseline gap-2.5">
                <span className="font-display text-4xl font-bold tracking-tight tabular-nums text-white sm:text-[42px]">
                  {metricValue}
                </span>
                {metricDelta && (
                  <span
                    className={cn(
                      'font-mono text-xs font-semibold tabular-nums',
                      metricDeltaPositive ? 'text-[#30D158]' : 'text-amber-400'
                    )}
                  >
                    {metricDelta}
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-base font-semibold text-white">{subtitle}</p>
              <p className="mt-1 text-xs leading-relaxed text-[#8E8E93]">{description}</p>
            </div>

            {/* Embedded Dark Chart / Matrix Container */}
            <div className="mt-5 rounded-[20px] border border-white/[0.06] bg-[#101012] p-4">
              {children}
            </div>

            {/* Bottom Quiet Footer */}
            <div className="mt-4 flex items-center justify-between text-[11px] text-[#636366]">
              <span>{footerLabel}</span>
              <button
                type="button"
                onClick={onClose}
                className="font-medium text-[#8E8E93] transition-colors hover:text-white"
              >
                Tutup
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
