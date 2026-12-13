import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { KeyRound, Loader2, LogIn, LogOut, RefreshCw, Save } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '../components/AppShell';
import { useAuth } from '../context/AuthContext';
import { api, ApiError } from '../lib/api';
import { cn } from '../lib/utils';

const channelSchema = z.object({
  targetChannelId: z
    .string()
    .trim()
    .refine(
      (v) => /^(@[a-zA-Z][a-zA-Z0-9_]{3,31}|-100\d{5,20}|-\d{5,20})$/.test(v),
      'Format channel harus @namachannel (min 4 huruf) atau ID numerik -100xxxxxxxxxx.'
    ),
});

export function SettingsPage() {
  const { authState, operatorToken, setOperatorToken, refreshAll, openUnlockModal } = useAuth();
  const navigate = useNavigate();
  const [reconnecting, setReconnecting] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [revokeTelegram, setRevokeTelegram] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof channelSchema>>({
    resolver: zodResolver(channelSchema),
    defaultValues: { targetChannelId: authState?.targetChannelId || '' },
  });

  useEffect(() => {
    if (authState?.targetChannelId !== undefined) {
      reset({ targetChannelId: authState.targetChannelId });
    }
  }, [authState?.targetChannelId, reset]);

  const withOperatorToken = (fn: (token: string) => Promise<void>) => {
    if (operatorToken) {
      void fn(operatorToken);
      return;
    }
    openUnlockModal((tok) => {
      void fn(tok);
    });
  };

  const onSaveChannel = async (values: z.infer<typeof channelSchema>) => {
    withOperatorToken(async (token) => {
      try {
        await api.saveTargetChannel(values.targetChannelId, token);
        await refreshAll();
        toast.success(`TARGET_CHANNEL_ID diperbarui ke ${values.targetChannelId}.`);
      } catch (err) {
        const msg = err instanceof ApiError ? err.message : 'Gagal menyimpan target channel.';
        setError('targetChannelId', { message: msg });
        toast.error(msg);
      }
    });
  };

  const handleReconnect = () => {
    withOperatorToken(async (token) => {
      setReconnecting(true);
      try {
        const res = await api.reconnectTelegram(token);
        await refreshAll();
        if (res.authenticated) {
          toast.success('Koneksi Telegram userbot aktif.');
        } else {
          toast.info('Belum ada sesi Telegram aktif. Silakan masuk melalui /login.');
        }
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Gagal menyambung ulang.');
      } finally {
        setReconnecting(false);
      }
    });
  };

  const handleLogout = () => {
    withOperatorToken(async (token) => {
      setLoggingOut(true);
      try {
        await api.logoutTelegram(token, revokeTelegram);
        setOperatorToken(null);
        await refreshAll();
        toast.success(
          revokeTelegram
            ? 'Sesi Telegram dicabut dan diputus.'
            : 'Sesi Telegram diputus dari server.'
        );
        navigate('/login');
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Gagal keluar dari sesi.');
      } finally {
        setLoggingOut(false);
      }
    });
  };

  const isAuthenticated = Boolean(authState?.authenticated && authState?.user);
  const user = authState?.user;

  return (
    <AppShell
      action={
        !operatorToken ? (
          <button
            type="button"
            onClick={() => openUnlockModal()}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-black transition-colors hover:bg-white/90 whitespace-nowrap shrink-0"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>Buka Akses</span>
          </button>
        ) : undefined
      }
    >
      <div className="space-y-4">
        {/* Header Card */}
        <section className="rounded-[24px] border border-white/[0.06] bg-[#141416] p-5 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-[#8E8E93]">Pengaturan Runtime</p>
              <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
                Channel &amp; Sesi Telegram
              </h1>
            </div>
            <span
              className={cn(
                'font-mono text-xs font-semibold',
                operatorToken ? 'text-[#30D158]' : 'text-amber-400'
              )}
            >
              {operatorToken ? 'Operator aktif' : 'Mode baca'}
            </span>
          </div>
        </section>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Target Channel Form */}
          <section className="rounded-[24px] border border-white/[0.06] bg-[#141416] p-5 sm:p-6 lg:col-span-6">
            <h2 className="font-display text-lg font-semibold text-white">
              Target Channel Pengiriman
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#8E8E93]">
              Setiap video hasil remux dikirim otomatis ke channel ini. Pastikan akun userbot
              sudah menjadi admin dengan izin mengirim media.
            </p>

            <form onSubmit={handleSubmit(onSaveChannel)} className="mt-5 space-y-4">
              <div>
                <label htmlFor="settings-channel" className="mb-1.5 block text-xs font-medium text-[#8E8E93]">
                  TARGET_CHANNEL_ID
                </label>
                <input
                  id="settings-channel"
                  type="text"
                  placeholder="@namachannel atau -1001234567890"
                  {...register('targetChannelId')}
                  className="h-12 w-full rounded-2xl border border-white/[0.08] bg-[#0B0B0D] px-4 font-mono text-sm text-white placeholder:font-sans placeholder:text-[#636366] focus:border-[#0A84FF]"
                />
                {errors.targetChannelId && (
                  <p className="mt-1.5 text-xs text-rose-400">{errors.targetChannelId.message}</p>
                )}
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-white px-5 text-xs font-semibold text-black transition-colors hover:bg-white/90 disabled:opacity-60 whitespace-nowrap sm:w-auto"
              >
                {isSubmitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                <span>Simpan Target Channel</span>
              </button>
            </form>
          </section>

          {/* Session Actions */}
          <section className="rounded-[24px] border border-white/[0.06] bg-[#141416] p-5 sm:p-6 space-y-4 lg:col-span-6">
            <h2 className="font-display text-lg font-semibold text-white">Manajemen Sesi</h2>
            {isAuthenticated ? (
              <>
                <p className="text-xs leading-relaxed text-[#8E8E93]">
                  Sesi aktif sebagai{' '}
                  <span className="font-mono text-white">
                    {user?.username ? `@${user.username}` : user?.firstName || user?.id}
                  </span>
                  .
                </p>

                <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[#8E8E93] select-none">
                  <input
                    type="checkbox"
                    checked={revokeTelegram}
                    onChange={(e) => setRevokeTelegram(e.target.checked)}
                    className="h-4 w-4 rounded border-white/20 bg-[#0B0B0D] accent-white"
                  />
                  <span>Cabut otorisasi perangkat juga di server Telegram (auth.LogOut)</span>
                </label>

                <div className="flex flex-wrap items-center gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={handleReconnect}
                    disabled={reconnecting}
                    className="inline-flex h-11 items-center gap-2 rounded-full border border-white/[0.12] px-4 text-xs font-medium text-white transition-colors hover:bg-white/[0.06] disabled:opacity-50 whitespace-nowrap"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${reconnecting ? 'animate-spin' : ''}`} />
                    <span>Periksa Koneksi</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    disabled={loggingOut}
                    className="inline-flex h-11 items-center gap-2 rounded-full border border-rose-500/35 bg-rose-500/10 px-4 text-xs font-medium text-rose-300 transition-colors hover:bg-rose-500/20 disabled:opacity-50 whitespace-nowrap"
                  >
                    {loggingOut ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <LogOut className="h-3.5 w-3.5" />
                    )}
                    <span>Putus Sesi Telegram</span>
                  </button>
                </div>
              </>
            ) : (
              <div className="flex flex-col items-start justify-between gap-4 pt-1">
                <p className="text-xs leading-relaxed text-[#8E8E93]">
                  Belum ada akun Telegram yang terhubung pada sesi server ini.
                </p>
                <Link
                  to="/login"
                  className="inline-flex h-11 items-center gap-2 rounded-full bg-white px-5 text-xs font-semibold text-black transition-colors hover:bg-white/90 whitespace-nowrap"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  <span>Masuk di /login</span>
                </Link>
              </div>
            )}
          </section>
        </div>

        {/* Read-Only Runtime Details */}
        <section className="rounded-[24px] border border-white/[0.06] bg-[#141416] divide-y divide-white/[0.06]">
          <div className="p-5 sm:px-6">
            <h2 className="font-display text-base font-semibold text-white">
              Konfigurasi Server (Read-Only)
            </h2>
            <p className="mt-0.5 text-xs text-[#8E8E93]">
              Rahasia API dikelola di environment server (<code className="font-mono">Settings → Secrets</code>).
            </p>
          </div>

          <dl className="divide-y divide-white/[0.06] text-xs sm:text-sm">
            <div className="flex items-center justify-between gap-4 px-5 py-3.5 sm:px-6">
              <dt className="text-[#8E8E93]">TELEGRAM_API_ID / HASH</dt>
              <dd className="font-mono text-white">
                {authState?.apiConfigured
                  ? `Terkonfigurasi (${authState.apiIdHint || '••••'})`
                  : 'Belum disetel'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 px-5 py-3.5 sm:px-6">
              <dt className="text-[#8E8E93]">Akun Telegram Aktif</dt>
              <dd className="font-mono text-white">
                {isAuthenticated && user
                  ? `${user.username ? `@${user.username}` : user.firstName || user.id}${user.phoneMasked ? ` · ${user.phoneMasked}` : ''}`
                  : 'Tidak ada sesi aktif'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 px-5 py-3.5 sm:px-6">
              <dt className="text-[#8E8E93]">Batas Konkurensi Worker</dt>
              <dd className="font-mono tabular-nums text-white">
                {authState?.runtime.maxConcurrentJobs ?? 2} tugas paralel
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 px-5 py-3.5 sm:px-6">
              <dt className="text-[#8E8E93]">Batas Waktu Unduhan</dt>
              <dd className="font-mono tabular-nums text-white">
                {authState?.runtime.downloadTimeoutSeconds ?? 900} detik
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 px-5 py-3.5 sm:px-6">
              <dt className="text-[#8E8E93]">Auto-Download</dt>
              <dd className="text-white">
                {[
                  authState?.runtime.autoDownloadSavedMessages ? 'Saved Messages' : null,
                  authState?.runtime.autoDownloadPrivate ? 'Private' : null,
                  authState?.runtime.autoDownloadGroups ? 'Grup' : null,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Nonaktif'}
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </AppShell>
  );
}
