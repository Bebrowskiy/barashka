import { type Track, type Album, type Artist, type QualityPreset, type SearchResult } from '../types';
import { youtubeAPI } from './youtube-api';
import { jamendoAPI } from './jamendo-api';
import { internetArchiveAPI } from './internet-archive-api';
import { audiusAPI } from './audius-api';
import { musicProviderSettings } from './storage';
import type { SearchProvider } from './storage';

export interface SearchProviderResult {
    provider: SearchProvider;
    status: 'success' | 'empty' | 'error';
    count: number;
}

function getProviderFromId(id: string): string {
    if (id.startsWith('y:')) return 'youtube';
    if (id.startsWith('j:')) return 'jamendo';
    if (id.startsWith('ia:')) return 'internet_archive';
    if (id.startsWith('a:')) return 'audius';
    return musicProviderSettings.get();
}

class MusicAPIClient {
    private cache: Map<string, { data: unknown; timestamp: number }> = new Map();
    private streamCache: Map<string, string> = new Map();
    private TTL = 30 * 60 * 1000;
    private MAX_CACHE = 200;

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

    private getActiveProvider(): string {
        return musicProviderSettings.get();
    }

    getProviderFromId(id: string): string {
        return getProviderFromId(id);
    }

    stripProviderPrefix(id: string): string {
        if (id.startsWith('y:')) return id.slice(2);
        if (id.startsWith('j:')) return id.slice(2);
        if (id.startsWith('ia:')) return id.slice(2);
        if (id.startsWith('a:')) return id.slice(2);
        return id;
    }

    getCoverUrl(coverId: string | number | undefined, _size: string = '320'): string {
        if (!coverId) return '';
        if (typeof coverId === 'string') {
            if (coverId.startsWith('http')) return coverId;
            if (coverId.startsWith('blob:')) return coverId;
        }
        return '';
    }

    getArtistPictureUrl(pictureId: string | number | undefined, _size: string = '320'): string {
        if (!pictureId) return '';
        if (typeof pictureId === 'string') {
            if (pictureId.startsWith('http')) return pictureId;
        }
        return '';
    }

    async searchTracks(query: string, options: { limit?: number; offset?: number; signal?: AbortSignal } = {}): Promise<SearchResult> {
        if (this.getActiveProvider() === 'internet_archive') {
            return internetArchiveAPI.searchTracks(query, options);
        }
        if (this.getActiveProvider() === 'jamendo') {
            return jamendoAPI.searchTracks(query, options);
      }
        if (this.getActiveProvider() === 'audius') {
            return audiusAPI.searchTracks(query, options);
      }
        return youtubeAPI.searchTracks(query, { limit: options.limit, signal: options.signal });
    }

    async searchTracksDetailed(
        query: string,
        options: { limit?: number; providers?: SearchProvider[]; youtubeFilter?: 'all' | 'videos' | 'music_songs' | 'music_videos'; signal?: AbortSignal } = {},
    ): Promise<{ result: SearchResult; providers: SearchProviderResult[] }> {
        const limit = options.limit || 20;
        const providers = options.providers || ['youtube', 'audius', 'internet_archive', 'jamendo'];
        const tasks = providers.map(provider => {
            switch (provider) {
                case 'youtube':
                    return youtubeAPI.searchTracks(query, { limit, signal: options.signal, filter: options.youtubeFilter });
                case 'audius':
                    return audiusAPI.searchTracks(query, { limit, signal: options.signal });
                case 'internet_archive':
                    return internetArchiveAPI.searchTracks(query, { limit, signal: options.signal });
                case 'jamendo':
                    return jamendoAPI.searchTracks(query, { limit, signal: options.signal });
            }
        });
        const settled = await Promise.allSettled(tasks);
        const items: Track[] = [];
        const providerResults: SearchProviderResult[] = [];
        let totalNumberOfItems = 0;

        settled.forEach((entry, index) => {
            const provider = providers[index];
            if (entry.status === 'rejected') {
                providerResults.push({ provider, status: 'error', count: 0 });
                return;
            }
            const result = entry.value;
            providerResults.push({ provider, status: result.items.length ? 'success' : 'empty', count: result.items.length });
            totalNumberOfItems += result.totalNumberOfItems;
            items.push(...result.items);
        });

        const uniqueItems = [...new Map(items.map(track => [track.id, track])).values()].slice(0, limit);
        return {
            result: { items: uniqueItems, limit, offset: 0, totalNumberOfItems },
            providers: providerResults,
        };
    }

    async searchArtists(query: string, options: { limit?: number; offset?: number; signal?: AbortSignal } = {}): Promise<SearchResult<Artist>> {
        if (this.getActiveProvider() === 'internet_archive') {
            return internetArchiveAPI.searchArtists(query, options);
        }
        if (this.getActiveProvider() === 'jamendo') {
            return jamendoAPI.searchArtists(query, options);
        }
        if (this.getActiveProvider() === 'audius') {
            return audiusAPI.searchArtists(query, options);
        }
        return youtubeAPI.searchArtists(query, { limit: options.limit, signal: options.signal });
    }

    async searchAlbums(query: string, options: { limit?: number; offset?: number; signal?: AbortSignal } = {}): Promise<SearchResult<Album>> {
        if (this.getActiveProvider() === 'internet_archive') {
            return internetArchiveAPI.searchAlbums(query, options);
        }
        if (this.getActiveProvider() === 'jamendo') {
            return jamendoAPI.searchAlbums(query, options);
        }
        if (this.getActiveProvider() === 'audius') {
            return audiusAPI.searchAlbums(query, options);
        }
        return youtubeAPI.searchAlbums(query, { limit: options.limit, signal: options.signal });
    }

    async searchAlbumsFromProviders(query: string, providers: SearchProvider[], options: { limit?: number; signal?: AbortSignal } = {}): Promise<Album[]> {
        const sources = providers.filter(provider => provider !== 'youtube');
        const results = await Promise.allSettled(sources.map(provider => {
            switch (provider) {
                case 'audius': return audiusAPI.searchAlbums(query, { limit: options.limit, signal: options.signal });
                case 'internet_archive': return internetArchiveAPI.searchAlbums(query, { limit: options.limit, signal: options.signal });
                case 'jamendo': return jamendoAPI.searchAlbums(query, { limit: options.limit, signal: options.signal });
            }
        }));
        const albums: Album[] = [];
        results.forEach(result => { if (result.status === 'fulfilled') albums.push(...result.value.items); });
        return [...new Map<string, Album>(albums.map(album => [album.id, album])).values()];
    }

    async searchArtistsFromProviders(query: string, providers: SearchProvider[], options: { limit?: number; signal?: AbortSignal } = {}): Promise<Artist[]> {
        const sources = providers.filter(provider => provider !== 'youtube');
        const results = await Promise.allSettled(sources.map(provider => {
            switch (provider) {
                case 'audius': return audiusAPI.searchArtists(query, { limit: options.limit, signal: options.signal });
                case 'internet_archive': return internetArchiveAPI.searchArtists(query, { limit: options.limit, signal: options.signal });
                case 'jamendo': return jamendoAPI.searchArtists(query, { limit: options.limit, signal: options.signal });
            }
        }));
        const artists: Artist[] = [];
        results.forEach(result => { if (result.status === 'fulfilled') artists.push(...result.value.items); });
        return [...new Map<string, Artist>(artists.map(artist => [artist.id, artist])).values()];
    }

    async getTrack(id: string, _quality?: QualityPreset): Promise<Track> {
        if (id.startsWith('ia:')) return internetArchiveAPI.getTrack(id);
        if (id.startsWith('j:')) return jamendoAPI.getTrack(id);
        if (id.startsWith('a:')) return audiusAPI.getTrack(id);
        return youtubeAPI.getTrack(id);
    }

    async getStreamUrl(id: string, _quality?: QualityPreset): Promise<string> {
        if (id.startsWith('ia:')) return internetArchiveAPI.getStreamUrl(id);
        if (id.startsWith('j:')) return jamendoAPI.getStreamUrl(id);
        if (id.startsWith('a:')) return audiusAPI.getStreamUrl(id);
        return youtubeAPI.getStreamUrl(id);
    }

    async getAlbum(id: string): Promise<{ album: Album; tracks: Track[] }> {
        if (id.startsWith('ia:')) return internetArchiveAPI.getAlbum(id);
        if (id.startsWith('j:')) return jamendoAPI.getAlbum(id);
        if (id.startsWith('a:')) return audiusAPI.getAlbum(id);
        const playlist = await youtubeAPI.getPlaylist(id);
        return {
            album: {
                id: playlist.playlist.id,
                title: playlist.playlist.title,
                cover: playlist.playlist.cover,
            },
            tracks: playlist.tracks,
        };
    }

    async getArtist(id: string): Promise<{ artist: Artist; albums: Album[]; tracks: Track[]; nextPage?: string }> {
        if (id.startsWith('ia:')) return internetArchiveAPI.getArtist(id);
        if (id.startsWith('j:')) return jamendoAPI.getArtist(id);
        if (id.startsWith('a:')) return audiusAPI.getArtist(id);
        return youtubeAPI.getArtist(id);
    }

    async getPlaylist(id: string): Promise<{ playlist: any; tracks: Track[] }> {
        if (id.startsWith('ia:')) {
            const { album, tracks } = await internetArchiveAPI.getAlbum(id);
            return { playlist: album, tracks };
        }
        if (id.startsWith('j:')) {
            const { album, tracks } = await jamendoAPI.getAlbum(id);
            return { playlist: album, tracks };
        }
        if (id.startsWith('a:')) {
            const { album, tracks, nextPage } = await audiusAPI.getAlbum(id);
            return { playlist: { ...album, creator: typeof album.artist === 'string' ? album.artist : album.artist?.name, nextPage }, tracks };
        }
        return youtubeAPI.getPlaylist(id);
    }

    async getPlaylistNextPage(id: string, nextPage: string): Promise<{ tracks: Track[]; nextPage?: string }> {
        if (id.startsWith('a:')) return audiusAPI.getPlaylistNextPage(id, nextPage);
        return youtubeAPI.getPlaylistNextPage(id, nextPage);
    }

    async getTrackRecommendations(id: string): Promise<Track[]> {
        if (id.startsWith('ia:')) return internetArchiveAPI.getTrackRecommendations(id);
        if (id.startsWith('j:')) return jamendoAPI.getTrackRecommendations(id);
        if (id.startsWith('a:')) {
            const track = await audiusAPI.getTrack(id);
            const artistId = track?.artists?.[0]?.id;
            if (!artistId) return [];
            const artist = await audiusAPI.getArtist(artistId);
            return artist.tracks.filter(item => item.id !== id).slice(0, 20);
        }
        return youtubeAPI.getTrackRecommendations(id);
    }

    async clearCache(): Promise<void> {
        this.cache.clear();
        this.streamCache.clear();
        await youtubeAPI.clearCache();
        await audiusAPI.clearCache();
        await jamendoAPI.clearCache();
        await internetArchiveAPI.clearCache();
    }
}

export const musicAPI = new MusicAPIClient();
