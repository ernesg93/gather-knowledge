import {
  canonicalizeYouTubePlaylistUrl,
  canonicalizeYouTubeVideoUrl,
  classifyYouTubeUrl,
  getPrivateOrDynamicPlaylistMessage,
  isValidYouTubePlaylistId,
  isValidYouTubeVideoId,
} from '../src/services/youtubeUtils.ts';
import type {
  YouTubeMetadataResponse,
  YouTubePlaylistMetadata,
  YouTubeVideoMetadata,
} from '../src/types.ts';

const MAX_PLAYLIST_VIDEOS = 100;
const FETCH_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
};

function decodeEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    });
}

function readRunsText(obj: unknown): string {
  if (!obj || typeof obj !== 'object') return '';
  const record = obj as Record<string, unknown>;
  if (typeof record.simpleText === 'string') return record.simpleText.trim();
  if (Array.isArray(record.runs)) {
    return record.runs
      .map((r) => (r && typeof r === 'object' && typeof (r as { text?: unknown }).text === 'string'
        ? (r as { text: string }).text
        : ''))
      .join('')
      .trim();
  }
  return '';
}

function extractBalancedJsonObject(source: string, marker: string): string | null {
  const idx = source.indexOf(marker);
  if (idx < 0) return null;
  const start = source.indexOf('{', idx + marker.length);
  if (start < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  const limit = Math.min(source.length, start + 2_500_000);

  for (let i = start; i < limit; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return source.slice(start, i + 1);
      }
    }
  }
  return null;
}

function collectNodesByKey(root: unknown, targetKey: string, out: unknown[] = [], depth = 0): unknown[] {
  if (!root || typeof root !== 'object' || depth > 24) return out;
  if (Array.isArray(root)) {
    for (const item of root) {
      collectNodesByKey(item, targetKey, out, depth + 1);
    }
    return out;
  }
  const obj = root as Record<string, unknown>;
  if (Object.prototype.hasOwnProperty.call(obj, targetKey)) {
    out.push(obj[targetKey]);
  }
  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') {
      collectNodesByKey(val, targetKey, out, depth + 1);
    }
  }
  return out;
}

async function fetchSingleVideoMetadata(videoId: string): Promise<{
  valid: boolean;
  video?: YouTubeVideoMetadata;
  warning?: string;
  error?: string;
}> {
  if (!isValidYouTubeVideoId(videoId)) {
    return { valid: false, error: 'Identificador de video inválido.' };
  }

  const canonicalUrl = canonicalizeYouTubeVideoUrl(videoId);
  const oembedEndpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;

  try {
    const res = await fetch(oembedEndpoint, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
      };
      return {
        valid: true,
        video: {
          videoId,
          canonicalUrl,
          title: data.title?.trim() || `Video de YouTube (${videoId})`,
          channelName: data.author_name?.trim() || undefined,
          thumbnailUrl: data.thumbnail_url || undefined,
        },
      };
    }

    // 401/403 from oEmbed often means embedding is disabled even when the video is public.
    // Fall back to watch HTML check to distinguish public non-embeddable videos from private/deleted ones.
    if (res.status === 401 || res.status === 403 || res.status === 404) {
      const watchRes = await fetch(canonicalUrl, {
        headers: FETCH_HEADERS,
        signal: AbortSignal.timeout(7000),
      });
      if (watchRes.ok) {
        const html = (await watchRes.text()).slice(0, 800_000);
        const ogTitleMatch = html.match(/<meta\s+property=["']og:title["']\s+content=["']([^"']+)["']/i);
        const rawTitle = ogTitleMatch?.[1] ? decodeEntities(ogTitleMatch[1].trim()) : '';

        const statusMatch = html.match(/"playabilityStatus"\s*:\s*\{\s*"status"\s*:\s*"([^"]+)"/);
        const playability = statusMatch?.[1];
        if (playability === 'ERROR' || playability === 'LOGIN_REQUIRED' || playability === 'UNPLAYABLE') {
          return {
            valid: false,
            error:
              playability === 'LOGIN_REQUIRED'
                ? 'Este video es privado o requiere iniciar sesión para verse.'
                : 'Este video de YouTube no está disponible o fue eliminado.',
          };
        }

        if (rawTitle) {
          const channelMatch = html.match(/"ownerChannelName"\s*:\s*"([^"]+)"/);
          return {
            valid: true,
            video: {
              videoId,
              canonicalUrl,
              title: rawTitle,
              channelName: channelMatch?.[1] ? decodeEntities(channelMatch[1]) : undefined,
            },
            warning:
              res.status === 401 || res.status === 403
                ? 'Video público detectado (inserción desactivada por el creador).'
                : undefined,
          };
        }
      }

      return {
        valid: false,
        error:
          res.status === 404
            ? 'No se encontró ningún video público con ese enlace de YouTube.'
            : 'El video es privado o no permite lectura pública.',
      };
    }
  } catch {
    return {
      valid: true,
      video: {
        videoId,
        canonicalUrl,
        title: `Video de YouTube (${videoId})`,
      },
      warning: 'No se pudo prevalidar en YouTube en este momento, pero el formato del enlace es válido.',
    };
  }

  return {
    valid: true,
    video: {
      videoId,
      canonicalUrl,
      title: `Video de YouTube (${videoId})`,
    },
  };
}

async function fetchPlaylistViaRss(playlistId: string): Promise<YouTubePlaylistMetadata | null> {
  const feedUrl = `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(playlistId)}`;
  try {
    const res = await fetch(feedUrl, {
      headers: { 'User-Agent': FETCH_HEADERS['User-Agent'], Accept: 'application/atom+xml,application/xml,text/xml' },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return null;
    const xml = (await res.text()).slice(0, 1_000_000);

    const feedTitleMatch = xml.match(/<feed[\s\S]*?<title>([\s\S]*?)<\/title>/i);
    const feedAuthorMatch = xml.match(/<feed[\s\S]*?<author>\s*<name>([\s\S]*?)<\/name>/i);
    const playlistTitle = feedTitleMatch?.[1]
      ? decodeEntities(feedTitleMatch[1].trim())
      : `Playlist de YouTube (${playlistId})`;
    const channelName = feedAuthorMatch?.[1]
      ? decodeEntities(feedAuthorMatch[1].trim())
      : undefined;

    const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/gi)];
    const seenIds = new Set<string>();
    const videos: YouTubeVideoMetadata[] = [];

    for (let i = 0; i < entries.length && videos.length < MAX_PLAYLIST_VIDEOS; i++) {
      const entry = entries[i][1];
      const videoIdMatch = entry.match(/<yt:videoId>([A-Za-z0-9_-]{11})<\/yt:videoId>/i);
      const videoId = videoIdMatch?.[1];
      if (!videoId || !isValidYouTubeVideoId(videoId) || seenIds.has(videoId)) continue;
      seenIds.add(videoId);

      const titleMatch = entry.match(/<title>([\s\S]*?)<\/title>/i);
      const authorMatch = entry.match(/<author>\s*<name>([\s\S]*?)<\/name>/i);
      videos.push({
        videoId,
        canonicalUrl: canonicalizeYouTubeVideoUrl(videoId),
        title: titleMatch?.[1] ? decodeEntities(titleMatch[1].trim()) : `Video ${i + 1}`,
        channelName: authorMatch?.[1] ? decodeEntities(authorMatch[1].trim()) : channelName,
        index: videos.length + 1,
      });
    }

    if (videos.length === 0) return null;
    return {
      playlistId,
      playlistUrl: canonicalizeYouTubePlaylistUrl(playlistId),
      title: playlistTitle,
      channelName,
      totalReportedCount: videos.length,
      videos,
    };
  } catch {
    return null;
  }
}

async function fetchPlaylistMetadata(playlistId: string): Promise<{
  valid: boolean;
  playlist?: YouTubePlaylistMetadata;
  warning?: string;
  error?: string;
}> {
  if (!isValidYouTubePlaylistId(playlistId)) {
    return { valid: false, error: 'Identificador de playlist inválido.' };
  }

  const privateOrDynamicMsg = getPrivateOrDynamicPlaylistMessage(playlistId);
  if (privateOrDynamicMsg) {
    return { valid: false, error: privateOrDynamicMsg };
  }

  const playlistUrl = canonicalizeYouTubePlaylistUrl(playlistId);

  try {
    const res = await fetch(playlistUrl, {
      headers: FETCH_HEADERS,
      signal: AbortSignal.timeout(10000),
    });

    if (res.ok) {
      const html = (await res.text()).slice(0, 2_500_000);
      const jsonStr =
        extractBalancedJsonObject(html, 'var ytInitialData = ') ??
        extractBalancedJsonObject(html, 'window["ytInitialData"] = ');

      if (jsonStr) {
        const data = JSON.parse(jsonStr) as Record<string, unknown>;

        // Check YouTube alerts (deleted, private, or non-existent playlist)
        const alerts = collectNodesByKey(data, 'alertRenderer') as Array<{
          type?: string;
          text?: unknown;
        }>;
        const alertText = alerts
          .map((a) => readRunsText(a?.text))
          .filter(Boolean)
          .join(' ');

        const metadataTitle =
          (data.metadata as { playlistMetadataRenderer?: { title?: string } } | undefined)
            ?.playlistMetadataRenderer?.title?.trim() || '';

        const pageHeader = (
          data.header as
            | {
                pageHeaderRenderer?: {
                  pageTitle?: string;
                  content?: {
                    pageHeaderViewModel?: {
                      title?: { dynamicTextViewModel?: { text?: { content?: string } } };
                      metadata?: {
                        contentMetadataViewModel?: {
                          metadataRows?: Array<{
                            metadataParts?: Array<{
                              text?: { content?: string };
                              avatarStack?: {
                                avatarStackViewModel?: { text?: { content?: string } };
                              };
                            }>;
                          }>;
                        };
                      };
                    };
                  };
                };
              }
            | undefined
        )?.pageHeaderRenderer;

        const headerRenderers = collectNodesByKey(data, 'playlistHeaderRenderer') as Array<{
          title?: unknown;
          ownerText?: unknown;
          numVideosText?: unknown;
          byline?: Array<{ playlistBylineRenderer?: { text?: unknown } }>;
        }>;
        const header = headerRenderers[0];

        const pageHeaderTitle =
          pageHeader?.content?.pageHeaderViewModel?.title?.dynamicTextViewModel?.text?.content?.trim() ||
          pageHeader?.pageTitle?.trim() ||
          '';

        const title =
          metadataTitle ||
          pageHeaderTitle ||
          readRunsText(header?.title) ||
          `Playlist de YouTube (${playlistId})`;

        const pageHeaderRows =
          pageHeader?.content?.pageHeaderViewModel?.metadata?.contentMetadataViewModel?.metadataRows ??
          [];
        const rawPageChannel =
          pageHeaderRows[0]?.metadataParts?.[0]?.avatarStack?.avatarStackViewModel?.text?.content?.trim() ||
          '';
        const cleanedPageChannel = rawPageChannel.replace(/^(by|de)\s+/i, '').trim();

        const channelName =
          cleanedPageChannel ||
          readRunsText(header?.ownerText) ||
          (collectNodesByKey(data, 'videoOwnerRenderer')[0]
            ? readRunsText(
                (collectNodesByKey(data, 'videoOwnerRenderer')[0] as { title?: unknown })?.title
              )
            : '') ||
          undefined;

        const seenIds = new Set<string>();
        const videos: YouTubeVideoMetadata[] = [];

        const extractVideosFromTree = (root: unknown) => {
          // 1. Modern YouTube (2025/2026+) lockupViewModel
          const lockups = collectNodesByKey(root, 'lockupViewModel') as Array<{
            contentId?: string;
            contentType?: string;
            metadata?: {
              lockupMetadataViewModel?: {
                title?: { content?: string };
                metadata?: {
                  contentMetadataViewModel?: {
                    metadataRows?: Array<{
                      metadataParts?: Array<{ text?: { content?: string } }>;
                    }>;
                  };
                };
              };
            };
          }>;

          for (const lv of lockups) {
            if (!lv || typeof lv !== 'object') continue;
            if (lv.contentType && lv.contentType !== 'LOCKUP_CONTENT_TYPE_VIDEO') continue;
            const vid = lv.contentId;
            if (!isValidYouTubeVideoId(vid) || seenIds.has(vid)) continue;

            const rawTitle = lv.metadata?.lockupMetadataViewModel?.title?.content?.trim() || '';
            if (
              rawTitle === '[Private video]' ||
              rawTitle === '[Deleted video]' ||
              rawTitle === '[Video privado]' ||
              rawTitle === '[Video eliminado]'
            ) {
              continue;
            }

            seenIds.add(vid);
            const firstRowParts =
              lv.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel
                ?.metadataRows?.[0]?.metadataParts ?? [];
            const lockupChannel = firstRowParts
              .map((p) => p?.text?.content?.trim())
              .filter(Boolean)
              .join(' ');
            const badge = collectNodesByKey(lv, 'thumbnailBadgeViewModel')[0] as
              | { text?: string }
              | undefined;
            const durationText =
              typeof badge?.text === 'string' && /^\d[\d:]+$/.test(badge.text.trim())
                ? badge.text.trim()
                : undefined;

            videos.push({
              videoId: vid,
              canonicalUrl: canonicalizeYouTubeVideoUrl(vid),
              title: rawTitle || `Video ${videos.length + 1}`,
              channelName: lockupChannel || channelName,
              durationText,
              index: videos.length + 1,
            });
            if (videos.length >= MAX_PLAYLIST_VIDEOS) return;
          }

          // 2. Classic playlistVideoRenderer fallback
          const videoRenderers = collectNodesByKey(root, 'playlistVideoRenderer') as Array<{
            videoId?: string;
            title?: unknown;
            shortBylineText?: unknown;
            lengthText?: unknown;
            index?: unknown;
            isPlayable?: boolean;
            thumbnail?: { thumbnails?: Array<{ url?: string }> };
          }>;

          for (const vr of videoRenderers) {
            if (!vr || typeof vr !== 'object') continue;
            if (vr.isPlayable === false) continue;
            const vid = vr.videoId;
            if (!isValidYouTubeVideoId(vid) || seenIds.has(vid)) continue;

            const rawTitle = readRunsText(vr.title);
            if (
              rawTitle === '[Private video]' ||
              rawTitle === '[Deleted video]' ||
              rawTitle === '[Video privado]' ||
              rawTitle === '[Video eliminado]'
            ) {
              continue;
            }

            seenIds.add(vid);
            const indexNum = Number(readRunsText(vr.index));
            videos.push({
              videoId: vid,
              canonicalUrl: canonicalizeYouTubeVideoUrl(vid),
              title: rawTitle || `Video ${videos.length + 1}`,
              channelName: readRunsText(vr.shortBylineText) || channelName,
              durationText: readRunsText(vr.lengthText) || undefined,
              thumbnailUrl: vr.thumbnail?.thumbnails?.[0]?.url,
              index: Number.isFinite(indexNum) && indexNum > 0 ? indexNum : videos.length + 1,
            });
            if (videos.length >= MAX_PLAYLIST_VIDEOS) return;
          }
        };

        extractVideosFromTree(data.contents ?? data);

        // Parse reported total count (from pageHeaderRenderer or playlistHeaderRenderer)
        let totalReportedStr =
          readRunsText(header?.numVideosText) ||
          readRunsText(header?.byline?.[0]?.playlistBylineRenderer?.text);
        if (!totalReportedStr) {
          for (const row of pageHeaderRows) {
            for (const part of row.metadataParts ?? []) {
              const txt = part?.text?.content?.trim() || '';
              if (/\d+[\d.,]*\s*(videos?|vídeos?)/i.test(txt)) {
                totalReportedStr = txt;
                break;
              }
            }
            if (totalReportedStr) break;
          }
        }

        const totalMatch = totalReportedStr.match(/(\d[\d.,]*)/);
        const parsedTotal = totalMatch
          ? Number(totalMatch[1].replace(/[.,]/g, ''))
          : undefined;
        const totalReportedCount =
          parsedTotal && Number.isFinite(parsedTotal) && parsedTotal >= videos.length
            ? parsedTotal
            : videos.length;

        // Fetch continuation pages if playlist has >100 items and continuation token is present
        const apiKeyMatch = html.match(/"INNERTUBE_API_KEY"\s*:\s*"([A-Za-z0-9_-]+)"/);
        const apiKey = apiKeyMatch?.[1];
        let nextTree: unknown = data.contents ?? data;
        let contRounds = 0;

        while (
          apiKey &&
          videos.length < MAX_PLAYLIST_VIDEOS &&
          totalReportedCount > videos.length &&
          contRounds < 3
        ) {
          contRounds++;
          const contItems = collectNodesByKey(nextTree, 'continuationItemViewModel') as Array<{
            continuationCommand?: {
              innertubeCommand?: {
                continuationCommand?: { token?: string };
              };
            };
          }>;
          const legacyContItems = collectNodesByKey(nextTree, 'continuationEndpoint') as Array<{
            continuationCommand?: { token?: string };
          }>;
          const token =
            contItems[0]?.continuationCommand?.innertubeCommand?.continuationCommand?.token ||
            legacyContItems[0]?.continuationCommand?.token;
          if (!token) break;

          try {
            const contRes = await fetch(
              `https://www.youtube.com/youtubei/v1/browse?key=${encodeURIComponent(apiKey)}`,
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'User-Agent': FETCH_HEADERS['User-Agent'],
                },
                body: JSON.stringify({
                  context: {
                    client: {
                      clientName: 'WEB',
                      clientVersion: '2.20261101.00.00',
                      hl: 'es',
                    },
                  },
                  continuation: token,
                }),
                signal: AbortSignal.timeout(8000),
              }
            );
            if (!contRes.ok) break;
            const contJson = (await contRes.json()) as unknown;
            const prevCount = videos.length;
            extractVideosFromTree(contJson);
            if (videos.length === prevCount) break;
            nextTree = contJson;
          } catch {
            break;
          }
        }

        const finalTotalReported = Math.max(totalReportedCount, videos.length);

        if (videos.length > 0) {
          const truncated = finalTotalReported > videos.length;
          return {
            valid: true,
            playlist: {
              playlistId,
              playlistUrl,
              title,
              channelName,
              totalReportedCount: finalTotalReported,
              truncated,
              videos,
            },
            warning: truncated
              ? `Se cargaron los primeros ${videos.length} de ${finalTotalReported} videos públicos de la playlist (límite máximo por lote).`
              : undefined,
          };
        }

        if (alertText) {
          return {
            valid: false,
            error: `YouTube informó que la playlist no está disponible: "${alertText}". Verifica que sea pública o no listada.`,
          };
        }
      }
    }
  } catch {
    // Fall through to Atom XML feed fallback
  }

  const rssFallback = await fetchPlaylistViaRss(playlistId);
  if (rssFallback) {
    return {
      valid: true,
      playlist: rssFallback,
      warning:
        'Metadatos leídos mediante el feed RSS oficial de YouTube (hasta los 15 videos más recientes de la lista).',
    };
  }

  return {
    valid: false,
    error:
      'No se pudieron obtener videos públicos de esta playlist. Asegúrate de que el enlace corresponda a una lista pública o no listada (no privada).',
  };
}

export async function processYouTubeMetadata(
  rawUrl: string,
  mode: 'auto' | 'video_only' | 'playlist' = 'auto'
): Promise<YouTubeMetadataResponse> {
  const classification = classifyYouTubeUrl(rawUrl);

  if (!classification.isYouTube) {
    return {
      valid: false,
      kind: 'video',
      canonicalUrl: rawUrl.trim(),
      error: 'La URL proporcionada no pertenece a YouTube.',
    };
  }

  if (classification.kind === 'invalid_youtube') {
    return {
      valid: false,
      kind: 'video',
      canonicalUrl: rawUrl.trim(),
      error: classification.validationError || 'Enlace de YouTube inválido.',
    };
  }

  if (
    (classification.kind === 'playlist' || mode === 'playlist') &&
    classification.playlistId
  ) {
    const playlistRes = await fetchPlaylistMetadata(classification.playlistId);
    return {
      valid: playlistRes.valid,
      kind: classification.kind === 'video_in_playlist' ? 'video_in_playlist' : 'playlist',
      canonicalUrl: classification.canonicalPlaylistUrl || rawUrl.trim(),
      playlist: playlistRes.playlist,
      warning: playlistRes.warning,
      error: playlistRes.error,
    };
  }

  if (classification.kind === 'video_in_playlist' && classification.videoId && classification.playlistId) {
    if (mode === 'video_only') {
      const videoRes = await fetchSingleVideoMetadata(classification.videoId);
      return {
        valid: videoRes.valid,
        kind: 'video_in_playlist',
        canonicalUrl: classification.canonicalVideoUrl || rawUrl.trim(),
        video: videoRes.video,
        warning: videoRes.warning,
        error: videoRes.error,
      };
    }

    const [videoRes, playlistRes] = await Promise.all([
      fetchSingleVideoMetadata(classification.videoId),
      fetchPlaylistMetadata(classification.playlistId),
    ]);
    return {
      valid: videoRes.valid || playlistRes.valid,
      kind: 'video_in_playlist',
      canonicalUrl: classification.canonicalVideoUrl || rawUrl.trim(),
      video: videoRes.video,
      playlist: playlistRes.playlist,
      warning: playlistRes.warning || videoRes.warning,
      error: !videoRes.valid && !playlistRes.valid ? videoRes.error || playlistRes.error : undefined,
    };
  }

  if (classification.videoId) {
    const videoRes = await fetchSingleVideoMetadata(classification.videoId);
    return {
      valid: videoRes.valid,
      kind: 'video',
      canonicalUrl: classification.canonicalVideoUrl || rawUrl.trim(),
      video: videoRes.video,
      warning: videoRes.warning,
      error: videoRes.error,
    };
  }

  return {
    valid: false,
    kind: 'video',
    canonicalUrl: rawUrl.trim(),
    error: 'No se pudo identificar un video o playlist válida en el enlace.',
  };
}
