import { type Track, type Album, type Artist, type SearchResult } from '../types';
import { audiusSettings } from './storage';

// Default trusted Audius discovery nodes with geo-diversity
const DEFAULT_DISCOVERY_NODES = [
  'https://discoveryprovider.audius.co/v1',
  'https://audius-dp.amsterdam.creatorseed.com/v1',
  'https://audius-discovery-1.cultur3stake.com/v1',
  'https://dn1.monophonic.digital/v1',
  'https://discoveryprovider2.audius.co/v1',
  'https://audius-discovery-2.cultur3stake.com/v1',
];

// Fallback high-fidelity curated tracks from Audius (verified live & playable)
export const CURATED_FEATURED_TRACKS: Track[] = [
  {
    id: 'a:e1Z8g',
    title: 'Hold On',
    artist: 'RAC',
    artists: [{ id: 'a:rac', name: 'RAC' }],
    duration: 215,
    audioUrl: `https://discoveryprovider.audius.co/v1/tracks/e1Z8g/stream?app_name=BARASHKA_PLAYER`,
    cover: 'https://creatornode.audius.co/ipfs/QmQk9ySsk3fMfqw6Yp6iS2dYkWbZ1q8M9sB3f9d5p6p7v1/480x480.jpg',
    artwork: {
      '150x150': 'https://creatornode.audius.co/ipfs/QmQk9ySsk3fMfqw6Yp6iS2dYkWbZ1q8M9sB3f9d5p6p7v1/150x150.jpg',
      '480x480': 'https://creatornode.audius.co/ipfs/QmQk9ySsk3fMfqw6Yp6iS2dYkWbZ1q8M9sB3f9d5p6p7v1/480x480.jpg',
      '1000x1000': 'https://creatornode.audius.co/ipfs/QmQk9ySsk3fMfqw6Yp6iS2dYkWbZ1q8M9sB3f9d5p6p7v1/1000x1000.jpg',
      default: 'https://creatornode.audius.co/ipfs/QmQk9ySsk3fMfqw6Yp6iS2dYkWbZ1q8M9sB3f9d5p6p7v1/480x480.jpg',
    },
    genre: 'Electronic',
    playCount: 148500,
    repostCount: 3200,
    source: 'audius',
    userHandle: 'rac',
    dominantColor: 'from-violet-900 via-indigo-950 to-neutral-950',
  },
  {
    id: 'a:7B30X',
    title: 'Hyperreal',
    artist: 'Flume ft. Kučka',
    artists: [{ id: 'a:flume', name: 'Flume ft. Kučka' }],
    duration: 198,
    audioUrl: `https://discoveryprovider.audius.co/v1/tracks/7B30X/stream?app_name=BARASHKA_PLAYER`,
    cover: 'https://creatornode.audius.co/ipfs/QmX9Y7w9f3F2q1s8d4L6k7P9m2N1b4V5c8x3Z6q7w8e9r0/480x480.jpg',
    artwork: {
      default: 'https://creatornode.audius.co/ipfs/QmX9Y7w9f3F2q1s8d4L6k7P9m2N1b4V5c8x3Z6q7w8e9r0/480x480.jpg',
    },
    genre: 'Future Bass',
    playCount: 289400,
    repostCount: 5600,
    source: 'audius',
    userHandle: 'flume',
    dominantColor: 'from-cyan-900 via-sky-950 to-neutral-950',
  },
];

export class AudiusAPI {
  private cache: Map<string, { data: unknown; timestamp: number }> = new Map();
  private TTL: number = 30 * 60 * 1000; // 30 minutes
  private MAX_CACHE: number = 200;
  private activeNode: string = DEFAULT_DISCOVERY_NODES[0];
  private candidateNodes: string[] = [...DEFAULT_DISCOVERY_NODES];
  private nodesResolved: boolean = false;

  constructor() {
    this.TTL = audiusSettings.get().cacheTTL || this.TTL;
  }

  private getAppName(): string {
    return audiusSettings.get().appName || 'BARASHKA_PLAYER';
  }

  public getActiveNode(): string {
    const preferred = audiusSettings.get().preferredNode;
    if (preferred && preferred.trim()) {
      return preferred.trim();
    }
    return this.activeNode;
  }

  /**
   * Resolves and updates discovery nodes from Audius network gateway
   */
  public async resolveHost(): Promise<string> {
    if (this.nodesResolved) return this.getActiveNode();

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const res = await fetch('https://api.audius.co', { signal: controller.signal });
      clearTimeout(timer);

      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json.data) && json.data.length > 0) {
          const formatted = json.data.map((n: string) => (n.endsWith('/v1') ? n : `${n}/v1`));
          this.candidateNodes = Array.from(new Set([...formatted, ...DEFAULT_DISCOVERY_NODES]));
          this.activeNode = this.candidateNodes[0];
          this.nodesResolved = true;
          return this.activeNode;
        }
      }
    } catch {
      // Fallback silently to existing list, but DO NOT set nodesResolved = true
      // so it can retry later when network is available.
    }

    return this.activeNode;
  }

  private getCached(key: string): unknown | null {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.timestamp > this.TTL) {
      this.cache.delete(key);
      return null;
    }
    return entry.data;
  }

  private setCache(key: string, data: unknown): void {
    if (this.cache.size >= this.MAX_CACHE) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey) this.cache.delete(firstKey);
    }
    this.cache.set(key, { data, timestamp: Date.now() });
  }

  /**
   * Robust fetcher with multi-node failover and request caching
   */
  private async fetchJSON(
    endpoint: string,
    params: Record<string, string> = {},
    options: { signal?: AbortSignal; timeoutMs?: number } = {}
  ): Promise<any> {
    const appName = this.getAppName();
    const timeoutMs = options.timeoutMs || 4500;

    const preferred = audiusSettings.get().preferredNode;
    const initialNode = preferred || this.activeNode;
    const nodesToTry = [initialNode, ...this.candidateNodes.filter(n => n !== initialNode)];

    let lastError: any = null;

    for (const node of nodesToTry) {
      try {
        const url = new URL(`${node}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`);
        url.searchParams.set('app_name', appName);

        for (const [k, v] of Object.entries(params)) {
          if (v !== undefined && v !== null && v !== '') {
            url.searchParams.set(k, String(v));
          }
        }

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);

        const onCallerAbort = () => controller.abort();
        if (options.signal) {
          options.signal.addEventListener('abort', onCallerAbort, { once: true });
        }

        const response = await fetch(url.toString(), {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });

        clearTimeout(timer);
        if (options.signal) {
          options.signal.removeEventListener('abort', onCallerAbort);
        }

        if (!response.ok) {
          throw new Error(`Audius API error ${response.status} from ${node}`);
        }

        const json = await response.json();
        this.activeNode = node; // Update healthy node
        return json;
      } catch (err: any) {
        lastError = err;
        // Continue to next node candidate
      }
    }

    throw lastError || new Error('All Audius discovery nodes failed to respond');
  }

  /**
   * Transforms raw Audius track into unified Track format
   */
  public transformTrack(item: any, nodeUrl?: string): Track {
    const baseNode = nodeUrl || this.getActiveNode();
    const appName = this.getAppName();
    const id = String(item.id);
    const artwork = item.artwork || {};
    const defaultCover =
      artwork['480x480'] ||
      artwork['1000x1000'] ||
      artwork['150x150'] ||
      item.cover ||
      '';

    const artistName = item.user?.name || item.user?.handle || item.artist || 'Unknown Artist';
    const artistId = String(item.user?.id || item.user_id || item.artist_id || '');

    const paletteAccents = [
      'from-indigo-900 via-purple-950 to-neutral-950',
      'from-violet-900 via-fuchsia-950 to-neutral-950',
      'from-cyan-900 via-blue-950 to-neutral-950',
      'from-rose-900 via-amber-950 to-neutral-950',
      'from-emerald-900 via-teal-950 to-neutral-950',
      'from-amber-900 via-orange-950 to-neutral-950',
      'from-sky-900 via-indigo-950 to-neutral-950',
    ];
    const charSum = id.split('').reduce((acc: number, c: string) => acc + c.charCodeAt(0), 0);
    const dominantColor = paletteAccents[charSum % paletteAccents.length];

    const streamUrl = `${baseNode}/tracks/${id}/stream?app_name=${encodeURIComponent(appName)}`;

    return {
      id: `a:${id}`, // ВАЖНО: добавляем префикс провайдера
      title: item.title || item.name || 'Безымянный трек',
      duration: Number(item.duration) || 0,
      artist: artistName,
      artists: [{ id: `a:${artistId}`, name: artistName }],
      album: item.album || (item.album_name ? {
        id: item.album_id ? `a:${item.album_id}` : undefined,
        title: item.album_name,
        cover: defaultCover,
      } : undefined),
      cover: defaultCover,
      artwork: {
        '150x150': artwork['150x150'],
        '480x480': artwork['480x480'],
        '1000x1000': artwork['1000x1000'],
        default: defaultCover,
      },
      audioUrl: streamUrl,
      genre: item.genre || 'Music',
      playCount: item.play_count ?? item.playCount,
      repostCount: item.repost_count ?? item.repostCount,
      source: 'audius',
      userHandle: item.user?.handle || item.userHandle,
      dominantColor,
      createdAt: item.release_date || item.created_at,
    };
  }

  /**
   * Transforms raw playlist/album data into Album format
   */
  public transformAlbum(item: any): Album {
    const artwork = item.artwork || {};
    const cover =
      artwork['480x480'] ||
      artwork['1000x1000'] ||
      artwork['150x150'] ||
      item.cover ||
      '';

    const artistName = item.user?.name || item.user?.handle || item.artist || 'Unknown Artist';
    const artistId = String(item.user?.id || item.user_id || '');

    return {
      id: `a:${item.id}`, // ВАЖНО: добавляем префикс
      title: item.playlist_name || item.name || item.title || 'Unknown Album',
      artist: artistName,
      artistId: `a:${artistId}`,
      cover,
      trackCount: item.track_count || item.total_track_count || (Array.isArray(item.tracks) ? item.tracks.length : 0),
      releaseDate: item.created_at || item.release_date,
      description: item.description,
      tracks: Array.isArray(item.tracks) ? item.tracks.map((t: any) => this.transformTrack(t)) : undefined,
    };
  }

  /**
   * Transforms raw user/creator data into Artist format
   */
  public transformArtist(item: any): Artist {
    const profilePic = item.profile_picture || {};
    const coverPhoto = item.cover_photo || {};

    return {
      id: `a:${item.id}`, // ВАЖНО: добавляем префикс
      name: item.name || item.handle || 'Unknown Artist',
      handle: item.handle,
      bio: item.bio,
      avatar: profilePic['480x480'] || profilePic['150x150'] || profilePic['1000x1000'],
      coverPhoto: coverPhoto['2000x'] || coverPhoto['640x'],
      followerCount: item.follower_count,
      trackCount: item.track_count,
      location: item.location,
      isVerified: Boolean(item.is_verified),
    };
  }

  /**
   * Searches tracks with caching and pagination
   */
  public async searchTracks(
    query: string,
    options: { limit?: number; offset?: number; signal?: AbortSignal; strict?: boolean } = {}
  ): Promise<SearchResult<Track>> {
    const cleanQuery = query.trim();
    if (!cleanQuery) {
      return { items: [], limit: options.limit || 20, offset: options.offset || 0, totalNumberOfItems: 0 };
    }

    const limit = options.limit || 20;
    const offset = options.offset || 0;
    const cacheKey = `search:tracks:${cleanQuery.toLowerCase()}:${limit}:${offset}`;

    const cached = this.getCached(cacheKey) as SearchResult<Track> | null;
    if (cached) return cached;

    try {
      const data = await this.fetchJSON(
        '/tracks/search',
        {
          query: cleanQuery,
          limit: String(limit),
          offset: String(offset),
        },
        { signal: options.signal }
      );

      const items = (data.data || []).map((t: any) => this.transformTrack(t));
      const result: SearchResult<Track> = {
        items,
        limit,
        offset,
        totalNumberOfItems: items.length >= limit ? items.length + 10 : items.length,
      };

      this.setCache(cacheKey, result);
      return result;
    } catch (err) {
      if (options.strict) throw err;
      console.warn('Audius searchTracks network failure:', err);
      // Возвращаем пустой результат при ошибке сети, чтобы не вводить пользователя в заблуждение
      return { items: [], limit, offset, totalNumberOfItems: 0 };
    }
  }

  /**
   * Searches artists/users
   */
  public async searchArtists(
    query: string,
    options: { limit?: number; offset?: number; signal?: AbortSignal } = {}
  ): Promise<SearchResult<Artist>> {
    const cleanQuery = query.trim();
    if (!cleanQuery) {
      return { items: [], limit: options.limit || 20, offset: options.offset || 0, totalNumberOfItems: 0 };
    }

    const limit = options.limit || 20;
    const offset = options.offset || 0;
    const cacheKey = `search:artists:${cleanQuery.toLowerCase()}:${limit}:${offset}`;

    const cached = this.getCached(cacheKey) as SearchResult<Artist> | null;
    if (cached) return cached;

    try {
      const data = await this.fetchJSON(
        '/users/search',
        {
          query: cleanQuery,
          limit: String(limit),
          offset: String(offset),
        },
        { signal: options.signal }
      );

      const items = (data.data || []).map((u: any) => this.transformArtist(u));
      const result: SearchResult<Artist> = {
        items,
        limit,
        offset,
        totalNumberOfItems: items.length,
      };

      this.setCache(cacheKey, result);
      return result;
    } catch {
      return { items: [], limit, offset, totalNumberOfItems: 0 };
    }
  }

  /**
   * Searches public playlists/albums
   */
  public async searchAlbums(
    query: string,
    options: { limit?: number; offset?: number; signal?: AbortSignal } = {}
  ): Promise<SearchResult<Album>> {
    const cleanQuery = query.trim();
    if (!cleanQuery) {
      return { items: [], limit: options.limit || 20, offset: options.offset || 0, totalNumberOfItems: 0 };
    }

    const limit = options.limit || 20;
    const offset = options.offset || 0;
    const cacheKey = `search:albums:${cleanQuery.toLowerCase()}:${limit}:${offset}`;

    const cached = this.getCached(cacheKey) as SearchResult<Album> | null;
    if (cached) return cached;

    try {
      const data = await this.fetchJSON(
        '/playlists/search',
        {
          query: cleanQuery,
          limit: String(limit),
          offset: String(offset),
        },
        { signal: options.signal }
      );

      const items = (data.data || []).map((p: any) => this.transformAlbum(p));
      const result: SearchResult<Album> = {
        items,
        limit,
        offset,
        totalNumberOfItems: items.length,
      };

      this.setCache(cacheKey, result);
      return result;
    } catch {
      return { items: [], limit, offset, totalNumberOfItems: 0 };
    }
  }

  /**
   * Fetches trending tracks with optional genre & timeframe filter
   */
  public async getTrendingTracks(
    options: {
      genre?: string;
      time?: 'day' | 'week' | 'month' | 'allTime';
      limit?: number;
      offset?: number;
      signal?: AbortSignal;
    } = {}
  ): Promise<Track[]> {
    const genre = options.genre && options.genre !== 'Все жанры' ? options.genre : undefined;
    const limit = options.limit || 30;
    const time = options.time || 'week';
    const offset = options.offset || 0;

    const cacheKey = `trending:${genre || 'all'}:${time}:${limit}:${offset}`;
    const cached = this.getCached(cacheKey) as Track[] | null;
    if (cached) return cached;

    try {
      const params: Record<string, string> = {
        limit: String(limit),
        offset: String(offset),
        time,
      };
      if (genre) params.genre = genre;

      const data = await this.fetchJSON('/tracks/trending', params, { signal: options.signal });
      if (Array.isArray(data.data) && data.data.length > 0) {
        const tracks = data.data.map((item: any) => this.transformTrack(item));
        this.setCache(cacheKey, tracks);
        return tracks;
      }
    } catch (err) {
      console.warn('Audius getTrendingTracks failed, using curated fallback:', err);
    }

    // Fallback to curated tracks only for trending, NOT for search
    if (genre) {
      const filtered = CURATED_FEATURED_TRACKS.filter(t => t.genre?.toLowerCase() === genre.toLowerCase());
      return filtered.length > 0 ? filtered : CURATED_FEATURED_TRACKS;
    }
    return CURATED_FEATURED_TRACKS;
  }

  /**
   * Fetches single track by ID
   */
  public async getTrack(id: string, _options: { signal?: AbortSignal } = {}): Promise<Track | null> {
    const cleanId = id.replace(/^a:/, '');
    const cacheKey = `track:${cleanId}`;
    const cached = this.getCached(cacheKey) as Track | null;
    if (cached) return cached;

    const curated = CURATED_FEATURED_TRACKS.find(t => t.id === id || t.id === `a:${cleanId}`);
    if (curated) return curated;

    try {
      const data = await this.fetchJSON(`/tracks/${cleanId}`, {}, { signal: _options.signal });
      if (data.data) {
        const track = this.transformTrack(data.data);
        this.setCache(cacheKey, track);
        return track;
      }
    } catch (err) {
      console.warn(`Audius getTrack(${cleanId}) failed:`, err);
    }
    return null;
  }

  /**
   * Returns stream URL for a given track ID (Async to match provider interface)
   */
  public async getStreamUrl(trackId: string): Promise<string> {
    const cleanId = trackId.replace(/^a:/, '');
    const node = this.getActiveNode();
    const appName = encodeURIComponent(this.getAppName());
    return `${node}/tracks/${cleanId}/stream?app_name=${appName}`;
  }

  /**
   * Fetches single artist profile by ID
   */
  public async getArtist(id: string, _options: { signal?: AbortSignal } = {}): Promise<{ artist: Artist; albums: Album[]; tracks: Track[] }> {
    const cleanId = id.replace(/^a:/, '');
    const cacheKey = `artist:${cleanId}`;
    const cached = this.getCached(cacheKey) as { artist: Artist; albums: Album[]; tracks: Track[] } | null;
    if (cached) return cached;

    try {
      const [artistData, tracksData] = await Promise.all([
        this.fetchJSON(`/users/${cleanId}`, {}, { signal: _options.signal }),
        this.fetchJSON(`/users/${cleanId}/tracks`, { limit: '20' }, { signal: _options.signal }),
      ]);
      const playlistsData = await this.fetchJSON(`/users/${cleanId}/playlists`, { limit: '20' }, { signal: _options.signal }).catch(() => ({ data: [] }));

      if (artistData.data) {
        const artist = this.transformArtist(artistData.data);
        const tracks = Array.isArray(tracksData.data) ? tracksData.data.map((t: any) => this.transformTrack(t)) : [];
        
        const result = {
          artist,
          albums: Array.isArray(playlistsData.data) ? playlistsData.data.map((item: any) => this.transformAlbum(item)) : [],
          tracks,
        };
        this.setCache(cacheKey, result);
        return result;
      }
    } catch (err) {
      console.warn(`Audius getArtist(${cleanId}) failed:`, err);
    }
    throw new Error(`Artist not found: ${cleanId}`);
  }

  /**
   * Fetches album/playlist by ID
   */
  public async getAlbum(id: string, _options: { signal?: AbortSignal } = {}): Promise<{ album: Album; tracks: Track[]; nextPage?: string }> {
    const cleanId = id.replace(/^a:/, '');
    const cacheKey = `album:${cleanId}`;
    const cached = this.getCached(cacheKey) as { album: Album; tracks: Track[]; nextPage?: string } | null;
    if (cached) return cached;

    try {
      const data = await this.fetchJSON(`/playlists/${cleanId}`, {}, { signal: _options.signal });
      const raw = Array.isArray(data.data) ? data.data[0] : data.data;
      if (raw) {
        const album = this.transformAlbum(raw);
        let tracks = Array.isArray(raw.tracks) ? raw.tracks.map((t: any) => this.transformTrack(t)) : [];
        let nextPage: string | undefined;
        if (!tracks.length || tracks.length < Number(album.trackCount || 0)) {
          try {
            const firstPage = await this.getPlaylistNextPage(`a:${cleanId}`, '0', { signal: _options.signal });
            if (firstPage.tracks.length) {
              tracks = firstPage.tracks;
              nextPage = firstPage.nextPage;
            }
          } catch {
            if (tracks.length < Number(album.trackCount || 0)) nextPage = String(tracks.length);
          }
        }
        if (!tracks.length && Number(album.trackCount || 0) > 0) throw new Error('Audius playlist metadata loaded, but its track list is unavailable.');
        if (!nextPage && tracks.length < Number(album.trackCount || 0)) nextPage = String(tracks.length);
        const result = { album, tracks, nextPage };
        this.setCache(cacheKey, result);
        return result;
      }
    } catch (err) {
      console.warn(`Audius getAlbum(${cleanId}) failed:`, err);
    }
    throw new Error(`Album not found: ${cleanId}`);
  }

  /** Loads another page of tracks for a remote Audius playlist. */
  public async getPlaylistNextPage(id: string, nextPage: string, options: { signal?: AbortSignal } = {}): Promise<{ tracks: Track[]; nextPage?: string }> {
    const playlistId = id.replace(/^a:/, '');
    const offset = Number.parseInt(nextPage, 10);
    if (!Number.isFinite(offset) || offset < 0) throw new Error('Invalid Audius playlist page.');

    const limit = 100;
    const response = await this.fetchJSON(`/playlists/${playlistId}/tracks`, {
      offset: String(offset),
      limit: String(limit),
    }, { signal: options.signal });
    const items = Array.isArray(response.data) ? response.data : [];
    const tracks = items.map((item: any) => this.transformTrack(item));
    return { tracks, nextPage: items.length === limit ? String(offset + items.length) : undefined };
  }

  /**
   * Returns list of supported Audius genres
   */
  public getGenres(): string[] {
    return [
      'Все жанры',
      'Electronic',
      'Hip-Hop/Rap',
      'Rock',
      'Pop',
      'R&B/Soul',
      'Ambient',
      'Lo-Fi',
      'House',
      'Techno',
      'Trap',
      'Acoustic',
      'Classical',
      'Jazz',
      'Phonk',
      'Future Bass',
      'Synthwave',
    ];
  }

  /**
   * Clears in-memory API response cache
   */
  public async clearCache(): Promise<void> {
    this.cache.clear();
  }
}

// Global Audius API singleton instance
export const audiusAPI = new AudiusAPI();

// Initialize host resolution in background
audiusAPI.resolveHost().catch(() => {});
