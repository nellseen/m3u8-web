import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, Play, SearchCode } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '../components/AppShell';
import { api, AnalyzeUrlResponse, ApiError } from '../lib/api';

const PRESETS = [
  {
    label: 'HLS M3U8',
    url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
  },
  {
    label: 'Direct MP4',
    url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
  },
  {
    label: 'DASH MPD',
    url: 'https://dash.akamaized.net/akamai/bbb_30fps/bbb_30fps.mpd',
  },
  {
    label: 'Halaman Web',
    url: 'https://vimeo.com/76979871',
  },
];

const formSchema = z.object({
  url: z
    .string()
    .trim()
    .min(8, 'Masukkan URL HTTP/HTTPS yang valid.')
    .max(2048, 'URL maksimal 2048 karakter.')
    .refine(
      (v) => {
        try {
          const parsed = new URL(v);
          return parsed.protocol === 'http:' || parsed.protocol === 'https:';
        } catch {
          return false;
        }
      },
      { message: 'URL harus diawali http:// atau https://.' }
    ),
});

export function InspectorPage() {
  const [result, setResult] = useState<AnalyzeUrlResponse | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: { url: PRESETS[0].url },
  });

  const runAnalysis = async (url: string) => {
    try {
      const data = await api.analyzeUrl(url);
      setResult(data);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal menganalisis URL.');
    }
  };

  const onSubmit = async (values: z.infer<typeof formSchema>) => {
    await runAnalysis(values.url);
  };

  const routeSummary = result
    ? result.isDirectM3u8
      ? {
          title: 'Manifest HLS Langsung (.m3u8)',
          tone: 'text-[#30D158]',
          steps: [
            'Direct / HLS Detection mengenali manifest .m3u8 tanpa membuka browser.',
            'Parser memilih varian resolusi sumber terbaik maksimal 480p.',
            'FFmpeg HLS Direct merakit segmen .ts dan remux ke MP4 faststart.',
            'Video dikirim ke TARGET_CHANNEL_ID lengkap dengan thumbnail JPEG.',
          ],
        }
      : result.isDirectVideo
        ? {
            title: 'Berkas Video Langsung',
            tone: 'text-white',
            steps: [
              'Direct HTTP Stream mengunduh kontainer media secara langsung.',
              'FFprobe memverifikasi codec, durasi, dan dimensi video.',
              'Remux MP4 faststart disiapkan untuk pemutar native Telegram.',
              'Video diunggah ke TARGET_CHANNEL_ID dengan dukungan streaming.',
            ],
          }
        : result.isDirectMpd
          ? {
              title: 'Manifest MPEG-DASH (.mpd)',
              tone: 'text-amber-400',
              steps: [
                'URL dikenali sebagai manifest DASH (.mpd).',
                'yt-dlp / Streamlink menangani pemilihan stream video & audio maks. 480p.',
                'FFmpeg menggabungkan trek ke kontainer MP4 faststart.',
                'Unggah otomatis ke TARGET_CHANNEL_ID.',
              ],
            }
          : {
              title: 'Halaman Web / Stream Dinamis',
              tone: 'text-amber-400',
              steps: [
                'Engine 1 (Cheerio) memindai tag video, atribut data-*, dan konfigurasi script.',
                'Engine 2 (Playwright + Chromium) menyadap permintaan XHR/fetch untuk .m3u8 tersembunyi.',
                'Engine 3 (Streamlink) dan Engine 4 (yt-dlp) menjadi cadangan untuk 1.000+ domain.',
                'Engine 5 (FFmpeg) & Engine 6 (Secondary Retry) menyelesaikan perakitan akhir.',
              ],
            }
    : null;

  return (
    <AppShell>
      <div className="space-y-4">
        {/* Form Card */}
        <section className="rounded-[24px] border border-white/[0.06] bg-[#141416] p-5 sm:p-6">
          <p className="text-xs font-medium text-[#8E8E93]">Diagnostik Rute</p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Inspektor Rute URL
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-[#8E8E93]">
            Uji bagaimana backend <code className="font-mono text-white">POST /api/analyze-url</code>{' '}
            mengklasifikasikan tautan sebelum dikirim ke Telegram.
          </p>

          <form onSubmit={handleSubmit(onSubmit)} className="mt-5 space-y-4" noValidate>
            <div>
              <label htmlFor="inspect-url" className="mb-1.5 block text-xs font-medium text-[#8E8E93]">
                URL Video atau Manifest HLS
              </label>
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <input
                  id="inspect-url"
                  type="url"
                  placeholder="https://example.com/playlist.m3u8"
                  {...register('url')}
                  className="h-12 min-w-0 flex-1 rounded-2xl border border-white/[0.08] bg-[#0B0B0D] px-4 font-mono text-xs text-white placeholder:text-[#636366] focus:border-[#0A84FF]"
                />
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-white px-6 text-xs font-semibold text-black transition-colors hover:bg-white/90 disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  {isSubmitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5 fill-black" />
                  )}
                  <span>Analisis Rute</span>
                </button>
              </div>
              {errors.url && (
                <p className="mt-1.5 text-xs text-rose-400">{errors.url.message}</p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-xs text-[#636366]">Contoh:</span>
              {PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setValue('url', p.url, { shouldValidate: true });
                    void runAnalysis(p.url);
                  }}
                  className="h-8 rounded-full border border-white/[0.08] bg-[#0B0B0D] px-3.5 font-mono text-xs text-[#8E8E93] transition-colors hover:border-white/25 hover:text-white whitespace-nowrap shrink-0"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </form>
        </section>

        {/* Analysis Result */}
        {result && routeSummary ? (
          <section className="rounded-[24px] border border-white/[0.06] bg-[#141416] divide-y divide-white/[0.06]">
            <div className="flex flex-col gap-1 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
              <div>
                <p className={`font-display text-xl font-bold ${routeSummary.tone}`}>
                  {routeSummary.title}
                </p>
                <p className="mt-0.5 break-all font-mono text-xs text-[#8E8E93]">{result.url}</p>
              </div>
              {result.hostname && (
                <span className="font-mono text-xs text-[#8E8E93] shrink-0">
                  {result.hostname}
                </span>
              )}
            </div>

            <div className="grid grid-cols-3 divide-x divide-white/[0.06]">
              <div className="p-4 sm:px-6">
                <p className="text-[11px] text-[#8E8E93]">M3U8</p>
                <p className="mt-1 font-mono text-sm font-semibold text-white">
                  {result.isDirectM3u8 ? 'Ya' : 'Tidak'}
                </p>
              </div>
              <div className="p-4 sm:px-6">
                <p className="text-[11px] text-[#8E8E93]">DASH MPD</p>
                <p className="mt-1 font-mono text-sm font-semibold text-white">
                  {result.isDirectMpd ? 'Ya' : 'Tidak'}
                </p>
              </div>
              <div className="p-4 sm:px-6">
                <p className="text-[11px] text-[#8E8E93]">Video Langsung</p>
                <p className="mt-1 font-mono text-sm font-semibold text-white">
                  {result.isDirectVideo ? 'Ya' : 'Tidak'}
                </p>
              </div>
            </div>

            <div className="p-5 sm:p-6">
              <h2 className="text-xs font-medium text-[#8E8E93]">Urutan Eksekusi Pipeline</h2>
              <ol className="mt-3 space-y-2.5 text-sm text-white">
                {routeSummary.steps.map((stepText, idx) => (
                  <li key={idx} className="flex items-baseline gap-3">
                    <span className="font-mono text-xs tabular-nums text-[#30D158]">
                      0{idx + 1}.
                    </span>
                    <span className="text-xs leading-relaxed text-[#E5E5EA] sm:text-sm">
                      {stepText}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          </section>
        ) : (
          <section className="rounded-[24px] border border-white/[0.06] bg-[#141416] px-6 py-12 text-center">
            <SearchCode className="mx-auto h-7 w-7 text-[#636366]" />
            <p className="mt-3 text-sm font-medium text-white">Belum ada hasil analisis</p>
            <p className="mt-1 text-xs text-[#8E8E93]">
              Masukkan tautan atau pilih salah satu contoh di atas lalu ketuk Analisis Rute.
            </p>
          </section>
        )}
      </div>
    </AppShell>
  );
}
