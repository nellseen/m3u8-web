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
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-labelledby="unlock-modal-title"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-xl border border-white/10 bg-[#10131A] p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2
                  id="unlock-modal-title"
                  className="text-lg font-semibold tracking-tight text-[#F4F6FA]"
                >
                  {isFirstRunClaim ? 'Buat Passcode Operator' : 'Verifikasi Akses Operator'}
                </h2>
                <p className="mt-1 text-sm text-slate-400">
                  {isFirstRunClaim
                    ? 'Belum ada DASHBOARD_PASSCODE di environment server. Tetapkan passcode sementara (min. 8 karakter) untuk melindungi perubahan konfigurasi.'
                    : 'Masukkan passcode operator untuk mengubah target channel atau memutus sesi Telegram.'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/5 hover:text-white"
                aria-label="Tutup dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="operator-passcode"
                  className="mb-1.5 block text-xs font-medium text-slate-300"
                >
                  {isFirstRunClaim ? 'Passcode Baru' : 'Passcode Operator'}
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                  <input
                    id="operator-passcode"
                    type={showPasscode ? 'text' : 'password'}
                    autoFocus
                    autoComplete={isFirstRunClaim ? 'new-password' : 'current-password'}
                    placeholder={isFirstRunClaim ? 'Minimal 8 karakter' : 'Masukkan passcode'}
                    {...register('passcode')}
                    className="h-11 w-full rounded-lg border border-white/10 bg-[#090B0F] pl-10 pr-10 font-mono text-sm text-[#F4F6FA] placeholder:font-sans placeholder:text-slate-600 focus:border-sky-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasscode(v => !v)}
                    className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-slate-500 hover:text-slate-200"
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
                  className="h-10 rounded-lg border border-white/10 px-4 text-sm font-medium text-slate-300 transition-colors hover:bg-white/5 hover:text-white whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-sky-500 px-4 text-sm font-semibold text-[#04131E] transition-colors hover:bg-sky-400 disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  {isFirstRunClaim ? 'Simpan & Buka Akses' : 'Verifikasi'}
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
