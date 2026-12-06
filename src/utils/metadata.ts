import * as cheerio from 'cheerio';
import { ExtractedMetadata } from '../types.ts';
import { ensureIndonesianTitle } from './translator.ts';
import { scanHtmlForM3u8AndMedia } from './m3u8-detector.ts';
import { normalizeMediaUrl } from './url-extractor.ts';
import { logger } from '../logger.ts';

export async function extractHtmlMetadata(html: string, pageUrl: string): Promise<ExtractedMetadata> {
  const meta: ExtractedMetadata = {};
  const thumbnailCandidates: string[] = [];
  const addThumbnailCandidate = (value?: string) => {
    if (!value) return;
    const normalized = normalizeMediaUrl(value, pageUrl);
    if (normalized && !thumbnailCandidates.includes(normalized)) thumbnailCandidates.push(normalized);
  };
  let pageHeadingTitle = '';

  try {
    const parsedUrl = new URL(pageUrl);
    meta.domain = parsedUrl.hostname.replace(/^www\./, '');
    meta.source = pageUrl;
  } catch {
    meta.domain = '';
    meta.source = pageUrl;
  }

  try {
    const $ = cheerio.load(html);
    pageHeadingTitle = $('h1').first().text().replace(/\s+/g, ' ').trim();

    // 1. JSON-LD metadata (Priority 3: Extractor thumbnail)
    $('script[type="application/ld+json"]').each((_, el) => {
      try {
        const text = $(el).html() || '';
        const json = JSON.parse(text);
        const candidates = Array.isArray(json) ? json : [json];

        for (const item of candidates) {
          if (item['@type'] === 'VideoObject' || item['video']) {
            const video = item['@type'] === 'VideoObject' ? item : item.video;
            if (!meta.originalTitle && video.name) {
              meta.originalTitle = String(video.name).trim();
            }
            if (!meta.description && video.description) {
              meta.description = String(video.description).trim();
            }
            if (video.thumbnailUrl) {
              const thumbnailUrls = Array.isArray(video.thumbnailUrl) ? video.thumbnailUrl : [video.thumbnailUrl];
              for (const thumbnailUrl of thumbnailUrls) addThumbnailCandidate(String(thumbnailUrl));
              if (!meta.extractorThumbnail) meta.extractorThumbnail = normalizeMediaUrl(String(thumbnailUrls[0]), pageUrl) || String(thumbnailUrls[0]);
            }
            if (!meta.duration && video.duration) {
              // Parse ISO 8601 duration e.g. PT1M30S
              const match = String(video.duration).match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
              if (match) {
                const h = parseInt(match[1] || '0', 10);
                const m = parseInt(match[2] || '0', 10);
                const s = parseInt(match[3] || '0', 10);
                meta.duration = h * 3600 + m * 60 + s;
              }
            }
          }
        }
      } catch {
        // Ignore JSON-LD parse errors
      }
    });

    // 2. OpenGraph & Twitter tags (Priority 2: ogImage)
    const ogTitle = $('meta[property="og:title"]').attr('content') || $('meta[name="twitter:title"]').attr('content');
    const ogDesc = $('meta[property="og:description"]').attr('content') || $('meta[name="twitter:description"]').attr('content');
    const ogImage = $('meta[property="og:image"], meta[property="og:image:secure_url"], meta[name="twitter:image"], meta[name="twitter:image:src"], meta[itemprop="thumbnailUrl"], meta[itemprop="image"]')
      .map((_, el) => $(el).attr('content') || $(el).attr('value') || '')
      .get()
      .find(Boolean);
    $('meta[property="og:image"], meta[property="og:image:secure_url"], meta[name="twitter:image"], meta[name="twitter:image:src"], meta[itemprop="thumbnailUrl"], meta[itemprop="image"]').each((_, el) => {
      addThumbnailCandidate($(el).attr('content') || $(el).attr('value'));
    });
    $('link[rel="image_src"], link[as="image"][href]').each((_, el) => addThumbnailCandidate($(el).attr('href')));
    const ogSite = $('meta[property="og:site_name"]').attr('content');

    if (!meta.originalTitle && ogTitle) {
      meta.originalTitle = ogTitle.trim();
    }
    if (!meta.description && ogDesc) {
      meta.description = ogDesc.trim();
    }
    if (ogImage) {
      meta.ogImage = normalizeMediaUrl(ogImage, pageUrl) || ogImage.trim();
    }
    if (ogSite && !meta.domain) {
      meta.domain = ogSite.trim();
    }

    // 3. HTML Title & standard meta tags
    if (!meta.originalTitle) {
      const titleTag = $('title').text();
      if (titleTag) {
        meta.originalTitle = titleTag.trim();
      }
    }
    if (!meta.description) {
      const metaDesc = $('meta[name="description"]').attr('content');
      if (metaDesc) {
        meta.description = metaDesc.trim();
      }
    }

    // The visible page heading is usually the actual video title; metadata tags often add a generic prefix or site branding.
    if (pageHeadingTitle) {
      meta.originalTitle = pageHeadingTitle;
    }

    // 4. Video & Source element attributes (Priority 1: sourceThumbnail)
    $('video').each((_, el) => {
      const poster = $(el).attr('poster') || $(el).attr('data-poster') || $(el).attr('data-poster-url');
      if (poster) {
        addThumbnailCandidate(poster);
        if (!meta.sourceThumbnail) meta.sourceThumbnail = normalizeMediaUrl(poster, pageUrl) || poster;
      }
    });

    // 5. Deep Scan for player configurations & script posters
    const deepScan = scanHtmlForM3u8AndMedia(html, pageUrl);
    for (const thumbnailUrl of deepScan.sourceThumbnails) addThumbnailCandidate(thumbnailUrl);
    if (!meta.sourceThumbnail && deepScan.sourceThumbnail) {
      meta.sourceThumbnail = deepScan.sourceThumbnail;
    }

    meta.thumbnailCandidates = Array.from(new Set([meta.sourceThumbnail, meta.ogImage, ...thumbnailCandidates, meta.extractorThumbnail].filter((url): url is string => Boolean(url))));

    // Resolve unified thumbnail candidate according to strict user priorities:
    // 1. Thumbnail source
    // 2. OpenGraph image
    // 3. Extractor thumbnail
    meta.thumbnail = meta.sourceThumbnail || meta.ogImage || meta.extractorThumbnail;

  } catch (err: any) {
    logger.warn('Error parsing HTML metadata:', err.message || err);
  }

  // Clean up title
  if (meta.originalTitle) {
    meta.originalTitle = meta.originalTitle
      .replace(/\s*[-|–—]\s*(YouTube|Twitter|X|Vimeo|TikTok|Dailymotion|Twitch).*$/i, '')
      .trim();
  }

  // Translate foreign title to Indonesian
  if (meta.originalTitle) {
    const trans = await ensureIndonesianTitle(meta.originalTitle);
    meta.translatedTitle = trans.translatedTitle;
    meta.detectedLanguage = trans.detectedLanguage;
    meta.translationStatus = trans.translationStatus;
  }

  return meta;
}
