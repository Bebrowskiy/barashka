import { type Album, type Artist, type Playlist, type Track, type QualityPreset } from '../types';
import type { SearchProvider } from './storage';
import { db } from './db';
import {
    profileSettings,
    themeSettings,
    qualitySettings,
    equalizerSettings,
    crossfadeSettings,
    replayGainSettings,
    audioEffectsSettings,
    audioEnhancementsSettings,
    discordRPCSettings,
    musicProviderSettings,
    jamendoSettings,
    downloadSettings,
    contentBlockingSettings,
    scrobbleSettings,
    lastFMSettings,
    listenBrainzSettings,
    malojaSettings,
    libreFmSettings,
    volumeSettings,
    cardSettings,
    sidebarSettings,
    searchProviderSettings,
    audiusSettings,
    apiSettings,
    queueSettings,
} from './storage';
import { audioEngine } from './audio-engine';

export interface SyncData {
    version: 1 | 2 | 3;
    exportDate: string;
    app: 'barashka';
    profile: {
        nickname: string;
        avatar: string;
        bio: string;
        color: string;
    };
    settings: {
        theme: 'light' | 'dark' | 'system';
        quality: string;
        musicProvider: string;
        equalizer: { enabled: boolean; bandCount: number; gains: number[]; preamp: number; preset: string | null };
        crossfade: { enabled: boolean; duration: number; curve: string; autoCrossfade: boolean };
        replayGain: { mode: string; preamp: number };
        audioEffects: { speed: number; preservePitch: boolean };
        audioEnhancements: { monoAudio: boolean; exponentialVolume: boolean };
        discordRPC: { enabled: boolean; showDetails: boolean; showArtist: boolean; showAlbum: boolean; showTimestamp: boolean; showButtons: boolean };
        jamendo: { clientId: string; audioFormat: string };
        download: { quality: string; container: string; convertToMp3: boolean };
        scrobblePercentage: number;
        lastFM: { enabled: boolean; username: string; apiKey: string; apiSecret: string };
        listenBrainz: { enabled: boolean; token: string; customUrl: string };
        maloja: { enabled: boolean; url: string; apiKey: string };
        libreFm: { enabled: boolean; username: string };
        volume?: number;
        cardSettings?: { showQualityBadge: boolean; showTrackDates: boolean; coverArtSize: number };
        sidebarSettings?: { collapsed: boolean; width: number };
        searchProviders?: SearchProvider[];
        audius?: { appName: string; preferredNode: string; cacheTTL: number };
        apiInstances?: { instances: { url: string; version?: string }[] };
    };
    likedTracks: Track[];
    likedAlbums: Album[];
    likedArtists: Artist[];
    playlists: Playlist[];
    history: Track[];
    contentBlocking: { blockedTracks: string[]; blockedAlbums: string[]; blockedArtists: string[] };
    queue: {
        queue: Track[];
        shuffledQueue: Track[];
        originalQueueBeforeShuffle?: Track[];
        currentQueueIndex: number;
        shuffleActive: boolean;
        repeatMode: number;
    };
}

function minifyTrack(t: Track): Track {
    const {
        id, title, duration, artist, artists, album, cover, artwork, genre, source, userHandle,
        dominantColor, createdAt, viewCount, uploadDate, uploaderVerified, isLive, trackNumber,
        discNumber, releaseDate, copyright, isrc, playCount,
    } = t;
    return {
        id, title, duration, artist, artists,
        album: album ? { id: album.id, title: album.title, cover: album.cover, releaseDate: album.releaseDate } : undefined,
        cover, artwork, genre, source, userHandle, dominantColor, createdAt, viewCount, uploadDate,
        uploaderVerified, isLive, trackNumber, discNumber, releaseDate, copyright, isrc, playCount,
    };
}

function minifyAlbum(a: Album): Album {
    return {
        id: a.id, title: a.title, cover: a.cover, artist: typeof a.artist === 'object' ? a.artist?.name : a.artist,
        artistId: a.artistId, releaseDate: a.releaseDate, trackCount: a.trackCount, description: a.description,
        duration: a.duration, explicit: a.explicit, type: a.type, year: a.year,
    };
}

function minifyArtist(a: Artist): Artist {
    return {
        id: a.id, name: a.name, avatar: a.avatar || a.picture, monthlyListeners: a.monthlyListeners,
        verified: a.verified, bio: a.bio, handle: a.handle, coverPhoto: a.coverPhoto,
        followerCount: a.followerCount, trackCount: a.trackCount, location: a.location, isVerified: a.isVerified,
    };
}

async function imageToBase64(url: string): Promise<string> {
    if (!url || url.startsWith('data:')) return url;
    try {
        const response = await fetch(url);
        const blob = await response.blob();
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result as string);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });
    } catch {
        return '';
    }
}

function getHistoryWithPlayCount(history: Track[]): Track[] {
    return history.map((t: any) => ({
        ...minifyTrack(t),
        play_count: t.play_count || 1,
        timestamp: t.timestamp,
    }));
}

export async function exportSyncData(): Promise<SyncData> {
    const [likedTracks, likedAlbums, likedArtists, history, playlists] = await Promise.all([
        db.getFavorites('track'),
        db.getFavorites('album'),
        db.getFavorites('artist'),
        db.getHistory(10000),
        db.getPlaylists(),
    ]);
    const profile = profileSettings.get();

    let avatarBase64 = profile.avatar;
    if (profile.avatar && profile.avatar.startsWith('http')) {
        avatarBase64 = await imageToBase64(profile.avatar);
    }

    const savedQueue = queueSettings.get();

    return {
        version: 3,
        exportDate: new Date().toISOString(),
        app: 'barashka',
        profile: {
            nickname: profile.nickname,
            avatar: avatarBase64,
            bio: profile.bio,
            color: profile.color,
        },
        settings: {
            theme: themeSettings.get(),
            quality: qualitySettings.get(),
            musicProvider: musicProviderSettings.get(),
            equalizer: equalizerSettings.get(),
            crossfade: crossfadeSettings.get(),
            replayGain: replayGainSettings.get(),
            audioEffects: audioEffectsSettings.get(),
            audioEnhancements: audioEnhancementsSettings.get(),
            discordRPC: discordRPCSettings.get(),
            jamendo: { ...jamendoSettings.get(), clientId: '' },
            download: downloadSettings.get(),
            scrobblePercentage: scrobbleSettings.get().percentage,
            // Credentials must never be included in QR codes, links, or plain JSON exports.
            lastFM: { enabled: lastFMSettings.get().enabled, username: lastFMSettings.get().username, apiKey: '', apiSecret: '' },
            listenBrainz: { ...listenBrainzSettings.get(), token: '' },
            maloja: { ...malojaSettings.get(), apiKey: '' },
            libreFm: { enabled: libreFmSettings.get().enabled, username: libreFmSettings.get().username },
            volume: volumeSettings.get(),
            cardSettings: cardSettings.get(),
            sidebarSettings: sidebarSettings.get(),
            searchProviders: searchProviderSettings.get(),
            audius: audiusSettings.get(),
            apiInstances: apiSettings.get(),
        },
        likedTracks: likedTracks.map(minifyTrack),
        likedAlbums: likedAlbums.map(minifyAlbum),
        likedArtists: likedArtists.map(minifyArtist),
        playlists: playlists.map(playlist => ({ ...playlist, tracks: (playlist.tracks || []).map(minifyTrack) })),
        history: getHistoryWithPlayCount(history),
        contentBlocking: contentBlockingSettings.get(),
        queue: {
            queue: (savedQueue.queue || []).map(minifyTrack),
            shuffledQueue: (savedQueue.shuffledQueue || []).map(minifyTrack),
            originalQueueBeforeShuffle: (savedQueue.originalQueueBeforeShuffle || []).map(minifyTrack),
            currentQueueIndex: savedQueue.currentQueueIndex ?? -1,
            shuffleActive: savedQueue.shuffleActive || false,
            repeatMode: savedQueue.repeatMode ?? 0,
        },
    };
}

export async function importSyncData(data: SyncData, mode: 'merge' | 'replace' = 'merge'): Promise<{
    imported: number;
    skipped: number;
    breakdown: { profile: boolean; settings: boolean; tracks: number; albums: number; artists: number; playlists: number; playlistTracks: number; history: number };
}> {
    const breakdown = { profile: false, settings: false, tracks: 0, albums: 0, artists: 0, playlists: 0, playlistTracks: 0, history: 0 };

    if (data.profile && (mode === 'replace' || !profileSettings.get().nickname || profileSettings.get().nickname === 'Barashka User')) {
        profileSettings.set({
            nickname: data.profile.nickname || 'Barashka User',
            avatar: data.profile.avatar || '',
            bio: data.profile.bio || '',
            color: data.profile.color || '#6366f1',
        });
        breakdown.profile = true;
    }

    if (data.settings && mode === 'replace') {
        const incoming = data.settings;
        const currentLastFM = lastFMSettings.get();
        const currentListenBrainz = listenBrainzSettings.get();
        const currentMaloja = malojaSettings.get();
        const currentLibreFm = libreFmSettings.get();
        themeSettings.set(incoming.theme || 'system');
        qualitySettings.set(incoming.quality as QualityPreset);
        musicProviderSettings.set(incoming.musicProvider as any);
        equalizerSettings.set(incoming.equalizer as any);
        crossfadeSettings.set(incoming.crossfade as any);
        replayGainSettings.set(incoming.replayGain as any);
        audioEffectsSettings.set(incoming.audioEffects as any);
        audioEnhancementsSettings.set(incoming.audioEnhancements as any);
        discordRPCSettings.set(incoming.discordRPC as any);
        jamendoSettings.set(incoming.jamendo as any);
        downloadSettings.set(incoming.download as any);
        scrobbleSettings.set({ percentage: incoming.scrobblePercentage ?? scrobbleSettings.get().percentage });
        lastFMSettings.set({ enabled: incoming.lastFM?.enabled ?? currentLastFM.enabled, username: incoming.lastFM?.username ?? currentLastFM.username, token: currentLastFM.token, sessionKey: currentLastFM.sessionKey, apiKey: currentLastFM.apiKey, apiSecret: currentLastFM.apiSecret });
        listenBrainzSettings.set({ ...incoming.listenBrainz, token: currentListenBrainz.token });
        malojaSettings.set({ ...incoming.maloja, apiKey: currentMaloja.apiKey });
        libreFmSettings.set({ enabled: incoming.libreFm?.enabled ?? currentLibreFm.enabled, username: incoming.libreFm?.username ?? currentLibreFm.username, sessionKey: currentLibreFm.sessionKey });
        if (typeof incoming.volume === 'number') {
            volumeSettings.set(incoming.volume);
            audioEngine.setVolume(incoming.volume);
        }
        if (incoming.cardSettings) cardSettings.set(incoming.cardSettings);
        if (incoming.sidebarSettings) sidebarSettings.set(incoming.sidebarSettings);
        if (Array.isArray(incoming.searchProviders)) searchProviderSettings.set(incoming.searchProviders);
        if (incoming.audius) audiusSettings.set(incoming.audius);
        if (incoming.apiInstances) apiSettings.set(incoming.apiInstances);
        audioEngine.setQuality(incoming.quality as QualityPreset);
        audioEngine.applyAudioEffects();
        breakdown.settings = true;
    }

    const collections = await db.syncCollections({
        likedTracks: data.likedTracks || [],
        likedAlbums: data.likedAlbums || [],
        likedArtists: data.likedArtists || [],
        playlists: data.playlists || [],
        history: data.history || [],
    }, mode);
    breakdown.tracks = collections.tracks;
    breakdown.albums = collections.albums;
    breakdown.artists = collections.artists;
    breakdown.playlists = collections.playlists;
    breakdown.playlistTracks = collections.playlistTracks;
    breakdown.history = collections.history;

    if (data.contentBlocking) {
        const incoming = data.contentBlocking;
        if (mode === 'replace') contentBlockingSettings.set(incoming);
        else {
            const current = contentBlockingSettings.get();
            contentBlockingSettings.set({
                blockedTracks: [...new Set([...(current.blockedTracks || []), ...(incoming.blockedTracks || [])])],
                blockedAlbums: [...new Set([...(current.blockedAlbums || []), ...(incoming.blockedAlbums || [])])],
                blockedArtists: [...new Set([...(current.blockedArtists || []), ...(incoming.blockedArtists || [])])],
            });
        }
    }

    if (data.queue && mode === 'replace') {
        audioEngine.restoreQueueState({
            ...data.queue,
            originalQueueBeforeShuffle: data.queue.originalQueueBeforeShuffle || data.queue.queue || [],
        });
    }

    return {
        imported: Number(breakdown.profile) + Number(breakdown.settings) + breakdown.tracks + breakdown.albums + breakdown.artists + breakdown.playlists + breakdown.playlistTracks + breakdown.history,
        skipped: collections.skipped,
        breakdown,
    };
}


export function encodeSyncData(data: SyncData): string {
    const json = JSON.stringify(data);
    return btoa(unescape(encodeURIComponent(json)));
}

export function decodeSyncData(encoded: string): SyncData | null {
    try {
        const json = decodeURIComponent(escape(atob(encoded)));
        return validateSyncData(JSON.parse(json));
    } catch {
        return null;
    }
}

function validateSyncData(value: any): SyncData | null {
    if (!value || value.app !== 'barashka' || ![1, 2, 3].includes(value.version)) return null;
    if (!value.profile || !value.settings) return null;
    const data = value as SyncData;
    data.exportDate = typeof value.exportDate === 'string' ? value.exportDate : new Date(0).toISOString();
    data.profile = {
        nickname: typeof value.profile.nickname === 'string' ? value.profile.nickname : 'Barashka User',
        avatar: typeof value.profile.avatar === 'string' ? value.profile.avatar : '',
        bio: typeof value.profile.bio === 'string' ? value.profile.bio : '',
        color: typeof value.profile.color === 'string' ? value.profile.color : '#6366f1',
    };
    data.likedTracks = Array.isArray(value.likedTracks) ? value.likedTracks.filter(isTrack) : [];
    data.likedAlbums = Array.isArray(value.likedAlbums) ? value.likedAlbums.filter((item: any) => item && typeof item.id === 'string' && typeof item.title === 'string') : [];
    data.likedArtists = Array.isArray(value.likedArtists) ? value.likedArtists.filter((item: any) => item && typeof item.id === 'string' && typeof item.name === 'string') : [];
    data.playlists = Array.isArray(value.playlists)
        ? value.playlists
            .filter((item: any) => item && typeof item.id === 'string' && typeof item.title === 'string')
            .map((item: any) => {
                const playlist = { ...item, tracks: Array.isArray(item.tracks) ? item.tracks.filter(isTrack) : [] };
                if (typeof item.trackCount !== 'number') delete playlist.trackCount;
                return playlist;
            })
        : [];
    data.history = Array.isArray(value.history) ? value.history.filter(isTrack) : [];
    if (value.queue && Array.isArray(value.queue.queue)) {
        const { originalQueueBeforeShuffle, ...queue } = value.queue;
        data.queue = {
            ...queue,
            queue: value.queue.queue.filter(isTrack),
            shuffledQueue: Array.isArray(value.queue.shuffledQueue) ? value.queue.shuffledQueue.filter(isTrack) : [],
            ...(Array.isArray(originalQueueBeforeShuffle)
                ? { originalQueueBeforeShuffle: originalQueueBeforeShuffle.filter(isTrack) }
                : {}),
        };
    } else {
        data.queue = { queue: [], shuffledQueue: [], originalQueueBeforeShuffle: [], currentQueueIndex: -1, shuffleActive: false, repeatMode: 0 };
    }
    data.contentBlocking = {
        blockedTracks: Array.isArray(value.contentBlocking?.blockedTracks) ? value.contentBlocking.blockedTracks.filter((id: unknown) => typeof id === 'string') : [],
        blockedAlbums: Array.isArray(value.contentBlocking?.blockedAlbums) ? value.contentBlocking.blockedAlbums.filter((id: unknown) => typeof id === 'string') : [],
        blockedArtists: Array.isArray(value.contentBlocking?.blockedArtists) ? value.contentBlocking.blockedArtists.filter((id: unknown) => typeof id === 'string') : [],
    };
    // Older exports may predate optional settings added in v3. Preserve their
    // original settings and let the importer apply only fields that exist.
    data.settings = value.settings;
    return data;
}

function isTrack(value: any): value is Track {
    return Boolean(value && typeof value.id === 'string' && typeof value.title === 'string');
}

function bytesToBase64Url(bytes: Uint8Array): string {
    let binary = '';
    const stride = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += stride) {
        binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + stride, bytes.length)));
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(value: string): Uint8Array {
    const base64 = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4);
    const binary = atob(base64);
    return Uint8Array.from(binary, char => char.charCodeAt(0));
}

function checksum(value: string): string {
    let hash = 0x811c9dc5;
    for (let index = 0; index < value.length; index++) {
        hash ^= value.charCodeAt(index);
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
}

export interface SyncFrame {
    id: string;
    part: number;
    total: number;
    format: 'gzip' | 'plain';
    checksum: string;
    chunk: string;
}

export function parseSyncFrame(value: string): SyncFrame | null {
    const match = value.trim().match(/^BKSYNC3\|([a-zA-Z0-9-]{4,32})\|(\d{1,5})\/(\d{1,5})\|(gzip|plain)\|([a-f0-9]{8})\|([A-Za-z0-9_-]+)$/);
    if (!match) return null;
    const part = Number(match[2]);
    const total = Number(match[3]);
    if (total < 1 || total > 5000 || part < 1 || part > total) return null;
    return { id: match[1], part, total, format: match[4] as SyncFrame['format'], checksum: match[5], chunk: match[6] };
}

export async function createSyncFrames(data: SyncData, chunkSize = 850): Promise<string[]> {
    const jsonBytes = new TextEncoder().encode(JSON.stringify(data));
    let payload = jsonBytes;
    let format: SyncFrame['format'] = 'plain';
    if ('CompressionStream' in globalThis) {
        try {
            const compressed = new Blob([jsonBytes]).stream().pipeThrough(new CompressionStream('gzip'));
            payload = new Uint8Array(await new Response(compressed).arrayBuffer());
            format = 'gzip';
        } catch { /* use the uncompressed payload on older webviews */ }
    }
    const encoded = bytesToBase64Url(payload);
    const hash = checksum(encoded);
    const id = Math.random().toString(36).slice(2, 10);
    const total = Math.max(1, Math.ceil(encoded.length / chunkSize));
    if (total > 5000) throw new Error('This library is too large to transfer as QR frames. Export the backup file instead.');
    return Array.from({ length: total }, (_, index) => {
        const chunk = encoded.slice(index * chunkSize, (index + 1) * chunkSize);
        return `BKSYNC3|${id}|${index + 1}/${total}|${format}|${hash}|${chunk}`;
    });
}

export async function decodeSyncFrames(frames: string[]): Promise<SyncData | null> {
    const parsed = frames.map(parseSyncFrame).filter((frame): frame is SyncFrame => Boolean(frame));
    if (parsed.length === 0) return null;
    const first = parsed[0];
    if (parsed.some(frame => frame.id !== first.id || frame.total !== first.total || frame.format !== first.format || frame.checksum !== first.checksum)) return null;
    const chunks = new Map<number, string>();
    parsed.forEach(frame => chunks.set(frame.part, frame.chunk));
    if (chunks.size !== first.total) return null;
    let encoded = '';
    for (let part = 1; part <= first.total; part++) {
        const chunk = chunks.get(part);
        if (chunk === undefined) return null;
        encoded += chunk;
    }
    if (checksum(encoded) !== first.checksum) return null;
    try {
        let bytes = base64UrlToBytes(encoded);
        if (first.format === 'gzip') {
            if (!('DecompressionStream' in globalThis)) return null;
            const decompressed = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
            bytes = new Uint8Array(await new Response(decompressed).arrayBuffer());
        }
        return validateSyncData(JSON.parse(new TextDecoder().decode(bytes)));
    } catch { return null; }
}

export async function decodeSyncInput(input: string): Promise<SyncData | null> {
    const raw = input.trim();
    if (!raw) return null;
    if (raw.startsWith('{')) {
        try { return validateSyncData(JSON.parse(raw)); } catch { return null; }
    }
    const frames = raw.split(/[\r\n\s]+/).filter(line => parseSyncFrame(line));
    if (frames.length) return decodeSyncFrames(frames);
    const compressed = raw.match(/(?:#|\?|&)syncz=([^&\s]+)/)?.[1] || (raw.startsWith('BKSYNC3:') ? raw.slice(8) : '');
    if (compressed) {
        try {
            const bytes = base64UrlToBytes(compressed);
            if (!('DecompressionStream' in globalThis)) return null;
            const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
            return validateSyncData(JSON.parse(await new Response(stream).text()));
        } catch { return null; }
    }
    const encoded = raw.match(/(?:#|\?|&)sync=([A-Za-z0-9+/=_-]+)/)?.[1]
        || raw.match(/[?&]d=([A-Za-z0-9+/=_-]+)/)?.[1]
        || raw;
    return decodeSyncData(encoded);
}

export function getDataSize(data: SyncData): number {
    return new Blob([JSON.stringify(data)]).size;
}

export function formatDataSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
