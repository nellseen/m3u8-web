import * as cheerio from 'cheerio';
import { isM3u8Url, normalizeMediaUrl } from './url-extractor.ts';

export interface HtmlMediaScanResult {
  foundUrls: string[];
  primaryM3u8?: string;
  sourceThumbnail?: string;
  sourceThumbnails: string[];
}

function unescapeCandidate(raw: string): string {
  return raw
    .trim()
    .replace(/^['"`]|['"`]$/g, '')
    .replace(/\\u002f/gi, '/')
    .replace(/\\u003a/gi, ':')
    .replace(/\\u0026/gi, '&')
    .replace(/\\\//g, '/')
    .replace(/&amp;/gi, '&');
}

function isDirectVideoCandidate(url: string): boolean {
  const lower = url.toLowerCase();
  return /\.(mp4|m4v|webm|mkv|mov|ts)(\?|#|$)/i.test(lower);
}

function isLikelyImageUrl(raw: string): boolean {
  const lower = raw.toLowerCase();
  if (lower.startsWith('data:') || lower.startsWith('javascript:')) return false;
  return (
    /\.(jpe?g|png|webp|avif|gif)(\?|#|$)/i.test(lower) ||
    /\/(thumb|thumbnail|poster|cover|preview|image|img)/i.test(lower)
  );
}

function scoreM3u8Url(url: string): number {
  const lower = url.toLowerCase();
  if (/master\.m3u8?(\?|#|$)/i.test(lower)) return 100;
  if (lower.includes('master')) return 85;
  if (/playlist\.m3u8?(\?|#|$)/i.test(lower)) return 70;
  if (/index\.m3u8?(\?|#|$)/i.test(lower)) return 60;
  if (/\.m3u8(\?|#|$)/i.test(lower)) return 50;
  return 30;
}

/**
 * Deep-scans HTML markup, data attributes, inline scripts, and player configs
 * for embedded HLS/M3U8 streams, direct video links, and source poster thumbnails.
 */
export function scanHtmlForM3u8AndMedia(html: string, baseUrl?: string): HtmlMediaScanResult {
  const foundSet = new Set<string>();
  const m3u8Set = new Set<string>();
  const thumbSet = new Set<string>();

  if (!html || typeof html !== 'string') {
    return { foundUrls: [], sourceThumbnails: [] };
  }

  const addMedia = (raw?: string | null, forceHls = false) => {
    if (!raw) return;
    const cleaned = unescapeCandidate(raw);
    if (!cleaned || cleaned.startsWith('data:') || cleaned.startsWith('blob:')) return;
    const normalized = normalizeMediaUrl(cleaned, baseUrl);
    if (!normalized) return;

    if (forceHls || isM3u8Url(normalized)) {
      foundSet.add(normalized);
      m3u8Set.add(normalized);
    } else if (isDirectVideoCandidate(normalized)) {
      foundSet.add(normalized);
    }
  };

  const addThumb = (raw?: string | null) => {
    if (!raw) return;
    const cleaned = unescapeCandidate(raw);
    if (!cleaned || !isLikelyImageUrl(cleaned)) return;
    const normalized = normalizeMediaUrl(cleaned, baseUrl);
    if (normalized) {
      thumbSet.add(normalized);
    }
  };

  try {
    const $ = cheerio.load(html);

    // 1. Video and source tags
    $('video, source').each((_, el) => {
      const $el = $(el);
      const type = ($el.attr('type') || '').toLowerCase();
      const isHlsType = type.includes('mpegurl');

      for (const attr of ['src', 'data-src', 'data-stream', 'data-hls', 'data-file', 'data-url', 'data-video']) {
        addMedia($el.attr(attr), isHlsType);
      }
      for (const attr of ['poster', 'data-poster', 'data-poster-url', 'data-thumb', 'data-thumbnail', 'data-image']) {
        addThumb($el.attr(attr));
      }
    });

    // 2. Arbitrary elements carrying player data-* attributes
    const mediaAttrs = [
      'data-stream',
      'data-m3u8',
      'data-hls',
      'data-video',
      'data-video-url',
      'data-playlist',
      'data-source',
      'data-file',
      'data-src',
    ];
    for (const attr of mediaAttrs) {
      $(`[${attr}]`).each((_, el) => {
        const val = $(el).attr(attr);
        addMedia(val, attr === 'data-m3u8' || attr === 'data-hls');
      });
    }

    const thumbAttrs = ['data-poster', 'data-poster-url', 'data-thumb', 'data-thumbnail', 'data-preview', 'data-cover'];
    for (const attr of thumbAttrs) {
      $(`[${attr}]`).each((_, el) => {
        addThumb($(el).attr(attr));
      });
    }

    // 3. Inline scripts and player setup blocks
    $('script').each((_, el) => {
      const scriptText = $(el).html() || '';
      if (!scriptText) return;

      // hls.loadSource("...") / player.src("...")
      const callRegex = /(?:loadSource|setSrc|src)\s*\(\s*['"`]([^'"`\s]+)['"`]\s*\)/gi;
      let match: RegExpExecArray | null;
      while ((match = callRegex.exec(scriptText)) !== null) {
        addMedia(match[1]);
      }

      // Config keys: file: "...", source: "...", stream: "...", url: "...", hls: "..."
      const mediaKeyRegex =
        /['"]?(?:file|src|source|sources|stream|streamUrl|hls|hlsUrl|m3u8|manifest|manifestUrl|playlist|videoUrl|video_url|url)['"]?\s*[:=]\s*['"`]([^'"`\s]+)['"`]/gi;
      while ((match = mediaKeyRegex.exec(scriptText)) !== null) {
        addMedia(match[1]);
      }

      // Thumbnail config keys: image: "...", poster: "...", thumbnail: "..."
      const thumbKeyRegex =
        /['"]?(?:poster|posterUrl|poster_url|image|img|thumb|thumbnail|thumbnailUrl|thumbnail_url|cover|preview)['"]?\s*[:=]\s*['"`]([^'"`\s]+)['"`]/gi;
      while ((match = thumbKeyRegex.exec(scriptText)) !== null) {
        addThumb(match[1]);
      }

      // Escaped or direct M3U8 URLs inside script text
      const m3u8UrlRegex =
        /(?:https?:(?:\\\/|\/){2}|\/)[^'"`\s<>()\\]+?\.m3u8?(?:\?[^'"`\s<>()]*)?/gi;
      while ((match = m3u8UrlRegex.exec(scriptText)) !== null) {
        addMedia(match[0], true);
      }

      const escapedM3u8Regex =
        /https?:\\\/\\\/[^'"`\s<>()]+?\.m3u8?(?:\?[^'"`\s<>()]*)?/gi;
      while ((match = escapedM3u8Regex.exec(scriptText)) !== null) {
        addMedia(match[0], true);
      }
    });
  } catch {
    // Fallback to raw HTML regex scan below
  }

  // 4. Raw HTML fallback regex for absolute M3U8 URLs
  const rawM3u8Regex = /https?:\/\/[^'"`\s<>()]+?\.m3u8?(?:\?[^'"`\s<>()]*)?/gi;
  let rawMatch: RegExpExecArray | null;
  while ((rawMatch = rawM3u8Regex.exec(html)) !== null) {
    addMedia(rawMatch[0], true);
  }

  const m3u8List = Array.from(m3u8Set).sort((a, b) => scoreM3u8Url(b) - scoreM3u8Url(a));
  const otherList = Array.from(foundSet).filter(u => !m3u8Set.has(u));
  const foundUrls = [...m3u8List, ...otherList];
  const sourceThumbnails = Array.from(thumbSet);

  return {
    foundUrls,
    primaryM3u8: m3u8List[0],
    sourceThumbnail: sourceThumbnails[0],
    sourceThumbnails,
  };
}
