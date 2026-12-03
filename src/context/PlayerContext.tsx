import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { audioEngine, type PlayerState } from '../lib/audio-engine';
import { musicAPI } from '../lib/music-api';
import { youtubeAPI } from '../lib/youtube-api';
import { db } from '../lib/db';
import { themeSettings, discordRPCSettings } from '../lib/storage';
import { scrobbler } from '../lib/scrobbler';
import { discordRPC } from '../lib/discord-rpc';
import type { Track, Album, Artist, Playlist, RepeatMode, QualityPreset } from '../types';

export interface ArtistState {
    id: string;
    name: string;
    avatar: string;
    monthlyListeners?: string;
    verified?: boolean;
    coverPhoto?: string;
    bio?: string;
    handle?: string;
    followerCount?: number;
    trackCount?: number;
    nextPage?: string;
}

interface PlayerContextType {
    currentTrack: Track | null;
    setCurrentTrack: (track: Track) => void;
    isPlaying: boolean;
    setIsPlaying: (playing: boolean) => void;
    togglePlay: () => void;
    likedTracks: Set<string>;
    toggleLike: (id: string, e?: React.MouseEvent) => void;
    likedAlbums: Set<string>;
    toggleAlbumLike: (album: Album, e?: React.MouseEvent) => void;
    likedArtists: Set<string>;
    toggleArtistLike: (artist: Artist, e?: React.MouseEvent) => void;
    isShuffle: boolean;
    toggleShuffle: () => void;
    isRepeat: RepeatMode;
    toggleRepeat: () => void;
    volume: number;
    setVolume: (val: number) => void;
    isFullscreen: boolean;
    setIsFullscreen: (val: boolean) => void;
    isQueueOpen: boolean;
    setIsQueueOpen: (val: boolean) => void;
    playTrack: (id: string) => void;
    playTrackWithQueue: (track: Track, queue?: Track[], startIndex?: number) => void;

    queue: Track[];
    addToQueue: (tracks: Track[], options?: { silent?: boolean }) => void;
    addNextToQueue: (tracks: Track[]) => void;
    removeFromQueue: (index: number) => void;
    clearQueue: () => void;
    moveInQueue: (from: number, to: number) => void;

    currentTime: number;
    duration: number;
    seekTo: (time: number) => void;

    activeMix: string | null;
    toggleMix: (mixId: string) => void;
    activeView: 'home' | 'artist' | 'library' | 'playlist' | 'settings' | 'search' | 'local';
    setActiveView: (view: 'home' | 'artist' | 'library' | 'playlist' | 'settings' | 'search' | 'local') => void;
    selectedArtist: ArtistState | null;
    openArtist: (artist: ArtistState | string) => void;
    openArtistForTrack: (track: Track) => void;

    selectedPlaylist: Playlist | null;
    openPlaylist: (playlist: any) => void;
    loadMorePlaylist: (nextPage?: string) => Promise<{ tracks: Track[]; nextPage?: string }>;
    refreshPlaylists: () => Promise<void>;
    refreshLibrary: () => Promise<void>;
    userPlaylists: Playlist[];
    addTrackToPlaylist: (playlistId: string, track: Track) => Promise<void>;
    removeTrackFromPlaylist: (playlistId: string, trackId: string) => Promise<void>;
    deletePlaylist: (playlistId: string) => Promise<void>;
    updatePlaylist: (playlistId: string, updates: Partial<Playlist>) => Promise<void>;

    isCreatePlaylistOpen: boolean;
    setIsCreatePlaylistOpen: (val: boolean) => void;

    isAboutOpen: boolean;
    setIsAboutOpen: (val: boolean) => void;

    isAudioPanelOpen: boolean;
    setIsAudioPanelOpen: (val: boolean) => void;

    theme: 'light' | 'dark' | 'system';
    setTheme: (val: 'light' | 'dark' | 'system') => void;

    toastMessage: string | null;
    showToast: (msg: string) => void;

    quality: QualityPreset;
    setQuality: (val: QualityPreset) => void;

    audioEngine: typeof audioEngine;
    accentColor: string | null;
}

const PlayerContext = createContext<PlayerContextType | undefined>(undefined);

export function PlayerProvider({ children }: { children: ReactNode }) {
    const [playerState, setPlayerState] = useState<PlayerState>(audioEngine.getState());
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [isQueueOpen, setIsQueueOpen] = useState(false);
    const [activeMix, setActiveMix] = useState<string | null>(null);
    const [activeView, setActiveView] = useState<'home' | 'artist' | 'library' | 'playlist' | 'settings' | 'search' | 'local'>('home');
    const [selectedArtist, setSelectedArtist] = useState<ArtistState | null>(null);
    const [selectedPlaylist, setSelectedPlaylist] = useState<Playlist | null>(null);
    const [isCreatePlaylistOpen, setIsCreatePlaylistOpen] = useState(false);
    const [userPlaylists, setUserPlaylists] = useState<Playlist[]>([]);
    const [isAboutOpen, setIsAboutOpen] = useState(false);
    const [isAudioPanelOpen, setIsAudioPanelOpen] = useState(false);
    const [toastMessage, setToastMessage] = useState<string | null>(null);
    const [likedTracks, setLikedTracks] = useState<Set<string>>(new Set());
    const [likedAlbums, setLikedAlbums] = useState<Set<string>>(new Set());
    const [likedArtists, setLikedArtists] = useState<Set<string>>(new Set());
    const [theme, setThemeState] = useState<'light' | 'dark' | 'system'>(() => {
        return themeSettings.get() || 'system';
    });
    const [accentColor, setAccentColor] = useState<string | null>(null);

    // Subscribe to audio engine state
    useEffect(() => {
        return audioEngine.subscribe((state) => {
            setPlayerState(state);
        });
    }, []);

    // Add to history when track finishes playing
    useEffect(() => {
        return audioEngine.subscribeTrackEnd((track) => {
            db.addToHistory(track).catch(console.error);
        });
    }, []);

    // Init Discord RPC only if enabled in settings
    useEffect(() => {
        const settings = discordRPCSettings.get();
        if (settings.enabled) {
            discordRPC.init();
            return () => discordRPC.destroy();
        }
    }, []);

    // Load liked tracks from DB on mount
    useEffect(() => {
        db.getFavorites('track').then((tracks) => {
            setLikedTracks(new Set(tracks.map(t => t.id)));
        }).catch(console.error);
        db.getFavorites('album').then((albums) => {
            setLikedAlbums(new Set(albums.map(a => a.id)));
        }).catch(console.error);
        db.getFavorites('artist').then((artists) => {
            setLikedArtists(new Set(artists.map(a => a.id)));
        }).catch(console.error);
    }, []);

    // Load playlists from DB on mount
    const refreshPlaylists = useCallback(async () => {
        try {
            const playlists = await db.getPlaylists();
            setUserPlaylists(playlists);
        } catch (err) {
            console.error('Failed to load playlists:', err);
        }
    }, []);

    const refreshLibrary = useCallback(async () => {
        const [tracks, albums, artists, playlists] = await Promise.all([
            db.getFavorites('track'), db.getFavorites('album'), db.getFavorites('artist'), db.getPlaylists(),
        ]);
        setLikedTracks(new Set(tracks.map(track => track.id)));
        setLikedAlbums(new Set(albums.map(album => album.id)));
        setLikedArtists(new Set(artists.map(artist => artist.id)));
        setUserPlaylists(playlists);
        setThemeState(themeSettings.get());
        setSelectedPlaylist(current => current ? playlists.find(playlist => playlist.id === current.id) || current : current);
    }, []);

    useEffect(() => {
        refreshPlaylists();
    }, [refreshPlaylists]);

    const addTrackToPlaylist = useCallback(async (playlistId: string, track: Track) => {
        await db.addTrackToPlaylist(playlistId, track);
        await refreshPlaylists();
        // Update selected playlist if it's the one being modified
        setSelectedPlaylist(prev => {
            if (prev?.id === playlistId) {
                const tracks = prev.tracks || [];
                if (!tracks.find(t => t.id === track.id)) {
                    return { ...prev, tracks: [...tracks, track] };
                }
            }
            return prev;
        });
    }, [refreshPlaylists]);

    const removeTrackFromPlaylist = useCallback(async (playlistId: string, trackId: string) => {
        await db.removeTrackFromPlaylist(playlistId, trackId);
        await refreshPlaylists();
        setSelectedPlaylist(prev => {
            if (prev?.id === playlistId) {
                return { ...prev, tracks: (prev.tracks || []).filter(t => t.id !== trackId) };
            }
            return prev;
        });
    }, [refreshPlaylists]);

    const deletePlaylist = useCallback(async (playlistId: string) => {
        await db.deletePlaylist(playlistId);
        await refreshPlaylists();
        if (selectedPlaylist?.id === playlistId) {
            setSelectedPlaylist(null);
            setActiveView('library');
        }
    }, [refreshPlaylists, selectedPlaylist?.id]);

    const updatePlaylist = useCallback(async (playlistId: string, updates: Partial<Playlist>) => {
        await db.updatePlaylist(playlistId, updates);
        await refreshPlaylists();
        setSelectedPlaylist(prev => {
            if (prev?.id === playlistId) {
                return { ...prev, ...updates };
            }
            return prev;
        });
    }, [refreshPlaylists]);

    // Theme management
    useEffect(() => {
        const root = window.document.documentElement;
        root.classList.remove('light', 'dark');

        if (theme === 'system') {
            const systemTheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
            root.classList.add(systemTheme);
        } else {
            root.classList.add(theme);
        }
        themeSettings.set(theme);
    }, [theme]);

    // Add to history and scrobble when track changes
    useEffect(() => {
        if (playerState.currentTrack) {
            db.addToHistory(playerState.currentTrack).catch(console.error);
            scrobbler.onTrackChange(playerState.currentTrack);
            discordRPC.update(playerState.currentTrack, playerState.isPlaying, playerState.currentTime);
            document.title = `${playerState.currentTrack.title} • ${playerState.currentTrack.artist || 'Barashka'}`;

            if (playerState.currentTrack.cover) {
                import('../lib/vibrant-color').then(({ getVibrantColorFromImage }) => {
                    const img = new Image();
                    img.crossOrigin = 'anonymous';
                    img.onload = () => {
                        const color = getVibrantColorFromImage(img);
                        setAccentColor(color);
                    };
                    img.src = String(playerState.currentTrack!.cover);
                });
            }
        }
    }, [playerState.currentTrack?.id]);

    // Update Discord RPC on play/pause
    useEffect(() => {
        discordRPC.update(playerState.currentTrack, playerState.isPlaying, playerState.currentTime);
    }, [playerState.isPlaying]);

    // Stop scrobbling when playback stops
    useEffect(() => {
        if (!playerState.isPlaying) {
            scrobbler.onPlaybackStop();
        }
    }, [playerState.isPlaying]);

    const togglePlay = useCallback(() => {
        audioEngine.togglePlayPause();
        setActiveMix(null);
    }, []);

    const toggleLike = useCallback(async (id: string, e?: React.MouseEvent) => {
        if (e) e.stopPropagation();

        const queue = audioEngine.getState().queue;
        const currentTrack = audioEngine.getState().currentTrack;
        const track = queue.find(t => t.id === id) || (currentTrack?.id === id ? currentTrack : null);

        if (!track) return;

        const wasLiked = likedTracks.has(id);

        setLikedTracks(prev => {
            const next = new Set(prev);
            if (wasLiked) {
                next.delete(id);
            } else {
                next.add(id);
            }
            return next;
        });

        try {
            await db.toggleFavorite('track', track);
        } catch (err) {
            console.error('Failed to toggle favorite:', err);
            setLikedTracks(prev => {
                const next = new Set(prev);
                if (wasLiked) {
                    next.add(id);
                } else {
                    next.delete(id);
                }
                return next;
            });
        }
    }, [likedTracks]);

    const toggleAlbumLike = useCallback(async (album: Album, e?: React.MouseEvent) => {
        e?.stopPropagation();
        const id = album.id;
        const wasLiked = likedAlbums.has(id);

        setLikedAlbums(prev => {
            const next = new Set(prev);
            if (wasLiked) next.delete(id); else next.add(id);
            return next;
        });
        showToast(wasLiked ? 'Removed from library' : 'Added to library');

        try {
            await db.toggleFavorite('album', album);
        } catch {
            setLikedAlbums(prev => {
                const next = new Set(prev);
                if (wasLiked) next.add(id); else next.delete(id);
                return next;
            });
        }
    }, [likedAlbums]);

    const toggleArtistLike = useCallback(async (artist: Artist, e?: React.MouseEvent) => {
        e?.stopPropagation();
        const id = artist.id;
        const wasLiked = likedArtists.has(id);

        setLikedArtists(prev => {
            const next = new Set(prev);
            if (wasLiked) next.delete(id); else next.add(id);
            return next;
        });
        showToast(wasLiked ? 'Removed from library' : 'Added to library');

        try {
            await db.toggleFavorite('artist', artist);
        } catch {
            setLikedArtists(prev => {
                const next = new Set(prev);
                if (wasLiked) next.add(id); else next.delete(id);
                return next;
            });
        }
    }, [likedArtists]);

    const toggleShuffle = useCallback(() => {
        audioEngine.toggleShuffle();
    }, []);

    const toggleRepeat = useCallback(() => {
        audioEngine.toggleRepeat();
    }, []);

    const setVolume = useCallback((val: number) => {
        audioEngine.setVolume(val);
    }, []);

    const seekTo = useCallback((time: number) => {
        audioEngine.seekTo(time);
    }, []);

    const playTrack = useCallback((id: string) => {
        const queue = audioEngine.getState().queue;
        const track = queue.find(t => t.id === id) || playerState.currentTrack;
        if (track && track.id === id) {
            audioEngine.togglePlayPause();
        } else if (track) {
            audioEngine.playTrack(track);
        }
    }, [playerState.currentTrack]);

    const playTrackWithQueue = useCallback((track: Track, queue?: Track[], startIndex?: number) => {
        audioEngine.playTrack(track, queue, startIndex);
    }, []);

    const showToast = useCallback((msg: string) => {
        setToastMessage(msg);
        setTimeout(() => setToastMessage(null), 3000);
    }, []);

    const addToQueue = useCallback((tracks: Track[], options: { silent?: boolean } = {}) => {
        audioEngine.addToQueue(tracks);
        if (!options.silent) showToast(`Added ${tracks.length > 1 ? `${tracks.length} tracks` : 'track'} to queue`);
    }, []);

    const addNextToQueue = useCallback((tracks: Track[]) => {
        audioEngine.addNextToQueue(tracks);
        showToast(`Added ${tracks.length > 1 ? `${tracks.length} tracks` : 'track'} next in queue`);
    }, []);

    const removeFromQueue = useCallback((index: number) => {
        audioEngine.removeFromQueue(index);
    }, []);

    const clearQueue = useCallback(() => {
        audioEngine.clearQueue();
    }, []);

    const moveInQueue = useCallback((from: number, to: number) => {
        audioEngine.moveInQueue(from, to);
    }, []);

    const toggleMix = useCallback((mixId: string) => {
        if (activeMix === mixId) {
            audioEngine.togglePlayPause();
        } else {
            setActiveMix(mixId);
            audioEngine.togglePlayPause();
        }
    }, [activeMix]);

    const openArtist = useCallback(async (artist: ArtistState | string | any) => {
        if (typeof artist === 'string') {
            // Search for artist by name to get real ID
            try {
                const result = await musicAPI.searchArtists(artist, { limit: 1 });
                if (result.items.length > 0) {
                    const found = result.items[0];
                    setSelectedArtist({
                        id: found.id || artist.toLowerCase().replace(/\s/g, '-'),
                        name: found.name || artist,
                        avatar: typeof found.avatar === 'string' ? found.avatar : `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(artist)}&backgroundColor=6366f1`,
                        verified: Boolean(found.verified ?? found.isVerified),
                        coverPhoto: found.coverPhoto,
                        bio: found.bio,
                        handle: found.handle,
                        followerCount: found.followerCount,
                        trackCount: found.trackCount,
                    });
                } else {
                    setSelectedArtist({
                        id: artist.toLowerCase().replace(/\s/g, '-'),
                        name: artist,
                        avatar: `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(artist)}&backgroundColor=6366f1`,
                    });
                }
            } catch {
                setSelectedArtist({
                    id: artist.toLowerCase().replace(/\s/g, '-'),
                    name: artist,
                    avatar: `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(artist)}&backgroundColor=6366f1`,
                });
            }
        } else {
            // Object passed — normalize the fields
            setSelectedArtist({
                id: artist.id || '',
                name: artist.name || artist.title || artist.artist || 'Unknown',
                avatar: artist.avatar || artist.cover || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(artist.name || artist.title || '')}&backgroundColor=6366f1`,
                monthlyListeners: artist.monthlyListeners,
                verified: Boolean(artist.verified ?? artist.isVerified),
                coverPhoto: artist.coverPhoto,
                bio: artist.bio,
                handle: artist.handle,
                followerCount: artist.followerCount,
                trackCount: artist.trackCount,
                nextPage: artist.nextPage,
            });
        }
        setActiveView('artist');
    }, []);

    const openArtistForTrack = useCallback(async (track: Track) => {
        if (track.id.startsWith('a:')) {
            try {
                const resolvedTrack = track.artists?.some(artist => artist.id.startsWith('a:'))
                    ? track
                    : await musicAPI.getTrack(track.id);
                const artistRef = resolvedTrack.artists?.find(artist => artist.id.startsWith('a:'));
                if (artistRef) {
                    const { artist } = await musicAPI.getArtist(artistRef.id);
                    openArtist({
                        id: artist.id,
                        name: artist.name,
                        avatar: typeof artist.avatar === 'string' ? artist.avatar : '',
                        bio: artist.bio,
                        handle: artist.handle,
                        verified: artist.isVerified,
                        followerCount: artist.followerCount,
                        trackCount: artist.trackCount,
                    });
                }
            } catch { /* Audius artist pages are optional when profile data is unavailable. */ }
            return;
        }
        let youtubeArtist = track.artists?.find(artist => artist.id.startsWith('y:') && artist.id !== 'y:unknown');
        if (track.id.startsWith('y:') && !youtubeArtist) {
            try {
                const resolvedTrack = await youtubeAPI.getTrack(track.id);
                youtubeArtist = resolvedTrack.artists?.find(artist => artist.id.startsWith('y:') && artist.id !== 'y:unknown');
            } catch { /* keep this action scoped to YouTube; don't guess another provider's profile */ }
            if (!youtubeArtist && track.artist) {
                try {
                    const catalog = await youtubeAPI.searchCatalog(track.artist, 'channels', { limit: 10 });
                    const normalizedName = track.artist.toLocaleLowerCase().replace(/\s*-\s*topic$/i, '').trim();
                    const exactChannel = catalog.channels.find(channel => channel.name.toLocaleLowerCase().replace(/\s*-\s*topic$/i, '').trim() === normalizedName);
                    if (exactChannel) youtubeArtist = { id: exactChannel.id, name: exactChannel.name, avatar: typeof exactChannel.avatar === 'string' ? exactChannel.avatar : undefined };
                } catch { /* profile lookup is optional when YouTube doesn't return a channel match */ }
            }
        }
        if (youtubeArtist) {
            openArtist({
                id: youtubeArtist.id,
                name: youtubeArtist.name,
                avatar: typeof youtubeArtist.avatar === 'string' ? youtubeArtist.avatar : '',
                verified: youtubeArtist.verified,
            });
            return;
        }
        if (track.id.startsWith('y:')) return;
        openArtist(track.artist || 'Unknown');
    }, [openArtist]);

    const openPlaylist = useCallback(async (playlist: any) => {
        if (typeof playlist === 'string') {
            // Special playlists (Liked Tracks, Local Files, etc.) — load from DB
            const slug = playlist.toLowerCase().replace(/\s/g, '-');
            const found = userPlaylists.find(p => p.id === slug || p.title.toLowerCase().replace(/\s/g, '-') === slug);
            if (found) {
                setSelectedPlaylist(found);
            } else {
                setSelectedPlaylist({
                    id: slug,
                    title: playlist,
                    creator: 'Barashka',
                    description: '',
                    cover: `https://api.dicebear.com/7.x/shapes/svg?seed=${encodeURIComponent(playlist)}`,
                    tracks: [],
                });
            }
        } else {
            const selected = {
                id: playlist.id || playlist.title?.toLowerCase().replace(/\s/g, '-') || 'unknown',
                title: playlist.title || 'Untitled Playlist',
                creator: playlist.creator || (typeof playlist.artist === 'string' ? playlist.artist : playlist.artist?.name) || (String(playlist.id || '').startsWith('y:') || String(playlist.id || '').startsWith('a:') ? '' : 'Barashka'),
                description: playlist.description || '',
                cover: playlist.cover,
                tracks: playlist.tracks || [],
                trackCount: playlist.trackCount,
                nextPage: playlist.nextPage,
                createdAt: playlist.createdAt,
                isLoading: Boolean((playlist.id?.startsWith('y:') || playlist.id?.startsWith('a:')) && !playlist.tracks?.length),
                loadError: undefined,
            };
            setSelectedPlaylist(selected);
            setActiveView('playlist');
            if ((selected.id.startsWith('y:') || selected.id.startsWith('a:')) && selected.isLoading) {
                try {
                    const result = await musicAPI.getPlaylist(selected.id);
                    setSelectedPlaylist(current => current?.id === selected.id
                        ? { ...current, title: result.playlist.title || current.title, creator: result.playlist.creator || current.creator, description: result.playlist.description || current.description, cover: result.playlist.cover || current.cover, tracks: result.tracks, trackCount: result.playlist.trackCount || result.tracks.length, nextPage: result.playlist.nextPage, isLoading: false, loadError: undefined }
                        : current);
                } catch {
                    const providerName = selected.id.startsWith('a:') ? 'Audius' : 'YouTube';
                    setSelectedPlaylist(current => current?.id === selected.id ? { ...current, isLoading: false, loadError: `Could not load this ${providerName} playlist.` } : current);
                    showToast(`Could not load this ${providerName} playlist`);
                }
            }
        }
        setActiveView('playlist');
    }, [userPlaylists, showToast]);

    const loadMorePlaylist = useCallback(async (requestedNextPage?: string) => {
        if (!selectedPlaylist?.id.startsWith('y:') && !selectedPlaylist?.id.startsWith('a:')) return { tracks: [], nextPage: undefined };
        const token = requestedNextPage || selectedPlaylist.nextPage;
        if (!token) return { tracks: [], nextPage: undefined };
        const playlistId = selectedPlaylist.id;
        try {
            const page = await musicAPI.getPlaylistNextPage(playlistId, token);
            setSelectedPlaylist(current => {
                if (!current || current.id !== playlistId) return current;
                const tracks = [...(current.tracks || [])];
                const known = new Set(tracks.map(track => track.id));
                page.tracks.forEach(track => { if (!known.has(track.id)) tracks.push(track); });
                return { ...current, tracks, nextPage: page.nextPage };
            });
            return page;
        } catch {
            showToast('Could not load more playlist videos');
            return { tracks: [], nextPage: undefined };
        }
    }, [selectedPlaylist, showToast]);

    const setTheme = useCallback((val: 'light' | 'dark' | 'system') => {
        setThemeState(val);
    }, []);

    const setQuality = useCallback((val: QualityPreset) => {
        audioEngine.setQuality(val);
    }, []);

    return (
        <PlayerContext.Provider value={{
            currentTrack: playerState.currentTrack,
            setCurrentTrack: (track: Track) => audioEngine.playTrack(track),
            isPlaying: playerState.isPlaying,
            setIsPlaying: (playing: boolean) => {
                if (playing) audioEngine.togglePlayPause();
                else audioEngine.togglePlayPause();
            },
            togglePlay,
            likedTracks,
            toggleLike,
            likedAlbums,
            toggleAlbumLike,
            likedArtists,
            toggleArtistLike,
            isShuffle: playerState.shuffleActive,
            toggleShuffle,
            isRepeat: playerState.repeatMode,
            toggleRepeat,
            volume: playerState.volume,
            setVolume,
            isFullscreen,
            setIsFullscreen,
            isQueueOpen,
            setIsQueueOpen,
            playTrack,
            playTrackWithQueue,

            queue: playerState.queue,
            addToQueue,
            addNextToQueue,
            removeFromQueue,
            clearQueue,
            moveInQueue,

            currentTime: playerState.currentTime,
            duration: playerState.duration,
            seekTo,

            activeMix,
            toggleMix,
            activeView,
            setActiveView,
            selectedArtist,
            openArtist,
            openArtistForTrack,

            selectedPlaylist,
            openPlaylist,
            loadMorePlaylist,
            refreshPlaylists,
            refreshLibrary,
            userPlaylists,
            addTrackToPlaylist,
            removeTrackFromPlaylist,
            deletePlaylist,
            updatePlaylist,

            isCreatePlaylistOpen,
            setIsCreatePlaylistOpen,

            isAboutOpen,
            setIsAboutOpen,

            isAudioPanelOpen,
            setIsAudioPanelOpen,

            theme,
            setTheme,

            toastMessage,
            showToast,

            quality: playerState.quality,
            setQuality,

            audioEngine,
            accentColor,
        }}>
            {children}
        </PlayerContext.Provider>
    );
}

export function usePlayer() {
    const context = useContext(PlayerContext);
    if (context === undefined) {
        throw new Error('usePlayer must be used within a PlayerProvider');
    }
    return context;
}
