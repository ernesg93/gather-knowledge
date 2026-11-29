import type { YouTubeLinkKind } from '../types.ts';

export interface YouTubeUrlClassification {
  rawUrl: string;
  isYouTube: boolean;
  kind: YouTubeLinkKind;
  videoId?: string;
  playlistId?: string;
  canonicalVideoUrl?: string;
  canonicalPlaylistUrl?: string;
  validationError?: string;
}

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID_REGEX = /^(?:WL|LL|[A-Za-z0-9_-]{8,128})$/i;

export function isYouTubeHost(hostname: string): boolean {
  return YOUTUBE_HOSTS.has(hostname.toLowerCase());
}

export function isValidYouTubeVideoId(id: string | null | undefined): id is string {
  return Boolean(id && VIDEO_ID_REGEX.test(id));
}

export function isValidYouTubePlaylistId(id: string | null | undefined): id is string {
  return Boolean(id && PLAYLIST_ID_REGEX.test(id));
}

export function canonicalizeYouTubeVideoUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
}

export function canonicalizeYouTubePlaylistUrl(playlistId: string): string {
  return `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`;
}

export function classifyYouTubeUrl(rawUrl: string): YouTubeUrlClassification {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      rawUrl: trimmed,
      isYouTube: false,
      kind: 'non_youtube',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      rawUrl: trimmed,
      isYouTube: false,
      kind: 'non_youtube',
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (!isYouTubeHost(host)) {
    return {
      rawUrl: trimmed,
      isYouTube: false,
      kind: 'non_youtube',
    };
  }

  const parts = parsed.pathname.split('/').filter(Boolean);
  const rawListId = parsed.searchParams.get('list')?.trim() || '';
  const hasListParam = parsed.searchParams.has('list');

  let candidateVideoId: string | null = null;
  if (host === 'youtu.be') {
    candidateVideoId = parts[0] ?? null;
  } else if (parsed.pathname === '/watch') {
    candidateVideoId = parsed.searchParams.get('v')?.trim() || null;
  } else if (
    parts[0] === 'shorts' ||
    parts[0] === 'embed' ||
    parts[0] === 'live' ||
    parts[0] === 'v'
  ) {
    candidateVideoId = parts[1] ?? null;
  }

  // Handle /playlist route explicitly
  if (parsed.pathname === '/playlist') {
    if (!rawListId) {
      return {
        rawUrl: trimmed,
        isYouTube: true,
        kind: 'invalid_youtube',
        validationError:
          'Enlace de lista de YouTube incompleto: falta el parámetro de lista (?list=...).',
      };
    }
    if (!isValidYouTubePlaylistId(rawListId)) {
      return {
        rawUrl: trimmed,
        isYouTube: true,
        kind: 'invalid_youtube',
        validationError: 'El identificador de la playlist de YouTube no tiene un formato válido.',
      };
    }
    return {
      rawUrl: trimmed,
      isYouTube: true,
      kind: 'playlist',
      playlistId: rawListId,
      canonicalPlaylistUrl: canonicalizeYouTubePlaylistUrl(rawListId),
    };
  }

  // Handle malformed /watch or youtu.be without valid video ID
  if (parsed.pathname === '/watch' || host === 'youtu.be') {
    if (!candidateVideoId) {
      if (isValidYouTubePlaylistId(rawListId)) {
        return {
          rawUrl: trimmed,
          isYouTube: true,
          kind: 'playlist',
          playlistId: rawListId,
          canonicalPlaylistUrl: canonicalizeYouTubePlaylistUrl(rawListId),
        };
      }
      return {
        rawUrl: trimmed,
        isYouTube: true,
        kind: 'invalid_youtube',
        validationError:
          'Enlace de YouTube incompleto: falta el identificador del video (?v=...).',
      };
    }
    if (!isValidYouTubeVideoId(candidateVideoId)) {
      return {
        rawUrl: trimmed,
        isYouTube: true,
        kind: 'invalid_youtube',
        validationError:
          'El identificador del video de YouTube debe tener exactamente 11 caracteres válidos.',
      };
    }
  }

  // Handle /shorts, /live, /embed with invalid or missing ID
  if (
    parts[0] === 'shorts' ||
    parts[0] === 'embed' ||
    parts[0] === 'live' ||
    parts[0] === 'v'
  ) {
    if (!isValidYouTubeVideoId(candidateVideoId)) {
      return {
        rawUrl: trimmed,
        isYouTube: true,
        kind: 'invalid_youtube',
        validationError: `Enlace de YouTube (/${parts[0]}) incompleto o con ID de video inválido.`,
      };
    }
  }

  if (candidateVideoId && isValidYouTubeVideoId(candidateVideoId)) {
    const canonicalVideoUrl = canonicalizeYouTubeVideoUrl(candidateVideoId);
    if (hasListParam) {
      if (!rawListId || !isValidYouTubePlaylistId(rawListId)) {
        return {
          rawUrl: trimmed,
          isYouTube: true,
          kind: 'video',
          videoId: candidateVideoId,
          canonicalVideoUrl,
        };
      }
      return {
        rawUrl: trimmed,
        isYouTube: true,
        kind: 'video_in_playlist',
        videoId: candidateVideoId,
        playlistId: rawListId,
        canonicalVideoUrl,
        canonicalPlaylistUrl: canonicalizeYouTubePlaylistUrl(rawListId),
      };
    }
    return {
      rawUrl: trimmed,
      isYouTube: true,
      kind: 'video',
      videoId: candidateVideoId,
      canonicalVideoUrl,
    };
  }

  if (rawListId && isValidYouTubePlaylistId(rawListId)) {
    return {
      rawUrl: trimmed,
      isYouTube: true,
      kind: 'playlist',
      playlistId: rawListId,
      canonicalPlaylistUrl: canonicalizeYouTubePlaylistUrl(rawListId),
    };
  }

  return {
    rawUrl: trimmed,
    isYouTube: true,
    kind: 'invalid_youtube',
    validationError:
      'Enlace de YouTube no reconocido como video ni playlist. Pega un enlace de video (/watch?v=..., youtu.be/..., /shorts/...) o de lista (/playlist?list=...).',
  };
}

export function getPrivateOrDynamicPlaylistMessage(playlistId: string): string | null {
  const upper = playlistId.toUpperCase();
  if (upper === 'WL') {
    return 'La lista «Ver más tarde» (WL) es privada de tu cuenta y YouTube no permite leerla externamente.';
  }
  if (upper === 'LL') {
    return 'La lista «Videos que me gustan» (LL) es privada y no puede importarse directamente.';
  }
  if (upper.startsWith('RD')) {
    return 'Las mezclas automáticas (Mix) de YouTube se generan dinámicamente por sesión y no tienen una lista fija pública.';
  }
  return null;
}
