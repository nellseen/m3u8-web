import React from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, Copy, LogIn, SearchCode } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '../components/AppShell';
import { useAuth } from '../context/AuthContext';
import { cn, formatDuration } from '../lib/utils';

const BOT_COMMANDS = [
  { cmd: 'dl <url>', desc: 'Ekstrak stream HLS/M3U8, remux maks. 480p, dan unggah ke channel target.' },
  { cmd: 'channel <id>', desc: 'Ubah TARGET_CHANNEL_ID (@namachannel atau -100xxxxxxxxxx).' },
  { cmd: 'status', desc: 'Tampilkan slot worker aktif, antrian tertunda, dan progres unduhan.' },
  { cmd: 'ping', desc: 'Uji latensi koneksi MTProto akun userbot ke server Telegram.' },
  { cmd: 'help', desc: 'Tampilkan daftar perintah userbot beserta contoh penggunaan.' },
];

export function DashboardPage() {
  const { authState, status, health, engines, loading } = useAuth();

  const prefix = authState?.runtime.commandPrefix || '.';
  const isAuthenticated = Boolean(authState?.authenticated && authState?.user);
  const activeCount = status?.concurrency.activeJobsCount ?? 0;
  const maxConcurrent = status?.concurrency.maxConcurrent ?? authState?.runtime.maxConcurrentJobs ?? 2;
  const pendingCount = status?.concurrency.pendingQueueCount ?? 0;
  const readyEngines = engines?.ready ?? 0;
  const totalEngines = engines?.total ?? 7;

  const chartData = (engines?.engines || []).map((eng, i) => ({
    label: `E${i + 1}`,
    fullName: eng.name,
    statusVal: eng.available ? 1 : 0.22,
    available: eng.available,
  }));

  const copyCommand = async (fullCmd: string) => {
    try {
      await navigator.clipboard.writeText(fullCmd);
      toast.success(`Disalin: ${fullCmd}`);
    } catch {
      toast.error('Tidak dapat mengakses clipboard.');
    }
  };

  return (
    <AppShell
      action={
        isAuthenticated ? (
          <Link
            to="/inspector"
            className="inline-flex h-9 items-center gap-2 rounded-lg bg-sky-500 px-3.5 text-xs font-semibold text-[#04131E] transition-colors hover:bg-sky-400 whitespace-nowrap shrink-0"
          >
            <SearchCode className="h-3.5 w-3.5" />
            <span>Inspeksi URL</span>
          </Link>
        ) : (
          <Link
            to="/login"
            className="inline-flex h-9 items-center gap-2 rounded-lg bg-sky-500 px-3.5 text-xs font-semibold text-[#04131E] transition-colors hover:bg-sky-400 whitespace-nowrap shrink-0"
          >
            <LogIn className="h-3.5 w-3.5" />
            <span>Masuk Telegram</span>
          </Link>
        )
      }
    >
      <div className="space-y-8">
        {/* Header Summary */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-white sm:text-3xl">
              Ringkasan Operasional
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-slate-400">
              <span>
                {isAuthenticated && authState?.user
                  ? `Akun: ${[authState.user.firstName, authState.user.lastName].filter(Boolean).join(' ')}${authState.user.username ? ` (@${authState.user.username})` : ''}`
                  : 'Mode pemantauan · Akun Telegram belum masuk'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-xs tabular-nums">
                Uptime {health ? formatDuration(health.uptimeSeconds) : '–'}
              </span>
            </p>
          </div>
          {!isAuthenticated && (
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-400 hover:text-sky-300 whitespace-nowrap shrink-0"
            >
              <span>Lanjutkan ke halaman login</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>

        {/* 4-Column Flat Metric Strip (Single-Elevation, Zero Nested Cards) */}
        <section
          aria-label="Metrik sistem langsung"
          className="grid grid-cols-1 divide-y divide-white/[0.08] rounded-xl border border-white/[0.08] bg-[#10131A] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x"
        >
          <div className="p-5 sm:border-b sm:border-r sm:border-white/[0.08] lg:border-b-0 lg:border-r-0">
            <p className="text-xs text-slate-400">Status Userbot</p>
            <p
              className={cn(
                'mt-2 font-display text-xl font-semibold',
                isAuthenticated ? 'text-emerald-400' : 'text-amber-400'
              )}
            >
              {loading ? 'Memuat...' : isAuthenticated ? 'Terhubung' : 'Belum Masuk'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {authState?.apiConfigured ? 'API server siap' : 'Perlu API ID & Hash'}
            </p>
          </div>

          <div className="p-5 sm:border-b sm:border-white/[0.08] lg:border-b-0">
            <p className="text-xs text-slate-400">Slot Worker Aktif</p>
            <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-white">
              {activeCount} / {maxConcurrent}
            </p>
            <p className="mt-1 font-mono text-xs tabular-nums text-slate-500">
              {pendingCount} menunggu antrian
            </p>
          </div>

          <div className="p-5 sm:border-r sm:border-white/[0.08] lg:border-r-0">
            <p className="text-xs text-slate-400">Engine Fallback Siap</p>
            <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-white">
              {readyEngines} / {totalEngines}
            </p>
            <p className="mt-1 text-xs text-slate-500">Hasil deteksi biner aktual</p>
          </div>

          <div className="p-5">
            <p className="text-xs text-slate-400">Target Channel</p>
            <p className="mt-2 truncate font-mono text-lg font-semibold text-white">
              {authState?.targetChannelId || 'Belum Diatur'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {authState?.targetChannelConfigured ? 'Pengiriman otomatis aktif' : 'Wajib sebelum unggah'}
            </p>
          </div>
        </section>

        {/* Queue Table + Real Engine Availability Chart */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Active Jobs Data Grid */}
          <section className="rounded-xl border border-white/[0.08] bg-[#10131A] lg:col-span-7">
            <div className="flex items-center justify-between gap-4 border-b border-white/[0.08] px-5 py-4">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Antrian Unduhan Aktif
                </h2>
                <p className="text-xs text-slate-400">
                  Data langsung dari endpoint <code className="font-mono">/status</code>
                </p>
              </div>
              <span className="font-mono text-xs tabular-nums text-slate-400">
                {activeCount} berjalan
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-white/[0.06] text-xs font-medium text-slate-400">
                    <th className="px-5 py-3">ID Tugas</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Engine</th>
                    <th className="px-5 py-3 text-right">Durasi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {loading ? (
                    Array.from({ length: 3 }).map((_, i) => (
                      <tr key={i} className="h-11">
                        <td className="px-5 py-2.5"><div className="h-3.5 w-20 rounded bg-white/[0.05]" /></td>
                        <td className="px-4 py-2.5"><div className="h-3.5 w-24 rounded bg-white/[0.05]" /></td>
                        <td className="px-4 py-2.5"><div className="h-3.5 w-28 rounded bg-white/[0.05]" /></td>
                        <td className="px-5 py-2.5 text-right"><div className="ml-auto h-3.5 w-10 rounded bg-white/[0.05]" /></td>
                      </tr>
                    ))
                  ) : (status?.activeJobs || []).length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-5 py-12 text-center">
                        <p className="text-sm font-medium text-slate-300">
                          Belum ada unduhan yang berjalan
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          Kirim tautan video atau perintah{' '}
                          <code className="font-mono text-slate-300">{prefix}dl &lt;url&gt;</code> di
                          Telegram setelah masuk.
                        </p>
                        {!isAuthenticated && (
                          <div className="mt-4">
                            <Link
                              to="/login"
                              className="inline-flex h-9 items-center gap-2 rounded-lg border border-white/10 px-4 text-xs font-medium text-slate-200 transition-colors hover:bg-white/[0.05]"
                            >
                              <LogIn className="h-3.5 w-3.5" />
                              <span>Masuk Akun Telegram</span>
                            </Link>
                          </div>
                        )}
                      </td>
                    </tr>
                  ) : (
                    status!.activeJobs.map((job) => (
                      <tr
                        key={job.id}
                        className="h-11 transition-colors hover:bg-white/[0.02]"
                      >
                        <td className="px-5 py-2.5 font-mono text-xs text-sky-400">
                          {job.id.slice(0, 12)}
                        </td>
                        <td className="px-4 py-2.5 text-xs text-slate-200">
                          {job.status}
                          {job.progressPercent !== null ? ` (${job.progressPercent}%)` : ''}
                        </td>
                        <td className="px-4 py-2.5 text-xs text-slate-400">
                          {job.activeEngine || 'Menentukan rute'}
                        </td>
                        <td className="px-5 py-2.5 text-right font-mono text-xs tabular-nums text-slate-300">
                          {formatDuration(job.elapsedSeconds)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Recharts Live Engine Availability Matrix */}
          <section className="flex flex-col rounded-xl border border-white/[0.08] bg-[#10131A] lg:col-span-5">
            <div className="flex items-center justify-between gap-4 border-b border-white/[0.08] px-5 py-4">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Kesiapan Lapisan Engine
                </h2>
                <p className="text-xs text-slate-400">Biru: Siap · Abu: Siaga</p>
              </div>
              <Link
                to="/engines"
                className="text-xs font-medium text-sky-400 hover:text-sky-300 whitespace-nowrap shrink-0"
              >
                Detail
              </Link>
            </div>

            <div className="flex-1 p-5">
              <div className="h-[220px] w-full">
                {chartData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 8, right: 4, left: -28, bottom: 0 }}>
                      <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fill: '#94A3B8', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                        axisLine={{ stroke: 'rgba(255,255,255,0.08)' }}
                        tickLine={false}
                      />
                      <YAxis
                        domain={[0, 1]}
                        ticks={[0, 1]}
                        tickFormatter={(v) => (v === 1 ? 'On' : 'Off')}
                        tick={{ fill: '#64748B', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: 'rgba(255,255,255,0.03)' }}
                        content={({ active, payload }) => {
                          if (!active || !payload || !payload.length) return null;
                          const row = payload[0].payload as (typeof chartData)[number];
                          return (
                            <div className="rounded-lg border border-white/15 bg-[#090B0F] px-3 py-2 text-xs shadow-xl">
                              <p className="font-medium text-white">{row.fullName}</p>
                              <p
                                className={cn(
                                  'mt-0.5',
                                  row.available ? 'text-emerald-400' : 'text-amber-400'
                                )}
                              >
                                Status: {row.available ? 'Siap digunakan' : 'Siaga / biner tidak ditemukan'}
                              </p>
                            </div>
                          );
                        }}
                      />
                      <Bar dataKey="statusVal" radius={[4, 4, 0, 0]} maxBarSize={32}>
                        {chartData.map((entry, idx) => (
                          <Cell
                            key={`cell-${idx}`}
                            fill={entry.available ? '#0EA5E9' : '#334155'}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-slate-500">
                    Memeriksa ketersediaan engine...
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>

        {/* Telegram Commands Reference */}
        <section className="rounded-xl border border-white/[0.08] bg-[#10131A]">
          <div className="flex items-center justify-between gap-4 border-b border-white/[0.08] px-5 py-4">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Perintah Userbot Telegram
              </h2>
              <p className="text-xs text-slate-400">
                Kirim melalui Saved Messages atau chat privat. Klik baris untuk menyalin.
              </p>
            </div>
            <span className="font-mono text-xs text-slate-400">Prefix: {prefix}</span>
          </div>

          <div className="divide-y divide-white/[0.06]">
            {BOT_COMMANDS.map((item) => {
              const fullCmd = `${prefix}${item.cmd}`;
              return (
                <button
                  key={item.cmd}
                  type="button"
                  onClick={() => void copyCommand(fullCmd)}
                  className="flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition-colors hover:bg-white/[0.03]"
                >
                  <div className="flex min-w-0 flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-5">
                    <span className="w-40 shrink-0 font-mono text-xs font-medium text-sky-400">
                      {fullCmd}
                    </span>
                    <span className="text-xs text-slate-300">{item.desc}</span>
                  </div>
                  <Copy className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
