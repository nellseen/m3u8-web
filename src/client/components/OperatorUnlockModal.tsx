import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AnimatePresence, motion } from 'framer-motion';
import { Eye, EyeOff, KeyRound, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../context/AuthContext';

export function OperatorUnlockModal() {
  const { authState, unlockModalOpen, closeUnlockModal, handleUnlockSuccess } = useAuth();
  const [showPasscode, setShowPasscode] = useState(false);

  const isFirstRunClaim =
    authState !== null && !authState.passcodeConfigured && !authState.passcodeClaimed;

  const schema = z.object({
    passcode: z
      .string()
      .min(isFirstRunClaim ? 8 : 1, isFirstRunClaim ? 'Passcode minimal 8 karakter.' : 'Passcode wajib diisi.')
      .max(128, 'Passcode maksimal 128 karakter.'),
  });

  type FormValues = z.infer<typeof schema>;

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { passcode: '' },
  });

  const onClose = () => {
    reset();
    closeUnlockModal();
  };

  const onSubmit = async (values: FormValues) => {
    try {
      const res = await api.unlockOperator(values.passcode);
      reset();
      toast.success(
        res.mode === 'claimed'
          ? 'Passcode operator awal berhasil dibuat dan sesi dibuka.'
          : 'Sesi operator berhasil diverifikasi.'
      );
      handleUnlockSuccess(res.operatorToken);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal memverifikasi passcode.';
      setError('passcode', { message: msg });
    }
  };

  return (
    <AnimatePresence>
      {unlockModalOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-3 backdrop-blur-md sm:items-center sm:p-4"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-labelledby="unlock-modal-title"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 12 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-[28px] border border-white/[0.12] bg-[#161618]/95 p-6 shadow-2xl backdrop-blur-2xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-medium tracking-wider text-[#8E8E93]">
                  OTORISASI OPERATOR
                </p>
                <h2
                  id="unlock-modal-title"
                  className="mt-1 text-xl font-semibold tracking-tight text-white"
                >
                  {isFirstRunClaim ? 'Buat Passcode Operator' : 'Verifikasi Akses Operator'}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#8E8E93]">
                  {isFirstRunClaim
                    ? 'Belum ada DASHBOARD_PASSCODE di environment server. Tetapkan passcode sementara (min. 8 karakter) untuk melindungi perubahan konfigurasi.'
                    : 'Masukkan passcode operator untuk mengubah target channel atau memutus sesi Telegram.'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-[#8E8E93] transition-colors hover:bg-white/[0.12] hover:text-white"
                aria-label="Tutup dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit(onSubmit)} className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="operator-passcode"
                  className="mb-1.5 block text-xs font-medium text-[#8E8E93]"
                >
                  {isFirstRunClaim ? 'Passcode Baru' : 'Passcode Operator'}
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#636366]" />
                  <input
                    id="operator-passcode"
                    type={showPasscode ? 'text' : 'password'}
                    autoFocus
                    autoComplete={isFirstRunClaim ? 'new-password' : 'current-password'}
                    placeholder={isFirstRunClaim ? 'Minimal 8 karakter' : 'Masukkan passcode'}
                    {...register('passcode')}
                    className="h-12 w-full rounded-2xl border border-white/[0.08] bg-[#0B0B0D] pl-10 pr-11 font-mono text-sm text-white placeholder:font-sans placeholder:text-[#636366] focus:border-[#0A84FF]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasscode((v) => !v)}
                    className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-[#8E8E93] hover:text-white"
                    aria-label={showPasscode ? 'Sembunyikan passcode' : 'Tampilkan passcode'}
                  >
                    {showPasscode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {errors.passcode && (
                  <p className="mt-1.5 text-xs text-rose-400">{errors.passcode.message}</p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-11 rounded-full border border-white/[0.1] px-5 text-xs font-medium text-[#8E8E93] transition-colors hover:bg-white/[0.06] hover:text-white whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-white px-5 text-xs font-semibold text-black transition-colors hover:bg-white/90 disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  {isFirstRunClaim ? 'Simpan & Buka' : 'Verifikasi'}
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
