import type { Track } from '../types';

const LRCLIB_BASE = 'https://lrclib.net/api';

interface LrcLibResponse {
    id: number;
    trackName: string;
    artistName: string;
    albumName: string;
    duration: number;
    instrumental: boolean;
    plainLyrics: string;
    syncedLyrics: string;
}

export interface LyricLine {
    time: number;
    text: string;
}

export interface LyricsData {
    lines: LyricLine[];
    plainText: string;
    source: string;
}

class LyricsAPI {
    private cache = new Map<string, { data: LyricsData | null; expiresAt: number }>();

    private makeCacheKey(track: Track): string {
        const duration = track.duration ? Math.round(track.duration) : 0;
        return `${track.artist || ''}::${track.title || ''}::${duration}`.toLocaleLowerCase();
    }

    private getCached(key: string): LyricsData | null | undefined {
        const entry = this.cache.get(key);
        if (!entry) return undefined;
        if (Date.now() >= entry.expiresAt) {
            this.cache.delete(key);
            return undefined;
        }
        return entry.data;
    }

    private setCached(key: string, data: LyricsData | null): void {
        this.cache.set(key, {
            data,
            expiresAt: Date.now() + (data ? 12 * 60 * 60 * 1000 : 60 * 1000),
        });
    }

    private normalize(value: string): string {
        return value.toLocaleLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
            .replace(/\b(feat\.?|ft\.?|featuring)\b.*$/i, '')
            .replace(/\s*[-–|]\s*topic$/i, '')
            .replace(/\s*\((?:official|audio|video|lyrics?|visualizer|remaster(?:ed)?)[^)]*\)\s*/gi, ' ')
            .replace(/\s*\[[^\]]*\]\s*/g, ' ')
            .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
    }

    private similarity(left: string, right: string): number {
        const a = this.normalize(left);
        const b = this.normalize(right);
        if (!a || !b) return 0;
        if (a === b) return 1;
        if (a.includes(b) || b.includes(a)) return 0.9;
        const aWords = new Set(a.split(' '));
        const bWords = new Set(b.split(' '));
        const overlap = [...aWords].filter(word => bWords.has(word)).length;
        return (2 * overlap) / (aWords.size + bWords.size);
    }

    private scoreMatch(result: LrcLibResponse, track: Track, artist: string, title: string): number {
        const titleScore = Math.max(this.similarity(result.trackName, title), this.similarity(result.trackName, title.replace(/\s*\([^)]*\)\s*/g, ' ')));
        const artists = [...new Set([artist, ...(track.artists || []).map(item => item.name)].filter(Boolean))];
        const artistScore = Math.max(0, ...artists.map(name => this.similarity(result.artistName, name)));
        const durationDifference = track.duration && result.duration ? Math.abs(track.duration - result.duration) : null;
        const durationScore = durationDifference === null ? 0
            : durationDifference <= 4 ? 1.5
                : durationDifference <= 10 ? 0.5
                    : durationDifference >= 20 ? -1 : 0;
        return titleScore * 5 + artistScore * 3 + durationScore;
    }

    parseLrc(lrc: string): LyricLine[] {
        const lines: LyricLine[] = [];
        for (const rawLine of lrc.split(/\r?\n/)) {
            const timestamps = [...rawLine.matchAll(/\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g)];
            if (!timestamps.length) continue;
            const text = rawLine.replace(/\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g, '').trim();
            if (!text) continue;

            for (const match of timestamps) {
                const minutes = Number(match[1]);
                const seconds = Number(match[2]);
                const milliseconds = Number((match[3] || '0').padEnd(3, '0'));
                if (seconds > 59) continue;
                lines.push({ time: minutes * 60 + seconds + milliseconds / 1000, text });
            }
        }

        return lines.sort((a, b) => a.time - b.time);
    }

    async fetchLyrics(track: Track, options: { signal?: AbortSignal } = {}): Promise<LyricsData | null> {
        const cacheKey = this.makeCacheKey(track);
        const cached = this.getCached(cacheKey);
        if (cached !== undefined) return cached;

        const artist = (track.artist || track.artists?.map(a => a.name).join(', ') || '').replace(/\s*[-–|]\s*topic$/i, '').trim();
        const title = track.title || '';
        if (!artist || !title) return null;

        // Prefer an exact metadata match, but only accept it when it contains text.
        try {
            const params = new URLSearchParams({
                track_name: title,
                artist_name: artist,
            });
            if (track.album?.title && !track.id.startsWith('y:')) params.set('album_name', track.album.title);
            if (track.duration) params.set('duration', String(Math.round(track.duration)));

            const response = await fetch(`${LRCLIB_BASE}/get?${params}`, {
                headers: { 'User-Agent': 'Barashka/1.0' },
                signal: options.signal,
            });

            if (response.ok) {
                const data: LrcLibResponse = await response.json();
                const lines = data.syncedLyrics ? this.parseLrc(data.syncedLyrics) : [];
                const plainText = data.plainLyrics || '';
                if (lines.length || plainText.trim()) {
                    const result: LyricsData = { lines, plainText, source: 'lrclib' };
                    this.setCached(cacheKey, result);
                    return result;
                }
            }
        } catch (e: any) {
            if (e.name === 'AbortError') throw e;
        }

        const cleanTitle = title
            .replace(/\s*\[[^\]]*\]\s*/g, ' ')
            .replace(/\s*\((?:official|audio|video|lyrics?|visualizer|remaster(?:ed)?)[^)]*\)\s*/gi, ' ')
            .replace(/\s+/g, ' ').trim();
        const queries = [...new Set([title, cleanTitle, `${artist} ${cleanTitle}`].filter(Boolean))];
        const searchResponses = await Promise.allSettled(queries.map(async query => {
            const params = new URLSearchParams({ q: query });
            const response = await fetch(`${LRCLIB_BASE}/search?${params}`, {
                headers: { 'User-Agent': 'Barashka/1.0' },
                signal: options.signal,
            });
            if (!response.ok) return [] as LrcLibResponse[];
            return await response.json() as LrcLibResponse[];
        }));
        if (options.signal?.aborted) throw options.signal.reason || new DOMException('Aborted', 'AbortError');

        const candidates = new Map<number, LrcLibResponse>();
        for (const response of searchResponses) {
            if (response.status !== 'fulfilled') continue;
            for (const candidate of response.value) {
                if (candidate.syncedLyrics || candidate.plainLyrics) candidates.set(candidate.id, candidate);
            }
        }
        const bestMatch = [...candidates.values()]
            .filter(candidate => this.similarity(candidate.trackName, title) >= 0.45 || this.similarity(candidate.trackName, cleanTitle) >= 0.45)
            .sort((left, right) => this.scoreMatch(right, track, artist, title) - this.scoreMatch(left, track, artist, title))[0];

        if (bestMatch) {
            const lines = bestMatch.syncedLyrics ? this.parseLrc(bestMatch.syncedLyrics) : [];
            const plainText = bestMatch.plainLyrics || '';
            if (lines.length || plainText.trim()) {
                const result: LyricsData = { lines, plainText, source: 'lrclib' };
                this.setCached(cacheKey, result);
                return result;
            }
        }

        this.setCached(cacheKey, null);
        return null;
    }

    clearCache(): void {
        this.cache.clear();
    }
}

export const lyricsAPI = new LyricsAPI();
