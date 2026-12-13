import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  ChevronRight,
  Clock,
  Copy,
  Cpu,
  Layers,
  Play,
  Radio,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '../components/AppShell';
import { DetailSheetModal } from '../components/DetailSheetModal';
import { useAuth } from '../context/AuthContext';
import { cn, formatDuration } from '../lib/utils';

const BOT_COMMANDS = [
  { cmd: 'dl <url>', desc: 'Ekstrak HLS/M3U8, remux maks. 480p, unggah ke channel target.' },
  { cmd: 'channel <id>', desc: 'Atur TARGET_CHANNEL_ID (@namachannel atau -100xxxxxxxxxx).' },
  { cmd: 'status', desc: 'Pantau slot worker aktif dan antrian unduhan.' },
  { cmd: 'ping', desc: 'Uji latensi MTProto akun userbot ke server Telegram.' },
  { cmd: 'help', desc: 'Tampilkan daftar lengkap perintah userbot.' },
];

type ActiveSheet = null | 'engines' | 'workers' | 'capacity';

export function DashboardPage() {
  const { authState, status, health, engines, loading, operatorToken, openUnlockModal } =
    useAuth();
  const [activeSheet, setActiveSheet] = useState<ActiveSheet>(null);
  const [kpiPage, setKpiPage] = useState<0 | 1>(0);

  const prefix = authState?.runtime.commandPrefix || '.';
  const isAuthenticated = Boolean(authState?.authenticated && authState?.user);
  const activeCount = status?.concurrency.activeJobsCount ?? 0;
  const maxConcurrent =
    status?.concurrency.maxConcurrent ?? authState?.runtime.maxConcurrentJobs ?? 2;
  const pendingCount = status?.concurrency.pendingQueueCount ?? 0;
  const readyEngines = engines?.ready ?? 0;
  const totalEngines = engines?.total ?? 7;
  const readyPct = totalEngines > 0 ? Math.round((readyEngines / totalEngines) * 100) : 0;
  const timeoutSec = authState?.runtime.downloadTimeoutSeconds ?? 900;
  const timeoutMin = Math.round(timeoutSec / 60);

  const engineChartData = useMemo(() => {
    const list = engines?.engines || [];
    if (list.length === 0) {
      return Array.from({ length: 7 }).map((_, i) => ({
        label: `E${i + 1}`,
        shortName: `Lapis ${i + 1}`,
        fullName: `Engine ${i + 1}`,
        score: 0,
        available: false,
      }));
    }
    return list.map((eng, i) => ({
      label: `E${i + 1}`,
      shortName: eng.name.split(' ')[0] || `E${i + 1}`,
      fullName: eng.name,
      score: eng.available ? 100 : 28,
      available: eng.available,
    }));
  }, [engines]);

  // Smooth capacity curve across the 7 fallback layers
  const areaChartData = useMemo(() => {
    let cumulative = 0;
    return engineChartData.map((item, idx) => {
      cumulative += item.available ? 1 : 0;
      const pct = Math.round(((cumulative / Math.max(1, engineChartData.length)) * 100));
      return {
        label: item.label,
        name: item.fullName,
        value: Math.max(12, pct),
        isLast: idx === engineChartData.length - 1,
      };
    });
  }, [engineChartData]);

  // 30-cell Bento Matrix matching the 3x10 dot grid in the reference
  const matrixCells = useMemo(() => {
    const list = engines?.engines || [];
    return Array.from({ length: 30 }).map((_, idx) => {
      if (idx < list.length) {
        return {
          id: idx,
          title: list[idx].name,
          state: list[idx].available ? ('active' as const) : ('muted' as const),
          isFocus: false,
        };
      }
      if (idx === 29) {
        return {
          id: idx,
          title: isAuthenticated ? 'Sesi Userbot Aktif' : 'Menunggu Login Telegram',
          state: isAuthenticated ? ('active' as const) : ('focus' as const),
          isFocus: true,
        };
      }
      // Represent worker concurrency & pipeline health slots
      const workerSlotIdx = idx - list.length;
      if (workerSlotIdx < maxConcurrent) {
        return {
          id: idx,
          title:
            workerSlotIdx < activeCount
              ? `Worker #${workerSlotIdx + 1} sedang mengunduh`
              : `Worker #${workerSlotIdx + 1} siap`,
          state: workerSlotIdx < activeCount ? ('active' as const) : ('semi' as const),
          isFocus: false,
        };
      }
      const healthOn = health?.status === 'healthy' && idx % 3 !== 2;
      return {
        id: idx,
        title: healthOn ? 'Pipeline siap' : 'Cadangan',
        state: healthOn ? ('semi' as const) : ('muted' as const),
        isFocus: false,
      };
    });
  }, [engines, isAuthenticated, maxConcurrent, activeCount, health]);

  const copyCommand = async (fullCmd: string) => {
    try {
      await navigator.clipboard.writeText(fullCmd);
      toast.success(`Disalin: ${fullCmd}`);
    } catch {
      toast.error('Tidak dapat mengakses clipboard.');
    }
  };

  const userDisplayName =
    isAuthenticated && authState?.user
      ? authState.user.username
        ? `@${authState.user.username}`
        : [authState.user.firstName, authState.user.lastName].filter(Boolean).join(' ') || 'Userbot'
      : 'TeleStream';

  const uptimeLabel = health ? formatDuration(health.uptimeSeconds) : '00:00';

  return (
    <AppShell
      action={
        <Link
          to={isAuthenticated ? '/inspector' : '/login'}
          className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-black transition-colors hover:bg-white/90 whitespace-nowrap shrink-0"
        >
          <Play className="h-3 w-3 fill-black" />
          <span>{isAuthenticated ? 'Inspeksi' : 'Masuk'}</span>
        </Link>
      }
    >
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12 lg:items-start">
        {/* LEFT COLUMN (Hero + Channel & Commands) */}
        <div className="space-y-3.5 lg:col-span-5">
          {/* HERO CARD — Exact Dashed Title Box + White Pill CTA */}
          <section className="rounded-[24px] border border-white/[0.06] bg-[#141416] p-5">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-[#8E8E93]">
                {isAuthenticated ? 'Sesi aktif' : 'Hari ini'}
              </span>
              <span
                className={cn(
                  'font-mono text-xs font-medium tabular-nums',
                  isAuthenticated ? 'text-[#30D158]' : 'text-[#8E8E93]'
                )}
              >
                {loading ? 'Memuat...' : isAuthenticated ? 'Terhubung' : 'Siaga'}
              </span>
            </div>

            <div className="mt-3">
              <div className="inline-block rounded-2xl border-[1.5px] border-dashed border-white/25 px-4 py-2">
                <h1 className="font-display text-3xl font-bold tracking-tight text-white sm:text-[34px] leading-none">
                  {userDisplayName}
                </h1>
              </div>
              <p className="mt-2.5 text-sm text-[#8E8E93]">
                HLS, M3U8, Remux 480p
              </p>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#8E8E93]">
              <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                <Clock className="h-3.5 w-3.5 text-[#636366]" />
                ~{timeoutMin} mnt batas
              </span>
              <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                <Layers className="h-3.5 w-3.5 text-[#636366]" />
                {totalEngines} engine
              </span>
            </div>

            <Link
              to={isAuthenticated ? '/inspector' : '/login'}
              className="mt-5 flex h-13 w-full items-center justify-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-black transition-transform active:scale-[0.985] hover:bg-white/92"
            >
              <Play className="h-3.5 w-3.5 fill-black" />
              <span>{isAuthenticated ? 'Mulai Inspeksi URL' : 'Hubungkan Telegram'}</span>
            </Link>
          </section>

          {/* BOTTOM FULL-WIDTH / CHANNEL & COMMAND CARD */}
          <section className="rounded-[24px] border border-white/[0.06] bg-[#141416] p-5">
            <Link
              to="/settings"
              className="flex items-center justify-between gap-3 group"
            >
              <div className="flex items-center gap-2 text-xs font-medium text-[#8E8E93]">
                <Radio className="h-3.5 w-3.5" />
                <span>Target Channel</span>
              </div>
              <ChevronRight className="h-4 w-4 text-[#636366] transition-transform group-hover:translate-x-0.5 group-hover:text-white" />
            </Link>

            <div className="mt-2.5 flex items-baseline justify-between gap-3">
              <p className="truncate font-display text-2xl font-bold tracking-tight text-white">
                {authState?.targetChannelId || 'Belum diatur'}
              </p>
              <span
                className={cn(
                  'shrink-0 font-mono text-xs font-medium',
                  authState?.targetChannelConfigured ? 'text-[#30D158]' : 'text-amber-400'
                )}
              >
                {authState?.targetChannelConfigured ? 'Aktif' : 'Wajib'}
              </span>
            </div>

            <p className="mt-1 text-xs text-[#8E8E93]">
              Perintah cepat userbot (ketuk untuk menyalin) · Prefix{' '}
              <span className="font-mono text-white">{prefix}</span>
            </p>

            <div className="mt-4 divide-y divide-white/[0.06] border-t border-white/[0.06]">
              {BOT_COMMANDS.map((item) => {
                const fullCmd = `${prefix}${item.cmd}`;
                return (
                  <button
                    key={item.cmd}
                    type="button"
                    onClick={() => void copyCommand(fullCmd)}
                    className="flex w-full items-center justify-between gap-3 py-3 text-left transition-colors hover:bg-white/[0.02]"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="font-mono text-xs font-semibold text-white">
                        {fullCmd}
                      </span>
                      <p className="mt-0.5 truncate text-[11px] text-[#8E8E93]">{item.desc}</p>
                    </div>
                    <Copy className="h-3.5 w-3.5 shrink-0 text-[#636366]" />
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN (3 KPI Cards + 30-Slot Matrix + 2 Bento Charts + Active Jobs) */}
        <div className="space-y-3.5 lg:col-span-7">
          {/* 3-COLUMN KPI STRIP — Tap to open Detail Sheet, with toggleable KPI set */}
          <section aria-label="Metrik utama">
            <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={() => setActiveSheet('engines')}
                className="flex flex-col justify-between rounded-[22px] border border-white/[0.06] bg-[#141416] p-4 text-left transition-colors hover:border-white/[0.14]"
              >
                <div className="flex items-center justify-between gap-1">
                  <Layers className="h-4 w-4 text-[#636366]" />
                  <span className="font-mono text-[11px] font-semibold tabular-nums text-[#30D158]">
                    {readyPct}%
                  </span>
                </div>
                <div className="mt-4">
                  <p className="font-display text-2xl font-bold tracking-tight tabular-nums text-white sm:text-[28px]">
                    {kpiPage === 0 ? `${readyEngines}/${totalEngines}` : totalEngines}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#8E8E93]">
                    {kpiPage === 0 ? 'engine siap' : 'lapisan'}
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setActiveSheet('workers')}
                className="flex flex-col justify-between rounded-[22px] border border-white/[0.06] bg-[#141416] p-4 text-left transition-colors hover:border-white/[0.14]"
              >
                <div className="flex items-center justify-between gap-1">
                  <Cpu className="h-4 w-4 text-[#636366]" />
                  <span className="font-mono text-[11px] font-semibold tabular-nums text-[#30D158]">
                    {pendingCount} antri
                  </span>
                </div>
                <div className="mt-4">
                  <p className="font-display text-2xl font-bold tracking-tight tabular-nums text-white sm:text-[28px]">
                    {kpiPage === 0 ? `${activeCount}/${maxConcurrent}` : maxConcurrent}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#8E8E93]">
                    {kpiPage === 0 ? 'worker aktif' : 'maks slot'}
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setActiveSheet('capacity')}
                className="flex flex-col justify-between rounded-[22px] border border-white/[0.06] bg-[#141416] p-4 text-left transition-colors hover:border-white/[0.14]"
              >
                <div className="flex items-center justify-between gap-1">
                  <ShieldCheck className="h-4 w-4 text-[#636366]" />
                  <span className="font-mono text-[11px] font-semibold tabular-nums text-[#30D158]">
                    {authState?.apiConfigured ? 'API ok' : 'API off'}
                  </span>
                </div>
                <div className="mt-4">
                  <p className="font-display text-2xl font-bold tracking-tight tabular-nums text-white sm:text-[28px]">
                    {kpiPage === 0 ? uptimeLabel : `${timeoutSec}s`}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#8E8E93]">
                    {kpiPage === 0 ? 'uptime' : 'batas waktu'}
                  </p>
                </div>
              </button>
            </div>

            {/* Subtle 2-dot KPI pager matching the video's swipe between page 1 & page 2 */}
            <div className="mt-2 flex items-center justify-center gap-1.5">
              <button
                type="button"
                onClick={() => setKpiPage(0)}
                aria-label="Tampilkan ringkasan metrik 1"
                className={cn(
                  'h-1.5 rounded-full transition-all',
                  kpiPage === 0 ? 'w-4 bg-white' : 'w-1.5 bg-white/25 hover:bg-white/50'
                )}
              />
              <button
                type="button"
                onClick={() => setKpiPage(1)}
                aria-label="Tampilkan ringkasan metrik 2"
                className={cn(
                  'h-1.5 rounded-full transition-all',
                  kpiPage === 1 ? 'w-4 bg-white' : 'w-1.5 bg-white/25 hover:bg-white/50'
                )}
              />
            </div>
          </section>

          {/* 30-SLOT PIPELINE MATRIX CARD — Exact 10x3 Rounded Tile Grid */}
          <section className="rounded-[24px] border border-white/[0.06] bg-[#141416] p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-medium text-white">Matriks kesiapan 30 slot</h2>
              <Link
                to="/engines"
                className="inline-flex items-center gap-1 font-mono text-xs text-[#8E8E93] transition-colors hover:text-white tabular-nums"
              >
                <span>
                  {readyEngines}/{totalEngines} siap
                </span>
                <ChevronRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="mt-4 grid grid-cols-10 gap-1.5 sm:gap-2">
              {matrixCells.map((cell) => (
                <button
                  key={cell.id}
                  type="button"
                  title={cell.title}
                  onClick={() => setActiveSheet('engines')}
                  className={cn(
                    'h-6 rounded-[7px] transition-transform active:scale-95 sm:h-7',
                    cell.state === 'active' && 'bg-white',
                    cell.state === 'semi' && 'bg-[#3A3A3C]',
                    cell.state === 'muted' && 'bg-[#222225]',
                    cell.state === 'focus' && 'bg-[#222225]',
                    cell.isFocus && 'border-2 border-[#0A84FF]'
                  )}
                  aria-label={cell.title}
                />
              ))}
            </div>
          </section>

          {/* 2-COLUMN BENTO CHARTS (Area Chart + Bar Chart — clickable to open frosted sheets) */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            {/* LEFT CHART CARD: Smooth Monochrome Area Chart */}
            <button
              type="button"
              onClick={() => setActiveSheet('capacity')}
              className="flex flex-col rounded-[24px] border border-white/[0.06] bg-[#141416] p-5 text-left transition-colors hover:border-white/[0.14]"
            >
              <div className="flex w-full items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8E8E93]">
                  <Activity className="h-3.5 w-3.5" />
                  <span>Kapasitas</span>
                </span>
                <ChevronRight className="h-4 w-4 text-[#636366]" />
              </div>

              <div className="mt-2.5 flex items-baseline gap-2">
                <span className="font-display text-2xl font-bold tracking-tight tabular-nums text-white">
                  {readyPct}%
                </span>
                <span className="text-xs font-medium text-[#8E8E93]">siap</span>
                <span className="ml-auto font-mono text-[11px] font-semibold tabular-nums text-[#30D158]">
                  +{readyEngines} aktif
                </span>
              </div>

              <div className="mt-3 h-24 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={areaChartData} margin={{ top: 8, right: 6, left: 6, bottom: 0 }}>
                    <defs>
                      <linearGradient id="oledAreaFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#FFFFFF" stopOpacity={0.28} />
                        <stop offset="100%" stopColor="#FFFFFF" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <Area
                      type="monotone"
                      dataKey="value"
                      stroke="#E5E5EA"
                      strokeWidth={2}
                      fill="url(#oledAreaFill)"
                      dot={(props: any) => {
                        if (!props.payload?.isLast) return <g key={props.index} />;
                        return (
                          <circle
                            key={props.index}
                            cx={props.cx}
                            cy={props.cy}
                            r={4}
                            fill="#FFFFFF"
                            stroke="#141416"
                            strokeWidth={2}
                          />
                        );
                      }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </button>

            {/* RIGHT CHART CARD: Vertical Rounded-Top Bar Chart */}
            <button
              type="button"
              onClick={() => setActiveSheet('engines')}
              className="flex flex-col rounded-[24px] border border-white/[0.06] bg-[#141416] p-5 text-left transition-colors hover:border-white/[0.14]"
            >
              <div className="flex w-full items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8E8E93]">
                  <Layers className="h-3.5 w-3.5" />
                  <span>Lapisan</span>
                </span>
                <ChevronRight className="h-4 w-4 text-[#636366]" />
              </div>

              <div className="mt-2.5 flex items-baseline gap-2">
                <span className="font-display text-2xl font-bold tracking-tight tabular-nums text-white">
                  {readyEngines}
                </span>
                <span className="text-xs font-medium text-[#8E8E93]">siap</span>
                <span className="ml-auto font-mono text-[11px] font-semibold tabular-nums text-[#30D158]">
                  {totalEngines} total
                </span>
              </div>

              <div className="mt-3 h-24 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={engineChartData} margin={{ top: 6, right: 0, left: 0, bottom: 0 }}>
                    <XAxis
                      dataKey="label"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: '#636366', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                      dy={4}
                    />
                    <Bar dataKey="score" radius={[6, 6, 3, 3]} maxBarSize={22}>
                      {engineChartData.map((entry, idx) => (
                        <Cell
                          key={`bar-${idx}`}
                          fill={entry.available ? '#D1D1D6' : '#2C2C2E'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </button>
          </div>

          {/* ACTIVE DOWNLOAD JOBS COMPACT CARD */}
          <section className="rounded-[24px] border border-white/[0.06] bg-[#141416] p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-medium text-white">Antrian aktif</h2>
              <span className="font-mono text-xs tabular-nums text-[#8E8E93]">
                {activeCount} berjalan · {pendingCount} antri
              </span>
            </div>

            {loading ? (
              <div className="mt-4 space-y-2.5">
                <div className="h-10 rounded-xl bg-white/[0.04]" />
                <div className="h-10 rounded-xl bg-white/[0.04]" />
              </div>
            ) : (status?.activeJobs || []).length === 0 ? (
              <div className="mt-4 flex flex-col items-start justify-between gap-3 border-t border-white/[0.06] pt-4 sm:flex-row sm:items-center">
                <p className="text-xs leading-relaxed text-[#8E8E93]">
                  Belum ada unduhan berjalan. Kirim{' '}
                  <code className="font-mono text-white">{prefix}dl &lt;url&gt;</code> di Telegram
                  setelah akun terhubung.
                </p>
                {!isAuthenticated && (
                  <Link
                    to="/login"
                    className="inline-flex h-9 shrink-0 items-center justify-center rounded-full border border-white/[0.12] px-4 text-xs font-medium text-white transition-colors hover:bg-white/[0.06] whitespace-nowrap"
                  >
                    Masuk Telegram
                  </Link>
                )}
              </div>
            ) : (
              <div className="mt-3 divide-y divide-white/[0.06] border-t border-white/[0.06]">
                {status!.activeJobs.map((job) => (
                  <div
                    key={job.id}
                    className="flex items-center justify-between gap-4 py-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-mono font-medium text-white">{job.id.slice(0, 14)}</p>
                      <p className="mt-0.5 truncate text-[11px] text-[#8E8E93]">
                        {job.activeEngine || 'Menentukan rute'} · {job.status}
                        {job.progressPercent !== null ? ` (${job.progressPercent}%)` : ''}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono tabular-nums text-[#30D158]">
                      {formatDuration(job.elapsedSeconds)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* FROSTED-GLASS DETAIL SHEETS (Exact match to video frames 00:01 & 00:04) */}
      <DetailSheetModal
        open={activeSheet === 'engines'}
        onClose={() => setActiveSheet(null)}
        eyebrow="ORCHESTRATOR FALLBACK"
        metricValue={`${readyEngines} / ${totalEngines}`}
        metricDelta={`${readyPct}%`}
        subtitle="engine siap dijalankan"
        description={`${readyEngines} biner & ekstraktor terverifikasi aktif dari ${totalEngines} lapisan kaskade otomatis.`}
        footerLabel="Ringkasan cepat · Ketuk Detail di halaman Engine"
        locked={!operatorToken}
        onLockClick={() => openUnlockModal()}
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs text-[#8E8E93]">
            <span>Ketersediaan per lapisan</span>
            <Link
              to="/engines"
              onClick={() => setActiveSheet(null)}
              className="font-medium text-white hover:underline"
            >
              Buka daftar
            </Link>
          </div>
          <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={engineChartData} margin={{ top: 10, right: 4, left: -24, bottom: 0 }}>
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#8E8E93', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                />
                <YAxis
                  domain={[0, 100]}
                  ticks={[0, 50, 100]}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#636366', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                />
                <Bar dataKey="score" radius={[8, 8, 4, 4]} maxBarSize={32}>
                  {engineChartData.map((entry, idx) => (
                    <Cell
                      key={`sheet-bar-${idx}`}
                      fill={entry.available ? '#D1D1D6' : '#2C2C2E'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </DetailSheetModal>

      <DetailSheetModal
        open={activeSheet === 'capacity'}
        onClose={() => setActiveSheet(null)}
        eyebrow="TELEMETRI SERVER"
        metricValue={`${readyPct}%`}
        metricDelta={`+${readyEngines} siap`}
        subtitle="cakupan lapisan pipeline"
        description={`Server aktif selama ${uptimeLabel}. Batas waktu tugas ${timeoutSec} detik dengan remux maksimal 480p.`}
        footerLabel="Ringkasan cepat · Endpoint /health & /api/engines"
        locked={!operatorToken}
        onLockClick={() => openUnlockModal()}
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs text-[#8E8E93]">
            <span>Kurva kesiapan kaskade</span>
            <span className="font-mono tabular-nums text-white">{readyEngines} / {totalEngines}</span>
          </div>
          <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={areaChartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="sheetAreaFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#FFFFFF" stopOpacity={0.3} />
                    <stop offset="100%" stopColor="#FFFFFF" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#8E8E93', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                />
                <YAxis
                  domain={[0, 100]}
                  ticks={[0, 50, 100]}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#636366', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                />
                <Area
                  type="monotone"
                  dataKey="value"
                  stroke="#FFFFFF"
                  strokeWidth={2.2}
                  fill="url(#sheetAreaFill)"
                  dot={{ r: 3, fill: '#FFFFFF', strokeWidth: 0 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </DetailSheetModal>

      <DetailSheetModal
        open={activeSheet === 'workers'}
        onClose={() => setActiveSheet(null)}
        eyebrow="KONKURENSI WORKER"
        metricValue={`${activeCount} / ${maxConcurrent}`}
        metricDelta={`${pendingCount} antri`}
        subtitle="slot unduhan paralel"
        description={`Maksimal ${maxConcurrent} proses berjalan bersamaan dengan isolasi direktori sementara per tugas.`}
        footerLabel="Ringkasan cepat · Endpoint /status"
        locked={!operatorToken}
        onLockClick={() => openUnlockModal()}
      >
        <div className="space-y-2 text-xs">
          <div className="flex items-center justify-between text-[#8E8E93]">
            <span>Status worker saat ini</span>
            <span className="font-mono text-white">
              {activeCount === 0 ? 'Semua slot siaga' : `${activeCount} sedang berjalan`}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-2">
            {Array.from({ length: maxConcurrent }).map((_, idx) => {
              const job = status?.activeJobs?.[idx];
              return (
                <div
                  key={idx}
                  className="rounded-xl border border-white/[0.07] bg-[#161618] p-3"
                >
                  <p className="font-mono text-[11px] text-[#8E8E93]">Slot #{idx + 1}</p>
                  <p className="mt-1 truncate font-medium text-white">
                    {job ? job.id.slice(0, 10) : 'Siaga'}
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] text-[#30D158]">
                    {job ? job.status : 'Tersedia'}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </DetailSheetModal>
    </AppShell>
  );
}
