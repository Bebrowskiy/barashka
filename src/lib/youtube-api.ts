import type { Track, Artist, Playlist, SearchResult } from '../types';

export type YouTubeSearchFilter = 'all' | 'videos' | 'channels' | 'playlists' | 'music_songs' | 'music_videos' | 'music_albums' | 'music_playlists' | 'music_artists';

export interface YouTubeSearchCatalog {
    filter: YouTubeSearchFilter;
    videos: Track[];
    playlists: Playlist[];
    channels: Artist[];
    nextPage?: string;
    suggestion?: string;
}

const FALLBACK_PIPED_INSTANCES = [
    'https://api.piped.private.coffee',
    'https://pipedapi.kavin.rocks',
    'https://pipedapi.leptons.xyz',
    'https://pipedapi.nosebs.ru',
    'https://piped-api.privacy.com.de',
    'https://pipedapi.adminforge.de',
    'https://api.piped.yt',
];
const PIPED_INSTANCES_URL = 'https://raw.githubusercontent.com/TeamPiped/documentation/main/content/docs/public-instances/index.md';
const INSTANCE_CACHE_KEY = 'barashka-piped-instances-v1';
const INSTANCE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const INSTANCE_REFRESH_RETRY_MS = 10 * 60 * 1000;
const INSTANCE_FAILURE_COOLDOWN_MS = 90 * 1000;
const REQUEST_TIMEOUT_MS = 6500;
const MAX_INSTANCE_ATTEMPTS = 5;
const SEARCH_CACHE_TTL_MS = 90 * 1000;
const MAX_SEARCH_CACHE = 100;

function positiveCount(value: unknown): number | undefined {
    const count = Number(value);
    return Number.isFinite(count) && count > 0 ? count : undefined;
}

function withTimeout(signal?: AbortSignal, timeoutMs = REQUEST_TIMEOUT_MS): { signal: AbortSignal; cleanup: () => void } {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new DOMException('Request timeout', 'TimeoutError')), timeoutMs);
    const onAbort = () => controller.abort(signal?.reason);

    if (signal) {
        if (signal.aborted) onAbort();
        else signal.addEventListener('abort', onAbort, { once: true });
    }

    return {
        signal: controller.signal,
        cleanup: () => {
            clearTimeout(timeout);
            signal?.removeEventListener('abort', onAbort);
        },
    };
}

class Logger {
    private buffer: string[] = [];
    private maxBufferSize = 100;

    log(level: 'info' | 'warn' | 'error', component: string, message: string, data?: unknown): void {
        const timestamp = new Date().toISOString();
        const entry = `[${timestamp}] [${level.toUpperCase()}] [${component}] ${message}`;
        if (data) {
            const serialized = typeof data === 'string' ? data : JSON.stringify(data).slice(0, 500);
            this.buffer.push(`${entry} | ${serialized}`);
        } else {
            this.buffer.push(entry);
        }
        if (this.buffer.length > this.maxBufferSize) {
            this.buffer.shift();
        }
        if (level === 'error') {
            console.error(entry, data || '');
        } else if (level === 'warn') {
            console.warn(entry, data || '');
        }
    }

    getLogs(): string[] {
        return [...this.buffer];
    }

    clear(): void {
        this.buffer = [];
    }
}

export const logger = new Logger();

function tryParseJSON(text: string): any {
    try {
        return JSON.parse(text);
    } catch {
        return null;
    }
}

class PipedError extends Error {
    instance: string;
    status: number;
    botDetected: boolean;

    constructor(message: string, instance: string, status: number) {
        super(message);
        this.name = 'PipedError';
        this.instance = instance;
        this.status = status;
        this.botDetected = /bot|captcha|LOGIN_REQUIRED|SignInConfirm/i.test(message);
    }

    isBotDetected(): boolean {
        return this.botDetected;
    }

    isRateLimited(): boolean {
        return this.status === 429;
    }
}

class YouTubeAPI {
    private instances = [...FALLBACK_PIPED_INSTANCES];
    private currentInstance = this.instances[0];
    private streamCache = new Map<string, string>();
    private trackCache = new Map<string, { track: Track; timestamp: number }>();
    private searchCache = new Map<string, { result: SearchResult; timestamp: number }>();
    private failedInstancesUntil = new Map<string, number>();
    private refreshPromise: Promise<void> | null = null;
    private lastInstanceRefreshAt = 0;

    constructor() {
        try {
            const cached = JSON.parse(localStorage.getItem(INSTANCE_CACHE_KEY) || 'null') as { urls?: string[]; timestamp?: number } | null;
            if (cached?.urls?.length && cached.timestamp && Date.now() - cached.timestamp < INSTANCE_CACHE_TTL_MS) {
                this.instances = this.normalizeInstances(cached.urls);
                this.currentInstance = this.instances[0] || FALLBACK_PIPED_INSTANCES[0];
            }
        } catch { /* use the bundled fallback list */ }
        void this.refreshInstances();
    }

    private normalizeInstances(urls: string[]): string[] {
        const normalized = urls.flatMap(raw => {
            try {
                const url = new URL(raw.trim());
                const host = url.hostname.toLowerCase();
                const isPipedAPI = host.startsWith('pipedapi.') || host.startsWith('pipedapi-') ||
                    host.startsWith('api.piped.') || host.startsWith('piped-api.');
                if (url.protocol !== 'https:' || !isPipedAPI) return [];
                return [`https://${host}`];
            } catch {
                return [];
            }
        });
        return Array.from(new Set([...normalized, ...FALLBACK_PIPED_INSTANCES])).slice(0, 12);
    }

    private refreshInstances(): Promise<void> {
        if (this.refreshPromise) return this.refreshPromise;
        if (Date.now() - this.lastInstanceRefreshAt < INSTANCE_REFRESH_RETRY_MS) return Promise.resolve();
        this.lastInstanceRefreshAt = Date.now();
        this.refreshPromise = (async () => {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 3500);
            try {
                const response = await fetch(PIPED_INSTANCES_URL, { signal: controller.signal, cache: 'no-store' });
                if (!response.ok) return;
                const markdown = await response.text();
                const urls = [...markdown.matchAll(/https:\/\/([a-z0-9.-]+)/gi)].map(match => `https://${match[1]}`);
                const instances = this.normalizeInstances(urls);
                if (instances.length > 0) {
                    this.instances = instances;
                    if (!instances.includes(this.currentInstance)) this.currentInstance = instances[0];
                    try {
                        localStorage.setItem(INSTANCE_CACHE_KEY, JSON.stringify({ urls: instances, timestamp: Date.now() }));
                    } catch { /* instance discovery remains usable for this session */ }
                    logger.log('info', 'youtube', `Loaded ${instances.length} Piped API candidates`);
                }
            } catch {
                // The bundled list keeps search available when GitHub is blocked.
            } finally {
                clearTimeout(timer);
                this.refreshPromise = null;
            }
        })();
        return this.refreshPromise;
    }

    async fetchJSON(endpoint: string, params: Record<string, string> = {}, options: { signal?: AbortSignal; validate?: (data: any) => boolean } = {}): Promise<any> {
        void this.refreshInstances();
        let lastError: Error | null = null;
        const now = Date.now();
        const preferred = [this.currentInstance, ...this.instances.filter(instance => instance !== this.currentInstance)];
        const healthy = preferred.filter(instance => (this.failedInstancesUntil.get(instance) || 0) <= now);
        const candidates = (healthy.length > 0 ? healthy : preferred).slice(0, MAX_INSTANCE_ATTEMPTS);

        for (const instance of candidates) {
            const isRelative = instance.startsWith('/');
            const url = isRelative
                ? new URL(`${instance}${endpoint}`, window.location.origin)
                : new URL(`${instance}${endpoint}`);

            Object.entries(params).forEach(([key, value]) => {
                if (value !== undefined && value !== null && value !== '') {
                    url.searchParams.set(key, String(value));
                }
            });

            const timeout = withTimeout(options.signal);
            try {
                const response = await fetch(url.toString(), {
                    headers: { Accept: 'application/json' },
                    signal: timeout.signal,
                });

                if (!response.ok) {
                    const text = await response.text().catch(() => '');
                    const errData = tryParseJSON(text);
                    const errMsg = errData?.error || errData?.message || `HTTP ${response.status}`;
                    throw new PipedError(errMsg, instance, response.status);
                }

                const data = await response.json();
                timeout.cleanup();

                if (data.error) {
                    throw new PipedError(data.error, instance, response.status || 500);
                }
                if (options.validate && !options.validate(data)) {
                    throw new Error(`Unexpected response format from ${instance}${endpoint}`);
                }

                this.currentInstance = instance;
                this.failedInstancesUntil.delete(instance);
                logger.log('info', 'youtube', `OK: ${endpoint} via ${instance}`);
                return data;
            } catch (error: any) {
                timeout.cleanup();
                if (options.signal?.aborted) throw options.signal.reason || error;

                if (error instanceof PipedError) {
                    if (error.isBotDetected()) {
                        logger.log('warn', 'youtube', `Bot detected on ${instance}, rotating`);
                    } else {
                        logger.log('warn', 'youtube', `API error on ${instance}: ${error.message}`);
                    }
                } else {
                    logger.log('warn', 'youtube', `Network error on ${instance}: ${error.message}`);
                }
                if (!(error instanceof PipedError) || error.status === 429 || error.status >= 500) {
                    this.failedInstancesUntil.set(instance, Date.now() + INSTANCE_FAILURE_COOLDOWN_MS);
                }
                lastError = error;
            }
        }

        throw lastError || new Error('All Piped instances failed');
    }

    stripPrefix(id: string): string {
        if (typeof id === 'string' && id.startsWith('y:')) {
            return id.slice(2);
        }
        return id;
    }

    extractIdFromUrl(url: string): string {
        if (!url) return 'unknown';
        try {
            const parsed = new URL(url, 'https://www.youtube.com');
            const videoId = parsed.searchParams.get('v');
            if (videoId) return videoId;
            const match = parsed.pathname.match(/\/(?:channel|shorts|embed|live|c|user)\/([^/?]+)/);
            if (match) return match[1];
            if (parsed.hostname === 'youtu.be' || parsed.hostname.endsWith('.youtu.be')) {
                return parsed.pathname.split('/').filter(Boolean)[0] || 'unknown';
            }
        } catch { /* accept provider-relative paths below */ }
        const match = url.match(/\/watch\?v=([^&]+)/)
            || url.match(/\/(?:channel|shorts|embed|live|c|user)\/([^/?]+)/)
            || url.match(/\/@([^/?]+)/)
            || url.match(/youtu\.be\/([^/?]+)/);
        return match ? match[1] : url.split('/').pop() || 'unknown';
    }

    private extractVideoId(value: string): string | null {
        const candidate = this.extractIdFromUrl(value);
        return /^[A-Za-z0-9_-]{11}$/.test(candidate) ? candidate : null;
    }

    private getSearchCache(key: string): SearchResult | null {
        const entry = this.searchCache.get(key);
        if (!entry) return null;
        if (Date.now() - entry.timestamp > SEARCH_CACHE_TTL_MS) {
            this.searchCache.delete(key);
            return null;
        }
        return entry.result;
    }

    private setSearchCache(key: string, result: SearchResult): void {
        if (this.searchCache.size >= MAX_SEARCH_CACHE) {
            const firstKey = this.searchCache.keys().next().value;
            if (firstKey) this.searchCache.delete(firstKey);
        }
        this.searchCache.set(key, { result, timestamp: Date.now() });
    }

    transformTrack(video: any): Track | null {
        if (!video) return null;

        const id = this.extractVideoId(String(video.id || video.url || ''))
            || this.extractVideoId(String(video.url || ''));
        if (!id) return null;
        const duration = video.duration || 0;
        const artistName = video.uploaderName || video.uploader || 'Unknown Artist';
        const title = video.title || 'Unknown Title';
        const artistId = this.extractIdFromUrl(video.uploaderUrl);
        const thumbnail = video.thumbnailUrl || video.thumbnail;

        return {
            id: `y:${id}`,
            title,
            duration,
            artist: artistName,
            artists: artistId !== 'unknown' ? [{ id: `y:${artistId}`, name: artistName, avatar: video.uploaderAvatar || undefined, verified: Boolean(video.uploaderVerified || video.verified) }] : [],
            album: {
                id: `y:${id}`,
                title: video.uploaderName || 'YouTube',
                cover: thumbnail,
                releaseDate: video.uploadedDate || null,
            },
            cover: thumbnail || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
            viewCount: Number(video.views || video.viewCount || 0) || undefined,
            uploadDate: video.uploadedDate || video.uploadDate || undefined,
            uploaderVerified: Boolean(video.uploaderVerified || video.verified),
            isLive: Boolean(video.isLive || video.live || video.type === 'livestream'),
        };
    }

    transformArtist(channel: any): Artist | null {
        if (!channel) return null;

        const id = channel.id || this.extractIdFromUrl(channel.url);
        if (!id || id === 'unknown') return null;
        const picture = channel.avatarUrl || channel.thumbnailUrl || channel.thumbnail || null;

        return {
            id: `y:${id}`,
            name: channel.name || channel.title || 'Unknown Artist',
            avatar: picture || undefined,
            bio: channel.description || undefined,
        };
    }

    // === Search methods ===

    private async searchPaged(query: string, filter: string | undefined, limit: number, signal?: AbortSignal): Promise<{ items: any[]; hasMore: boolean }> {
        const params: Record<string, string> = { q: query };
        if (filter) params.filter = filter;
        const page = await this.fetchJSON('/search', params, { signal });
        const items = [...(page.items || [])];
        let nextpage = page.nextpage;
        let pages = 0;
        while (items.length < limit && nextpage && pages < 5) {
            const next = await this.fetchJSON('/nextpage/search', { ...params, nextpage }, { signal });
            if (!next.items?.length) {
                nextpage = undefined;
                break;
            }
            items.push(...next.items);
            if (next.nextpage === nextpage) {
                nextpage = undefined;
                break;
            }
            nextpage = next.nextpage;
            pages++;
        }
        return { items, hasMore: Boolean(nextpage) };
    }

    async searchCatalog(
        query: string,
        filter: YouTubeSearchFilter = 'all',
        options: { limit?: number; nextPage?: string; signal?: AbortSignal } = {},
    ): Promise<YouTubeSearchCatalog> {
        const cleanQuery = query.trim();
        if (!cleanQuery) return { filter, videos: [], playlists: [], channels: [] };

        const params: Record<string, string> = { q: cleanQuery, filter };
        if (options.nextPage) params.nextpage = options.nextPage;
        const page = await this.fetchJSON(options.nextPage ? '/nextpage/search' : '/search', params, { signal: options.signal });
        const videos: Track[] = [];
        const playlists: Playlist[] = [];
        const channels: Artist[] = [];
        const seen = new Set<string>();

        // Preserve the complete server page: truncating here would skip the
        // remaining items when the next-page token advances to the next page.
        for (const item of (page.items || [])) {
            const type = String(item.type || '').toLowerCase();
            if (type === 'channel') {
                const channelId = this.extractIdFromUrl(item.url) || item.id;
                if (!channelId || channelId === 'unknown') continue;
                const artist = this.transformArtist({
                    id: channelId,
                    name: item.name || item.title,
                    avatarUrl: item.thumbnail || item.avatarUrl || item.avatar,
                    description: item.description,
                    verified: item.verified,
                    subscribers: item.subscribers,
                    videos: item.videos,
                });
                if (artist && !seen.has(artist.id)) {
                    seen.add(artist.id);
                    const videoCount = Number(item.videos);
                    channels.push({ ...artist, monthlyListeners: item.subscribers ? String(item.subscribers) : undefined, verified: Boolean(item.verified), trackCount: videoCount > 0 ? videoCount : undefined });
                }
                continue;
            }

            if (type === 'playlist') {
                const playlistId = item.url?.match(/[?&]list=([^&]+)/)?.[1] || item.id || this.extractIdFromUrl(item.url);
                if (!playlistId || playlistId === 'unknown' || playlistId === 'playlist') continue;
                const id = `y:${playlistId}`;
                if (seen.has(id)) continue;
                seen.add(id);
                playlists.push({
                    id,
                    title: item.name || item.title || 'YouTube Playlist',
                    creator: item.uploaderName || item.uploader || item.channelName || '',
                    cover: item.thumbnail || item.thumbnailUrl || undefined,
                    trackCount: positiveCount(item.videos) || positiveCount(item.videoCount),
                });
                continue;
            }

            const track = this.transformTrack(item);
            if (track && !seen.has(track.id)) {
                seen.add(track.id);
                videos.push(track);
            }
        }

        return {
            filter,
            videos,
            playlists,
            channels,
            nextPage: page.nextpage || undefined,
            suggestion: page.suggestion || undefined,
        };
    }

    async searchTracks(query: string, options: { limit?: number; signal?: AbortSignal; strict?: boolean; filter?: 'all' | 'videos' | 'music_songs' | 'music_videos' } = {}): Promise<SearchResult> {
        if (!query.trim()) return { items: [], limit: 0, offset: 0, totalNumberOfItems: 0 };
        const cleanQuery = query.replace(/\s*-\s*Topic$/i, '').trim();
        const limit = options.limit || 10;
        if (options.filter && options.filter !== 'all') {
            try {
                const page = await this.searchPaged(cleanQuery, options.filter, limit, options.signal);
                const items = this.uniqueTracks(page.items.map((item: any) => this.transformTrack(item)).filter(Boolean) as Track[]).slice(0, limit);
                return { items, limit, offset: 0, totalNumberOfItems: items.length + (page.hasMore ? 1 : 0) };
            } catch (error: any) {
                if (error.name === 'AbortError' || options.strict) throw error;
                return { items: [], limit, offset: 0, totalNumberOfItems: 0 };
            }
        }
        const cacheKey = `tracks:${cleanQuery.toLocaleLowerCase()}:${limit}`;
        const cached = this.getSearchCache(cacheKey);
        if (cached) return cached;
        try {
            // Search the music shelf and general videos separately: mixes, edits and
            // reuploads are often indexed as regular videos rather than music tracks.
            const [musicResult, videoResult] = await Promise.allSettled([
                this.searchPaged(cleanQuery, 'music_songs', limit, options.signal),
                this.searchPaged(cleanQuery, undefined, limit, options.signal),
            ]);
            const musicItems = musicResult.status === 'fulfilled'
                ? musicResult.value.items.map((item: any) => this.transformTrack(item)).filter(Boolean) as Track[]
                : [];
            const videoItems = videoResult.status === 'fulfilled'
                ? videoResult.value.items
                    .filter((item: any) => !item.type || ['stream', 'track', 'TRACK', 'STREAM', 'video', 'VIDEO'].includes(item.type))
                    .map((item: any) => this.transformTrack(item)).filter(Boolean) as Track[]
                : [];
            if (musicItems.length === 0 && videoItems.length === 0) {
                const requestError = musicResult.status === 'rejected' ? musicResult.reason : videoResult.status === 'rejected' ? videoResult.reason : null;
                if (requestError) throw requestError;
                const emptyResult = { items: [], limit, offset: 0, totalNumberOfItems: 0 };
                this.setSearchCache(cacheKey, emptyResult);
                return emptyResult;
            }
            const uniqueMusic = this.uniqueTracks(musicItems);
            const items = uniqueMusic.slice(0, Math.ceil(limit / 2));
            const seen = new Set(uniqueMusic.map(track => track.id));
            const videos = this.uniqueTracks(videoItems).filter(track => !seen.has(track.id));
            const blended: Track[] = [];
            for (let index = 0; blended.length < limit && (index < items.length || index < videos.length); index++) {
                if (items[index]) blended.push(items[index]);
                if (videos[index] && blended.length < limit) blended.push(videos[index]);
            }
            if (blended.length < limit) blended.push(...uniqueMusic.slice(items.length, limit - blended.length + items.length));
            const finalItems = blended.slice(0, limit);

            logger.log('info', 'youtube', `Search "${cleanQuery}" returned ${finalItems.length} tracks`);
            const hasMore = (musicResult.status === 'fulfilled' && musicResult.value.hasMore) ||
                (videoResult.status === 'fulfilled' && videoResult.value.hasMore);
            const result = { items: finalItems, limit, offset: 0, totalNumberOfItems: finalItems.length + (hasMore ? 1 : 0) };
            this.setSearchCache(cacheKey, result);
            return result;
        } catch (error: any) {
            if (error.name === 'AbortError') throw error;
            logger.log('error', 'youtube', `Track search failed: ${error.message}`);
            if (options.strict) throw error;
            return { items: [], limit: 0, offset: 0, totalNumberOfItems: 0 };
        }
    }

    private uniqueTracks(tracks: Track[]): Track[] {
        const seenIds = new Set<string>();
        return tracks.filter(track => {
            if (seenIds.has(track.id)) return false;
            seenIds.add(track.id);
            return true;
        });
    }

    async searchAll(query: string, options: { limit?: number; signal?: AbortSignal } = {}): Promise<SearchResult> {
        if (!query.trim()) return { items: [], limit: 0, offset: 0, totalNumberOfItems: 0 };
        try {
            const limit = options.limit || 20;
            const data = await this.fetchJSON('/search', { q: query }, { signal: options.signal });

            const items = (data.items || [])
                .filter((item: any) => item.type === 'stream' || item.type === 'TRACK' || item.url)
                .slice(0, limit)
                .map((item: any) => this.transformTrack(item))
                .filter(Boolean) as Track[];

            return { items, limit, offset: 0, totalNumberOfItems: items.length };
        } catch (error: any) {
            if (error.name === 'AbortError') throw error;
            console.error('YouTube broad search failed:', error);
            return { items: [], limit: 0, offset: 0, totalNumberOfItems: 0 };
        }
    }

    async searchArtists(query: string, options: { limit?: number; signal?: AbortSignal } = {}): Promise<SearchResult> {
        if (!query.trim()) return { items: [], limit: 0, offset: 0, totalNumberOfItems: 0 };
        try {
            const limit = options.limit || 10;
            const data = await this.fetchJSON('/search', { q: query, filter: 'channels' }, { signal: options.signal });

            const items = (data.items || []).slice(0, limit)
                .map((item: any) => this.transformArtist(item))
                .filter(Boolean) as Artist[];

            return {
                items: items.map(a => ({ id: a.id, title: a.name, cover: a.avatar, artist: a.name } as Track)),
                limit, offset: 0, totalNumberOfItems: items.length,
            };
        } catch (error: any) {
            if (error.name === 'AbortError') throw error;
            console.error('YouTube artist search failed:', error);
            return { items: [], limit: 0, offset: 0, totalNumberOfItems: 0 };
        }
    }

    async searchAlbums(query: string, options: { limit?: number; signal?: AbortSignal } = {}): Promise<SearchResult> {
        if (!query.trim()) return { items: [], limit: 0, offset: 0, totalNumberOfItems: 0 };
        try {
            const limit = options.limit || 10;
            const data = await this.fetchJSON('/search', { q: query, filter: 'playlists' }, { signal: options.signal });

            const items = (data.items || [])
                .filter((item: any) => item.type === 'playlist' || item.url)
                .slice(0, limit)
                .map((item: any) => {
                    const plId = item.id || this.extractIdFromUrl(item.url);
                    const uploaderName = item.uploaderName || item.uploader || item.ownerChannelName || '';
                    return {
                        id: `y:${plId}`,
                        title: item.name || item.title || 'YouTube Playlist',
                        cover: item.thumbnailUrl || item.thumbnail || null,
                        artist: uploaderName,
                    } as Track;
                });

            return { items, limit, offset: 0, totalNumberOfItems: items.length };
        } catch (error: any) {
            if (error.name === 'AbortError') throw error;
            console.error('YouTube album search failed:', error);
            return { items: [], limit: 0, offset: 0, totalNumberOfItems: 0 };
        }
    }

    async searchPlaylists(query: string, options: { limit?: number; signal?: AbortSignal } = {}): Promise<SearchResult> {
        return this.searchAlbums(query, options);
    }

    // === Get methods ===

    async getTrack(id: string, options: { signal?: AbortSignal } = {}): Promise<Track> {
        const cleanId = this.extractVideoId(this.stripPrefix(id));
        if (!cleanId) throw new Error('Invalid YouTube video ID');
        const cacheKey = `track_${cleanId}`;

        const cached = this.trackCache.get(cacheKey);
        if (cached && Date.now() - cached.timestamp < 30 * 60 * 1000) {
            return cached.track;
        }
        if (cached) this.trackCache.delete(cacheKey);

        const data = await this.fetchJSON(`/streams/${cleanId}`, {}, { signal: options.signal });
        const track = this.transformTrack(data);

        if (!track) throw new Error('YouTube video not found');

        if (this.trackCache.size >= 200) {
            const firstKey = this.trackCache.keys().next().value;
            if (firstKey) this.trackCache.delete(firstKey);
        }
        this.trackCache.set(cacheKey, { track, timestamp: Date.now() });
        return track;
    }

    async getArtist(id: string, options: { signal?: AbortSignal } = {}): Promise<{ artist: Artist; tracks: Track[]; albums: any[]; nextPage?: string }> {
        const cleanId = this.stripPrefix(id);
        const data = await this.fetchJSON(`/channel/${encodeURIComponent(cleanId)}`, {}, {
            signal: options.signal,
            validate: payload => typeof payload?.name === 'string' && Array.isArray(payload.relatedStreams),
        });
        const artist = this.transformArtist(data);
        if (!artist) throw new Error('YouTube channel returned incomplete information');
        const tracks = this.uniqueTracks((data.relatedStreams || []).map((item: any) => this.transformTrack(item)).filter(Boolean) as Track[]);
        return {
            artist: {
                ...artist,
                coverPhoto: data.bannerUrl || undefined,
                followerCount: Number(data.subscriberCount || 0) || undefined,
                trackCount: positiveCount(data.videoCount) || positiveCount(data.videos) || undefined,
                verified: Boolean(data.verified),
            },
            tracks,
            albums: [],
            nextPage: data.nextpage || undefined,
        };
    }

    async getArtistNextPage(id: string, nextPage: string, options: { signal?: AbortSignal } = {}): Promise<{ tracks: Track[]; nextPage?: string }> {
        const channelId = this.stripPrefix(id);
        const page = await this.fetchJSON(`/nextpage/channel/${encodeURIComponent(channelId)}`, { nextpage: nextPage }, {
            signal: options.signal,
            validate: payload => Array.isArray(payload?.relatedStreams),
        });
        const tracks = this.uniqueTracks((page.relatedStreams || []).map((item: any) => this.transformTrack(item)).filter(Boolean) as Track[]);
        return { tracks, nextPage: page.nextpage || undefined };
    }

    async getPlaylist(id: string, options: { signal?: AbortSignal } = {}): Promise<{ playlist: any; tracks: Track[] }> {
        const cleanId = this.stripPrefix(id);
        const data = await this.fetchJSON(`/playlists/${encodeURIComponent(cleanId)}`, {}, {
            signal: options.signal,
            validate: payload => Array.isArray(payload?.relatedStreams) || Array.isArray(payload?.items),
        });

        const tracks = this.uniqueTracks((data.relatedStreams || data.items || [])
            .map((item: any) => this.transformTrack(item))
            .filter(Boolean) as Track[]);

        return {
            playlist: {
                id: `y:${cleanId}`,
                title: data.name || data.title || undefined,
                description: data.description || '',
                creator: data.uploader || data.uploaderName || '',
                trackCount: positiveCount(data.videos) || tracks.length,
                nextPage: data.nextpage || undefined,
                cover: data.thumbnailUrl || data.thumbnail || null,
            },
            tracks,
        };
    }

    async getPlaylistNextPage(id: string, nextPage: string, options: { signal?: AbortSignal } = {}): Promise<{ tracks: Track[]; nextPage?: string }> {
        const playlistId = this.stripPrefix(id);
        const page = await this.fetchJSON(`/nextpage/playlists/${encodeURIComponent(playlistId)}`, { nextpage: nextPage }, {
            signal: options.signal,
            validate: payload => Array.isArray(payload?.relatedStreams) || Array.isArray(payload?.items),
        });
        const tracks = this.uniqueTracks((page.relatedStreams || page.items || []).map((item: any) => this.transformTrack(item)).filter(Boolean) as Track[]);
        return { tracks, nextPage: page.nextpage || undefined };
    }

    async getMix(id: string, options: { signal?: AbortSignal } = {}): Promise<{ mix: any; tracks: Track[] }> {
        const cleanId = this.stripPrefix(id);
        try {
            const data = await this.fetchJSON(`/streams/${cleanId}`, {}, { signal: options.signal });
            const related = (data.relatedStreams || [])
                .map((item: any) => this.transformTrack(item))
                .filter(Boolean) as Track[];

            return {
                mix: {
                    id: `y:${cleanId}`,
                    title: data.title || 'YouTube Mix',
                    subTitle: data.uploaderName || '',
                    description: data.description || '',
                    cover: data.thumbnailUrl || null,
                },
                tracks: related,
            };
        } catch {
            return { mix: null, tracks: [] };
        }
    }

    async getTrackRecommendations(id: string, options: { signal?: AbortSignal } = {}): Promise<Track[]> {
        const cleanId = this.stripPrefix(id);
        try {
            const data = await this.fetchJSON(`/streams/${cleanId}`, {}, { signal: options.signal });
            return (data.relatedStreams || []).slice(0, 20)
                .map((item: any) => this.transformTrack(item))
                .filter(Boolean) as Track[];
        } catch {
            return [];
        }
    }

    async getSimilarArtists(artistId: string, options: { signal?: AbortSignal } = {}): Promise<Artist[]> {
        const cleanId = this.stripPrefix(artistId);
        try {
            const data = await this.fetchJSON(`/channel/${cleanId}`, {}, { signal: options.signal });
            const artistName = (data.name || '').replace(/\s*-\s*Topic$/i, '').trim();

            const related = (data.relatedStreams || [])
                .reduce((acc: any[], item: any) => {
                    const url = item.uploaderUrl || item.url || '';
                    const chId = this.extractIdFromUrl(url);
                    if (chId && chId !== 'unknown' && chId !== cleanId && !acc.some((a: any) => a.id === chId)) {
                        acc.push({
                            id: `y:${chId}`,
                            name: item.uploaderName || 'Unknown',
                            avatar: item.uploaderAvatar || null,
                        });
                    }
                    return acc;
                }, [])
                .slice(0, 12);

            if (related.length > 0) return related;

            if (artistName) {
                try {
                    const searchData = await this.fetchJSON('/search', { q: artistName, filter: 'channels' }, { signal: options.signal });
                    return (searchData.items || [])
                        .filter((item: any) => {
                            const chId = item.id || this.extractIdFromUrl(item.url);
                            return chId && chId !== cleanId;
                        })
                        .slice(0, 12)
                        .map((item: any) => this.transformArtist(item))
                        .filter(Boolean) as Artist[];
                } catch { /* ignore */ }
            }

            return [];
        } catch {
            return [];
        }
    }

    async getTrackVersions(trackId: string, options: { signal?: AbortSignal } = {}): Promise<Track[]> {
        const cleanId = this.stripPrefix(trackId);
        try {
            const trackData = await this.fetchJSON(`/streams/${cleanId}`, {}, { signal: options.signal });
            const title = trackData.title || '';
            const uploader = trackData.uploaderName || '';
            const searchQuery = `${uploader} ${title}`.trim();

            const searchData = await this.fetchJSON('/search', { q: searchQuery }, { signal: options.signal });

            return (searchData.items || [])
                .filter((item: any) => {
                    const itemId = item.id || this.extractIdFromUrl(item.url);
                    return itemId !== cleanId;
                })
                .slice(0, 10)
                .map((item: any) => this.transformTrack(item))
                .filter(Boolean) as Track[];
        } catch {
            return [];
        }
    }

    async getSimilarAlbums(albumId: string, options: { signal?: AbortSignal } = {}): Promise<any[]> {
        const cleanId = this.stripPrefix(albumId);
        try {
            const trackData = await this.fetchJSON(`/streams/${cleanId}`, {}, { signal: options.signal });
            const uploader = (trackData.uploaderName || '').replace(/\s*-\s*Topic$/i, '').trim();
            if (!uploader) return [];

            const data = await this.fetchJSON('/search', { q: uploader, filter: 'playlists' }, { signal: options.signal });
            return (data.items || [])
                .filter((item: any) => item.type === 'playlist' || item.url)
                .slice(0, 8)
                .map((item: any) => {
                    const plId = item.id || this.extractIdFromUrl(item.url);
                    return {
                        id: `y:${plId}`,
                        title: item.name || item.title || 'YouTube Playlist',
                        description: item.description || '',
                        numberOfTracks: item.videos || item.videoCount || 0,
                        cover: item.thumbnailUrl || item.thumbnail || null,
                    };
                });
        } catch {
            return [];
        }
    }

    async getRecommendedTracksForPlaylist(tracks: Track[], limit = 20): Promise<Track[]> {
        if (!tracks || tracks.length === 0) return [];

        const artistNames = new Set<string>();
        for (const track of tracks) {
            if (track.artist) artistNames.add(track.artist);
            if (track.artists) {
                for (const a of track.artists) {
                    if (a.name) artistNames.add(a.name);
                }
            }
        }

        if (artistNames.size === 0) {
            for (const track of tracks.slice(0, 3)) {
                if (track.title) artistNames.add(track.title);
            }
        }

        const seenIds = new Set(tracks.map(t => {
            const id = t.id;
            return typeof id === 'string' && id.startsWith('y:') ? id.slice(2) : id;
        }));
        const recommended: Track[] = [];

        const artists = [...artistNames].sort(() => Math.random() - 0.5).slice(0, 5);

        for (const name of artists) {
            try {
                const data = await this.fetchJSON('/search', { q: name, filter: 'music_songs' });

                const items = (data.items || [])
                    .filter((item: any) => {
                        const itemId = item.id || this.extractIdFromUrl(item.url);
                        return !seenIds.has(itemId);
                    })
                    .slice(0, 4);

                for (const item of items) {
                    const track = this.transformTrack(item);
                    if (track) {
                        const rawId = item.id || this.extractIdFromUrl(item.url);
                        seenIds.add(rawId);
                        recommended.push(track);
                    }
                }

                if (recommended.length >= limit) break;
            } catch (e: any) {
                console.warn(`YouTube recommendation search failed for "${name}":`, e.message);
            }
        }

        return recommended.slice(0, limit);
    }

    // === Stream methods ===

    async getStreamUrl(_id: string, _options: { signal?: AbortSignal } = {}): Promise<string> {
        throw new Error('YouTube playback uses the official embedded player; direct stream URLs are unavailable.');
    }

    // === Cover methods ===

    getCoverUrl(id: string, _size = '320'): string {
        const cleanId = this.stripPrefix(id);
        return `https://i.ytimg.com/vi/${cleanId}/hqdefault.jpg`;
    }

    getArtistPictureUrl(id: string, _size = '320'): string {
        const cleanId = this.stripPrefix(id);
        if (cleanId.startsWith('http')) return cleanId;
        return `https://i.ytimg.com/vi/${cleanId}/hqdefault.jpg`;
    }

    getVideoCoverUrl(_videoCoverId: string, fallbackCoverId: string, _size = '1280'): string {
        return this.getCoverUrl(fallbackCoverId);
    }

    extractStreamUrlFromManifest(): string | null {
        return null;
    }

    // === Download ===

    async downloadTrack(id: string, _quality?: string, _filename?: string, options: { signal?: AbortSignal } = {}): Promise<{ blob: Blob; url: string }> {
        void id;
        void options;
        throw new Error('YouTube downloads are unavailable. Use YouTube’s official offline features.');
    }

    // === Video stream ===

    async getVideoStreamUrl(id: string, options: { signal?: AbortSignal } = {}): Promise<string | null> {
        const cleanId = this.stripPrefix(id);
        try {
            const data = await this.fetchJSON(`/streams/${cleanId}`, {}, { signal: options.signal });
            const videoStream = (data.videoStreams || []).find((s: any) => s.url && s.mimeType?.startsWith('video/') && !s.videoOnly);
            if (videoStream) return videoStream.url;
            const anyVideo = (data.videoStreams || []).find((s: any) => s.url);
            if (anyVideo) return anyVideo.url;
        } catch { /* ignore */ }
        return null;
    }

    // === Cache ===

    async clearCache(): Promise<void> {
        this.streamCache.clear();
        this.trackCache.clear();
        this.searchCache.clear();
    }

    getCacheStats() {
        return { streamCache: this.streamCache.size, trackCache: this.trackCache.size };
    }
}

export const youtubeAPI = new YouTubeAPI();
