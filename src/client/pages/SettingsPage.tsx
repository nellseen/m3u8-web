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
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-white/10 px-3.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/[0.04] whitespace-nowrap shrink-0"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>Buka Akses Operator</span>
          </button>
        ) : undefined
      }
    >
      <div className="space-y-8">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            Channel &amp; Sesi Telegram
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-slate-400">
            <span>Kelola tujuan pengiriman video dan status autentikasi MTProto</span>
            <span aria-hidden="true">·</span>
            <span className={operatorToken ? 'text-emerald-400' : 'text-amber-400'}>
              {operatorToken ? 'Operator terverifikasi' : 'Mode baca (verifikasi diperlukan untuk menyimpan)'}
            </span>
          </p>
        </div>

        {/* Target Channel Form */}
        <section className="rounded-xl border border-white/[0.08] bg-[#10131A] p-6">
          <h2 className="font-display text-base font-semibold text-white">
            Target Channel Pengiriman Video
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            Sesuai langkah akhir <code className="font-mono text-slate-300">scripts/login.ts</code>,
            setiap video yang selesai diremux dikirim ke channel ini. Pastikan akun userbot sudah menjadi admin dengan izin mengirim media.
          </p>

          <form onSubmit={handleSubmit(onSaveChannel)} className="mt-5 max-w-lg space-y-4">
            <div>
              <label htmlFor="settings-channel" className="mb-1.5 block text-xs font-medium text-slate-300">
                TARGET_CHANNEL_ID
              </label>
              <input
                id="settings-channel"
                type="text"
                placeholder="@namachannel atau -1001234567890"
                {...register('targetChannelId')}
                className="h-11 w-full rounded-lg border border-white/10 bg-[#090B0F] px-3.5 font-mono text-sm text-white placeholder:font-sans placeholder:text-slate-600 focus:border-sky-500"
              />
              {errors.targetChannelId && (
                <p className="mt-1.5 text-xs text-rose-400">{errors.targetChannelId.message}</p>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-sky-500 px-4 text-sm font-semibold text-[#04131E] transition-colors hover:bg-sky-400 disabled:opacity-60 whitespace-nowrap"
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

        {/* Active Session & Environment Config */}
        <section className="rounded-xl border border-white/[0.08] bg-[#10131A] divide-y divide-white/[0.07]">
          <div className="px-6 py-4">
            <h2 className="font-display text-base font-semibold text-white">
              Konfigurasi Server (Read-Only)
            </h2>
            <p className="text-xs text-slate-400">
              Rahasia API dikelola di environment server (<code className="font-mono">Settings → Secrets</code> / <code className="font-mono">.env</code>) dan tidak pernah dikirim ke browser.
            </p>
          </div>

          <dl className="divide-y divide-white/[0.06] text-xs sm:text-sm">
            <div className="flex items-center justify-between gap-4 px-6 py-3.5">
              <dt className="text-slate-400">TELEGRAM_API_ID / HASH</dt>
              <dd className="font-mono text-slate-200">
                {authState?.apiConfigured
                  ? `Terkonfigurasi (${authState.apiIdHint || '••••'})`
                  : 'Belum disetel'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 px-6 py-3.5">
              <dt className="text-slate-400">Akun Telegram Aktif</dt>
              <dd className="font-mono text-slate-200">
                {isAuthenticated && user
                  ? `${user.username ? `@${user.username}` : user.firstName || user.id}${user.phoneMasked ? ` · ${user.phoneMasked}` : ''}`
                  : 'Tidak ada sesi aktif'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 px-6 py-3.5">
              <dt className="text-slate-400">Batas Konkurensi Worker</dt>
              <dd className="font-mono tabular-nums text-slate-200">
                {authState?.runtime.maxConcurrentJobs ?? 2} tugas paralel
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 px-6 py-3.5">
              <dt className="text-slate-400">Batas Waktu Unduhan</dt>
              <dd className="font-mono tabular-nums text-slate-200">
                {authState?.runtime.downloadTimeoutSeconds ?? 900} detik
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 px-6 py-3.5">
              <dt className="text-slate-400">Auto-Download</dt>
              <dd className="text-slate-200">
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

        {/* Session Actions */}
        <section className="rounded-xl border border-white/[0.08] bg-[#10131A] p-6 space-y-4">
          <h2 className="font-display text-base font-semibold text-white">Manajemen Sesi</h2>
          {isAuthenticated ? (
            <>
              <label className="flex cursor-pointer items-center gap-2.5 text-xs text-slate-400 select-none">
                <input
                  type="checkbox"
                  checked={revokeTelegram}
                  onChange={(e) => setRevokeTelegram(e.target.checked)}
                  className="h-4 w-4 rounded border-white/20 bg-[#090B0F] accent-rose-500"
                />
                <span>Cabut otorisasi perangkat juga di server Telegram (auth.LogOut)</span>
              </label>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleReconnect}
                  disabled={reconnecting}
                  className="inline-flex h-10 items-center gap-2 rounded-lg border border-white/10 px-4 text-xs font-medium text-slate-200 transition-colors hover:bg-white/[0.04] disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${reconnecting ? 'animate-spin' : ''}`} />
                  <span>Periksa Koneksi</span>
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={loggingOut}
                  className="inline-flex h-10 items-center gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-4 text-xs font-medium text-rose-300 transition-colors hover:bg-rose-500/20 disabled:opacity-50 whitespace-nowrap"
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
            <div className="flex flex-wrap items-center justify-between gap-4">
              <p className="text-xs text-slate-400">
                Belum ada akun Telegram yang terhubung pada sesi server ini.
              </p>
              <Link
                to="/login"
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-sky-500 px-4 text-xs font-semibold text-[#04131E] transition-colors hover:bg-sky-400 whitespace-nowrap"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Masuk di /login</span>
              </Link>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
