import React, { useMemo, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { useAuth } from '../context/AuthContext';
import { cn } from '../lib/utils';

type StatusFilter = 'all' | 'ready' | 'standby';

function describeEngine(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes('direct')) {
    return 'Parser HTTP cepat untuk manifest .m3u8, kontainer .mp4, serta pemindaian HTML dengan Cheerio.';
  }
  if (lower.includes('playwright')) {
    return 'Browser headless Chromium untuk mengintersepsi permintaan XHR/fetch dan URL stream tersembunyi.';
  }
  if (lower.includes('streamlink')) {
    return 'Ekstraktor streaming CLI untuk siaran langsung dan VOD HLS dengan prioritas maksimal 480p.';
  }
  if (lower.includes('yt-dlp')) {
    return 'Ekstraktor universal untuk 1.000+ portal video dengan penggabungan fragmen otomatis.';
  }
  if (lower.includes('aria2')) {
    return 'Pengunduh paralel multi-koneksi untuk mempercepat pengambilan segmen dan berkas video.';
  }
  if (lower.includes('ffmpeg')) {
    return 'Perakitan segmen .ts langsung dan remux MP4 faststart tanpa transcoding ulang berat.';
  }
  return 'Percobaan ulang heuristik terhadap kandidat media sekunder yang ditemukan pada tahap sebelumnya.';
}

export function EnginesPage() {
  const { engines, enginesLoading, refreshEngines } = useAuth();
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const list = engines?.engines || [];
    return list.filter((e) => {
      if (filter === 'ready' && !e.available) return false;
      if (filter === 'standby' && e.available) return false;
      if (query.trim()) {
        const q = query.toLowerCase();
        return (
          e.name.toLowerCase().includes(q) ||
          describeEngine(e.name).toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [engines, filter, query]);

  return (
    <AppShell
      action={
        <button
          type="button"
          onClick={() => void refreshEngines()}
          disabled={enginesLoading}
          className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-black transition-colors hover:bg-white/90 disabled:opacity-60 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={cn('h-3.5 w-3.5', enginesLoading && 'animate-spin')} />
          <span>Uji Ulang</span>
        </button>
      }
    >
      <div className="space-y-4">
        {/* Top Summary Card */}
        <section className="rounded-[24px] border border-white/[0.06] bg-[#141416] p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-[#8E8E93]">Pipeline Orchestrator</p>
              <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
                Lapisan Engine Fallback
              </h1>
            </div>
            <span className="font-mono text-xs font-semibold tabular-nums text-[#30D158]">
              {engines ? `${engines.ready}/${engines.total} siap` : 'Memeriksa...'}
            </span>
          </div>

          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-[#0B0B0D] p-1 self-start">
              {(
                [
                  { id: 'all', label: `Semua (${engines?.total ?? 0})` },
                  { id: 'ready', label: `Siap (${engines?.ready ?? 0})` },
                  {
                    id: 'standby',
                    label: `Siaga (${(engines?.total ?? 0) - (engines?.ready ?? 0)})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={cn(
                    'h-8 rounded-full px-3.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 font-mono tabular-nums',
                    filter === tab.id
                      ? 'bg-white text-black font-semibold'
                      : 'text-[#8E8E93] hover:text-white'
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#636366]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari nama atau fungsi engine..."
                className="h-10 w-full rounded-full border border-white/[0.08] bg-[#0B0B0D] pl-10 pr-4 text-xs text-white placeholder:text-[#636366] focus:border-[#0A84FF]"
              />
            </div>
          </div>
        </section>

        {/* Engine Rows Card */}
        <section className="overflow-hidden rounded-[24px] border border-white/[0.06] bg-[#141416]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/[0.07] text-xs font-medium text-[#8E8E93]">
                  <th className="w-20 px-5 py-3.5">Urutan</th>
                  <th className="px-4 py-3.5">Engine</th>
                  <th className="hidden px-4 py-3.5 md:table-cell">Fungsi</th>
                  <th className="w-28 px-5 py-3.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {enginesLoading && !engines ? (
                  Array.from({ length: 6 }).map((_, i) => (
                    <tr key={i} className="h-14">
                      <td className="px-5 py-3"><div className="h-3.5 w-8 rounded bg-white/[0.06]" /></td>
                      <td className="px-4 py-3"><div className="h-3.5 w-48 rounded bg-white/[0.06]" /></td>
                      <td className="hidden px-4 py-3 md:table-cell"><div className="h-3.5 w-80 rounded bg-white/[0.06]" /></td>
                      <td className="px-5 py-3 text-right"><div className="ml-auto h-3.5 w-14 rounded bg-white/[0.06]" /></td>
                    </tr>
                  ))
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-5 py-12 text-center text-sm text-[#8E8E93]">
                      Tidak ada engine yang sesuai dengan filter pencarian.
                    </td>
                  </tr>
                ) : (
                  filtered.map((eng, idx) => (
                    <tr key={eng.name} className="transition-colors hover:bg-white/[0.02]">
                      <td className="px-5 py-4 font-mono text-xs tabular-nums text-[#8E8E93]">
                        {String(idx + 1).padStart(2, '0')}
                      </td>
                      <td className="px-4 py-4">
                        <p className="text-sm font-semibold text-white">{eng.name}</p>
                        <p className="mt-1 text-xs text-[#8E8E93] md:hidden">
                          {describeEngine(eng.name)}
                        </p>
                      </td>
                      <td className="hidden max-w-md px-4 py-4 text-xs leading-relaxed text-[#8E8E93] md:table-cell">
                        {describeEngine(eng.name)}
                      </td>
                      <td className="px-5 py-4 text-right font-mono text-xs font-semibold">
                        <span className={eng.available ? 'text-[#30D158]' : 'text-[#8E8E93]'}>
                          {eng.available ? 'Siap' : 'Siaga'}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
