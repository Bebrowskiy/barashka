import type React from 'react';
import { useState, useEffect, useCallback, useRef } from 'react';
import { Search, Clock, Play, Pause, Heart, Menu, Loader2, RefreshCw, Music, Disc, User, X, History, SlidersHorizontal, Clapperboard, ListMusic, Users, BadgeCheck, ExternalLink, ListPlus } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { usePlayer } from '../context/PlayerContext';
import { musicAPI } from '../lib/music-api';
import { db } from '../lib/db';
import { shouldHideTrack, blockTrack, searchProviderSettings, type SearchProvider } from '../lib/storage';
import type { SearchProviderResult } from '../lib/music-api';
import { youtubeAPI, type YouTubeSearchCatalog, type YouTubeSearchFilter } from '../lib/youtube-api';
import { useI18n } from '../lib/i18n';
import ContextMenu from './ContextMenu';
import AddToPlaylistPicker from './AddToPlaylistPicker';
import type { Track } from '../types';

interface MainViewProps {
    onMenuClick?: () => void;
    onOpenHistory?: () => void;
}

export default function MainView({ onMenuClick, onOpenHistory }: MainViewProps) {
    const searchCategories = [
        { id: 'all', label: 'All', icon: Search },
        { id: 'songs', label: 'Songs', icon: Music },
        { id: 'videos', label: 'Videos', icon: Clapperboard },
        { id: 'playlists', label: 'Mixes & playlists', icon: ListMusic },
        { id: 'channels', label: 'Channels', icon: Users },
    ] as const;
    const searchProviders: { id: SearchProvider; label: string }[] = [
        { id: 'youtube', label: 'YouTube' },
        { id: 'audius', label: 'Audius' },
        { id: 'internet_archive', label: 'Archive' },
        { id: 'jamendo', label: 'Jamendo' },
    ];
    const {
        currentTrack,
        isPlaying,
        likedTracks, toggleLike,
        activeMix, toggleMix,
        openArtist,
        openArtistForTrack,
        openPlaylist,
        showToast,
        playTrackWithQueue,
        addToQueue,
        addNextToQueue,
    } = usePlayer();
    const { t } = useI18n();

    const [mixLoading, setMixLoading] = useState(false);
    const [recommendedTracks, setRecommendedTracks] = useState<Track[]>([]);
    const [recommendedAlbums, setRecommendedAlbums] = useState<any[]>([]);
    const [recommendedArtists, setRecommendedArtists] = useState<any[]>([]);
    const [loadingTracks, setLoadingTracks] = useState(true);
    const [loadingAlbums, setLoadingAlbums] = useState(true);
    const [loadingArtists, setLoadingArtists] = useState(true);
    const [searchQuery, setSearchQuery] = useState('');
    const [searchResults, setSearchResults] = useState<{ tracks: Track[]; albums: any[]; artists: any[] }>({ tracks: [], albums: [], artists: [] });
    const [searchCategory, setSearchCategory] = useState<(typeof searchCategories)[number]['id']>('all');
    const [youtubeCatalog, setYoutubeCatalog] = useState<YouTubeSearchCatalog | null>(null);
    const [loadingMoreYoutube, setLoadingMoreYoutube] = useState(false);
    const [isSearching, setIsSearching] = useState(false);
    const [searchHasMoreTracks, setSearchHasMoreTracks] = useState(false);
    const [searchTrackLimit, setSearchTrackLimit] = useState(8);
    const [enabledSearchProviders, setEnabledSearchProviders] = useState<SearchProvider[]>(() => searchProviderSettings.get());
    const [searchProviderStatus, setSearchProviderStatus] = useState<SearchProviderResult[]>([]);
    const searchTimerRef = useRef<ReturnType<typeof setTimeout>>();
    const searchGenerationRef = useRef(0);
    const [contextMenu, setContextMenu] = useState<{ isOpen: boolean; track: Track | null; position: { x: number; y: number } }>({ isOpen: false, track: null, position: { x: 0, y: 0 } });
    const [addToPlaylistTrack, setAddToPlaylistTrack] = useState<Track | null>(null);
    const [searchHistory, setSearchHistory] = useState<string[]>(() => {
        try {
            return JSON.parse(localStorage.getItem('barashka-search-history') || '[]');
        } catch { return []; }
    });
    const [isSearchFocused, setIsSearchFocused] = useState(false);
    const searchInputRef = useRef<HTMLInputElement>(null);

    // Load content on mount
    useEffect(() => {
        loadContent();
    }, []);

    const loadContent = async () => {
        setLoadingTracks(true);
        setLoadingAlbums(true);
        setLoadingArtists(true);

        // Load recommended tracks
        try {
            const result = await musicAPI.searchTracks('popular music 2026', { limit: 8 });
            setRecommendedTracks(result.items);
        } catch {
            setRecommendedTracks([]);
        } finally {
            setLoadingTracks(false);
        }

        // Load recommended albums
        try {
            const result = await musicAPI.searchAlbums('popular music playlists', { limit: 10 });
            setRecommendedAlbums(result.items);
        } catch {
            setRecommendedAlbums([]);
        } finally {
            setLoadingAlbums(false);
        }

        // Load recommended artists
        try {
            const result = await musicAPI.searchArtists('popular artists music', { limit: 10 });
            setRecommendedArtists(result.items);
        } catch {
            setRecommendedArtists([]);
        } finally {
            setLoadingArtists(false);
        }
    };

    // Mix functionality
    const startMix = useCallback(async () => {
        if (activeMix === 'daily-fluff' && isPlaying) {
            toggleMix('daily-fluff');
            return;
        }

        setMixLoading(true);
        try {
            const history = await db.getHistory(20);
            let tracks: Track[] = [];

            if (history.length > 0) {
                // Get recommendations from top 3 unique artist tracks
                const seen = new Set<string>();
                const seeds = history.filter(t => {
                    if (seen.has(t.artist || '')) return false;
                    seen.add(t.artist || '');
                    return true;
                }).slice(0, 3);

                const allRecs = await Promise.allSettled(
                    seeds.map(s => musicAPI.getTrackRecommendations(s.id))
                );

                const idSet = new Set<string>();
                for (const result of allRecs) {
                    if (result.status === 'fulfilled') {
                        for (const t of result.value) {
                            if (!idSet.has(t.id)) {
                                idSet.add(t.id);
                                tracks.push(t);
                            }
                        }
                    }
                }
            }

            // Fallback: search for popular/relaxing music
            if (tracks.length === 0) {
                const queries = ['relaxing music', 'chill vibes', 'peaceful ambient', 'lofi hip hop'];
                const query = queries[Math.floor(Math.random() * queries.length)];
                const result = await musicAPI.searchTracks(query, { limit: 20 });
                tracks = result.items;
            }

            // Shuffle
            for (let i = tracks.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [tracks[i], tracks[j]] = [tracks[j], tracks[i]];
            }

            if (tracks.length > 0) {
                playTrackWithQueue(tracks[0], tracks, 0);
                toggleMix('daily-fluff');
                showToast('Mix started');
            } else {
                showToast('Could not load mix tracks');
            }
        } catch (e) {
            console.error('Mix error:', e);
            showToast('Failed to start mix');
        } finally {
            setMixLoading(false);
        }
    }, [activeMix, isPlaying, toggleMix, playTrackWithQueue, showToast]);

    // Search
    const saveToHistory = useCallback((query: string) => {
        if (!query.trim()) return;
        setSearchHistory(prev => {
            const filtered = prev.filter(q => q.toLowerCase() !== query.toLowerCase());
            const next = [query, ...filtered].slice(0, 10);
            localStorage.setItem('barashka-search-history', JSON.stringify(next));
            return next;
        });
    }, []);

    const removeFromHistory = useCallback((query: string) => {
        setSearchHistory(prev => {
            const next = prev.filter(q => q !== query);
            localStorage.setItem('barashka-search-history', JSON.stringify(next));
            return next;
        });
    }, []);

    const clearHistory = useCallback(() => {
        setSearchHistory([]);
        localStorage.removeItem('barashka-search-history');
    }, []);

    const handleSearch = useCallback((query: string, trackLimit = 8) => {
        setSearchQuery(query);
        setSearchTrackLimit(trackLimit);
        setSearchHasMoreTracks(false);
        const generation = ++searchGenerationRef.current;
        if (searchTimerRef.current) clearTimeout(searchTimerRef.current);

        if (!query.trim()) {
            setSearchResults({ tracks: [], albums: [], artists: [] });
            setYoutubeCatalog(null);
            setSearchHasMoreTracks(false);
            setSearchTrackLimit(8);
            setSearchProviderStatus([]);
            setIsSearching(false);
            return;
        }

        searchTimerRef.current = setTimeout(async () => {
            setIsSearching(true);
            setYoutubeCatalog(null);
            setSearchProviderStatus(enabledSearchProviders.map(provider => ({ provider, status: 'empty', count: 0 })));
            const shouldSearchTracks = searchCategory === 'all' || searchCategory === 'songs';
            const catalogFilter: YouTubeSearchFilter = searchCategory === 'videos' ? 'videos' : searchCategory === 'playlists' ? 'playlists' : searchCategory === 'channels' ? 'channels' : 'all';
            const shouldSearchCatalog = enabledSearchProviders.includes('youtube') && (searchCategory === 'all' || searchCategory === 'videos' || searchCategory === 'playlists' || searchCategory === 'channels');
            const trackTask = shouldSearchTracks
                ? musicAPI.searchTracksDetailed(query, { limit: trackLimit, providers: enabledSearchProviders, youtubeFilter: searchCategory === 'songs' ? 'music_songs' : undefined })
                : Promise.resolve(null);
            const catalogTask = shouldSearchCatalog
                ? youtubeAPI.searchCatalog(query, catalogFilter, { limit: searchCategory === 'all' ? 18 : trackLimit })
                : Promise.resolve(null);
            const shouldSearchAlbums = searchCategory === 'all' || searchCategory === 'playlists';
            const shouldSearchArtists = searchCategory === 'all' || searchCategory === 'channels';
            const providerAlbumsTask = shouldSearchAlbums
                ? musicAPI.searchAlbumsFromProviders(query, enabledSearchProviders, { limit: trackLimit })
                : Promise.resolve([]);
            const providerArtistsTask = shouldSearchArtists
                ? musicAPI.searchArtistsFromProviders(query, enabledSearchProviders, { limit: trackLimit })
                : Promise.resolve([]);
            const [tracksSettled, catalogSettled, albumsSettled, artistsSettled] = await Promise.allSettled([trackTask, catalogTask, providerAlbumsTask, providerArtistsTask]);
            if (generation !== searchGenerationRef.current) return;
            const detailedResults = tracksSettled.status === 'fulfilled' ? tracksSettled.value : null;
            const catalog = catalogSettled.status === 'fulfilled' ? catalogSettled.value : null;
            const providerAlbums = albumsSettled.status === 'fulfilled' ? albumsSettled.value : [];
            const providerArtists = artistsSettled.status === 'fulfilled' ? artistsSettled.value : [];
            const catalogFailed = catalogSettled.status === 'rejected';
            const visibleTracks = searchCategory === 'videos'
                ? (catalog?.videos || []).filter(t => !shouldHideTrack(t))
                : (detailedResults?.result.items || []).filter(t => !shouldHideTrack(t));
            const albumResults = [...new Map([...(catalog?.playlists || []), ...providerAlbums].map(album => [album.id, album])).values()];
            const artistResults = [...new Map([...(catalog?.channels || []), ...providerArtists].map(artist => [artist.id, artist])).values()];
            const providerStatusMap = new Map<SearchProvider, SearchProviderResult>((detailedResults?.providers || []).map(result => [result.provider, result]));
            const providerStatuses: SearchProviderResult[] = enabledSearchProviders.map(provider => {
                const current = providerStatusMap.get(provider);
                const prefix = provider === 'audius' ? 'a:' : provider === 'internet_archive' ? 'ia:' : provider === 'jamendo' ? 'j:' : 'y:';
                const catalogCount = provider === 'youtube' && catalog
                    ? catalog.videos.length + catalog.playlists.length + catalog.channels.length
                    : 0;
                const libraryCount = provider === 'youtube' ? 0 :
                    albumResults.filter(item => item.id.startsWith(prefix)).length + artistResults.filter(item => item.id.startsWith(prefix)).length;
                const count = (current?.count || 0) + catalogCount + libraryCount;
                const status = count > 0 ? 'success' : provider === 'youtube' && catalogFailed ? 'error' : current?.status || 'empty';
                return { provider, status, count };
            });
            setSearchProviderStatus(providerStatuses);
            if (catalog) setYoutubeCatalog(catalog);
            setSearchResults({
                tracks: visibleTracks,
                albums: albumResults,
                artists: artistResults,
            });
            setSearchHasMoreTracks(searchCategory === 'videos'
                ? Boolean(catalog?.nextPage)
                : Boolean(detailedResults && detailedResults.result.totalNumberOfItems > visibleTracks.length));
            setIsSearching(false);
        }, 300);
    }, [enabledSearchProviders, searchCategory]);

    useEffect(() => {
        if (searchQuery.trim()) handleSearch(searchQuery);
    }, [handleSearch]);

    const toggleSearchProvider = (provider: SearchProvider) => {
        setEnabledSearchProviders(current => {
            const next = current.includes(provider)
                ? current.filter(item => item !== provider)
                : [...current, provider];
            searchProviderSettings.set(next);
            return next;
        });
    };

    const handleSearchKeyDown = useCallback((e: React.KeyboardEvent) => {
        if (e.key === 'Enter' && searchQuery.trim()) {
            saveToHistory(searchQuery.trim());
        }
        if (e.key === 'Escape') {
            setSearchQuery('');
            setSearchResults({ tracks: [], albums: [], artists: [] });
            setYoutubeCatalog(null);
            setSearchHasMoreTracks(false);
            setSearchTrackLimit(8);
            setSearchProviderStatus([]);
            searchInputRef.current?.blur();
        }
    }, [searchQuery, saveToHistory]);

    const isMixActive = activeMix === 'daily-fluff' && isPlaying;
    const allSearchProvidersFailed = enabledSearchProviders.length > 0 &&
        enabledSearchProviders.every(provider => searchProviderStatus.find(item => item.provider === provider)?.status === 'error');

    const providerLabel = (id: string) => {
        if (id.startsWith('y:')) return 'YouTube';
        if (id.startsWith('a:')) return 'Audius';
        if (id.startsWith('ia:')) return 'Archive';
        if (id.startsWith('j:')) return 'Jamendo';
        return 'Local';
    };

    const openTrackArtist = (track: Track) => {
        openArtistForTrack(track);
    };

    const loadMoreYouTube = async () => {
        if (!youtubeCatalog?.nextPage || loadingMoreYoutube) return;
        const generation = searchGenerationRef.current;
        setLoadingMoreYoutube(true);
        try {
            const nextPage = await youtubeAPI.searchCatalog(searchQuery, youtubeCatalog.filter, { limit: 18, nextPage: youtubeCatalog.nextPage });
            if (generation !== searchGenerationRef.current) return;
            setYoutubeCatalog(nextPage);
            setSearchResults(current => ({
                tracks: searchCategory === 'all' || searchCategory === 'videos' ? mergeUniqueTracks(current.tracks, nextPage.videos.filter(track => !shouldHideTrack(track))) : current.tracks,
                albums: searchCategory === 'all' || searchCategory === 'playlists' ? mergeUniqueById(current.albums, nextPage.playlists) : current.albums,
                artists: searchCategory === 'all' || searchCategory === 'channels' ? mergeUniqueById(current.artists, nextPage.channels) : current.artists,
            }));
        } catch {
            showToast('Could not load more YouTube results');
        } finally {
            setLoadingMoreYoutube(false);
        }
    };

    return (
        <div className="flex-1 min-h-0 bg-white dark:bg-[#1A1815] rounded-2xl sm:rounded-[20px] shadow-sm border border-slate-100 dark:border-[#2D2924] overflow-y-auto relative hide-scrollbar pb-32">

            {/* Top Bar */}
            <header className="sticky top-0 z-30 bg-white/90 dark:bg-[#1A1815]/95 backdrop-blur-xl px-4 sm:px-8 py-4 sm:py-6 flex justify-between items-center gap-4 border-b border-transparent dark:border-[#2D2924]">
                <button onClick={onMenuClick} className="lg:hidden p-2 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-white/5 rounded-full transition-colors flex-shrink-0 focus:outline-none">
                    <Menu className="w-6 h-6" />
                </button>

                <div className="relative w-full max-w-md group flex-1 md:flex-none">
                    <Search className="w-5 h-5 absolute left-5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 group-focus-within:text-indigo-600 dark:group-focus-within:text-indigo-400 transition-colors" strokeWidth={2.5} />
                    <input
                        ref={searchInputRef}
                        type="text"
                        placeholder={t('main-search-placeholder')}
                        value={searchQuery}
                        onChange={(e) => handleSearch(e.target.value)}
                        onKeyDown={handleSearchKeyDown}
                        onFocus={() => setIsSearchFocused(true)}
                        onBlur={() => setTimeout(() => setIsSearchFocused(false), 200)}
                        className="w-full bg-slate-50 dark:bg-white/5 border-2 border-transparent text-slate-800 dark:text-slate-200 text-[15px] font-bold rounded-full pl-12 sm:pl-14 pr-4 sm:pr-6 py-3 sm:py-3.5 focus:outline-none focus:bg-white dark:focus:bg-[#0A0A0A] focus:border-indigo-100 dark:focus:border-indigo-500/30 focus:ring-4 focus:ring-indigo-50 dark:focus:ring-indigo-500/10 transition-all placeholder:text-slate-400 dark:placeholder:text-slate-500"
                    />
                    {isSearching ? (
                        <Loader2 className="w-5 h-5 absolute right-5 top-1/2 -translate-y-1/2 text-indigo-500 animate-spin" />
                    ) : searchQuery ? (
                        <button
                            onClick={() => { setSearchQuery(''); setSearchResults({ tracks: [], albums: [], artists: [] }); setSearchHasMoreTracks(false); setSearchTrackLimit(8); searchInputRef.current?.focus(); }}
                            className="absolute right-4 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 rounded-full transition-colors"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    ) : null}

                    {/* Search History Dropdown */}
                    <AnimatePresence>
                        {isSearchFocused && !searchQuery && searchHistory.length > 0 && (
                            <motion.div
                                initial={{ opacity: 0, y: -5 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -5 }}
                                className="absolute top-full left-0 right-0 mt-2 bg-white dark:bg-[#1a1a1a] rounded-2xl shadow-2xl dark:shadow-none border border-slate-100 dark:border-white/[0.08] overflow-hidden z-50"
                            >
                                <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 dark:border-white/[0.05]">
                                    <span className="text-[12px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">{t('main-recent-searches')}</span>
                                    <button
                                        onClick={clearHistory}
                                        className="text-[12px] font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors"
                                    >
                                        {t('main-clear-all')}
                                    </button>
                                </div>
                                <div className="py-1 max-h-60 overflow-y-auto">
                                    {searchHistory.map((query, i) => (
                                        <div
                                            key={i}
                                            className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-white/5 cursor-pointer group transition-colors"
                                            onMouseDown={(e) => {
                                                e.preventDefault();
                                                setSearchQuery(query);
                                                handleSearch(query);
                                                searchInputRef.current?.blur();
                                            }}
                                        >
                                            <History className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
                                            <span className="text-[13px] font-bold text-slate-700 dark:text-slate-300 flex-1 truncate">{query}</span>
                                            <button
                                                onMouseDown={(e) => e.stopPropagation()}
                                                onClick={(e) => { e.stopPropagation(); removeFromHistory(query); }}
                                                className="p-1 text-slate-400 hover:text-rose-500 opacity-0 group-hover:opacity-100 transition-all"
                                            >
                                                <X className="w-3.5 h-3.5" />
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>
            </header>

                <div className="px-4 sm:px-8 pb-10 space-y-10">

                {/* Search Results */}
                {searchQuery === '.' ? (
                    <div className="space-y-4">
                        <button
                            onClick={() => { setSearchQuery(''); onOpenHistory?.(); }}
                            className="w-full flex items-center gap-4 p-4 bg-slate-50 dark:bg-white/[0.03] hover:bg-slate-100 dark:hover:bg-white/[0.06] rounded-2xl transition-colors text-left group"
                        >
                            <div className="w-12 h-12 rounded-xl bg-indigo-100 dark:bg-indigo-500/10 flex items-center justify-center flex-shrink-0 group-hover:bg-indigo-200 dark:group-hover:bg-indigo-500/20 transition-colors">
                                <Clock className="w-6 h-6 text-indigo-600 dark:text-indigo-400" />
                            </div>
                            <div>
                                <p className="font-bold text-slate-800 dark:text-white">Open Listening History</p>
                                <p className="text-sm text-slate-500 dark:text-slate-400">View all your recently played tracks</p>
                            </div>
                        </button>
                    </div>
                ) : searchQuery && (
                    <div className="space-y-8">
                        <div className="flex justify-between items-center mb-6 px-1">
                            <h2 className="text-2xl font-display font-extrabold text-slate-900 dark:text-white tracking-tight">Search Results</h2>
                        </div>

                        <div className="flex gap-2 overflow-x-auto hide-scrollbar -mt-4 pb-1" aria-label="Search result type">
                            {searchCategories.map(({ id, label, icon: Icon }) => (
                                <button key={id} type="button" aria-pressed={searchCategory === id} onClick={() => setSearchCategory(id)} className={`inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-bold transition-colors ${searchCategory === id ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/20' : 'bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-white/10'}`}>
                                    <Icon className="w-4 h-4" />{label}
                                </button>
                            ))}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 -mt-4 mb-2" aria-label="Search providers">
                            <span className="flex items-center gap-1.5 text-xs font-bold text-slate-400 dark:text-slate-500 mr-1"><SlidersHorizontal className="w-3.5 h-3.5" /> Sources</span>
                            {searchProviders.map(({ id, label }) => {
                                const enabled = enabledSearchProviders.includes(id);
                                const status = searchProviderStatus.find(item => item.provider === id);
                                const providerText = status?.status === 'error' ? `${label} · unavailable` : status?.status === 'success' ? `${label} · ${status.count}` : status?.status === 'empty' && isSearching ? `${label} · …` : label;
                                return <button key={id} type="button" aria-pressed={enabled} title={status?.status === 'error' ? `${label} is unavailable. Other sources can still return results.` : undefined} onClick={() => toggleSearchProvider(id)} className={`px-3 py-1.5 rounded-full border text-xs font-bold transition-all ${enabled ? status?.status === 'error' ? 'bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-400/30 text-amber-700 dark:text-amber-300' : 'bg-indigo-50 dark:bg-indigo-500/15 border-indigo-200 dark:border-indigo-400/30 text-indigo-700 dark:text-indigo-300' : 'bg-transparent border-slate-200 dark:border-white/10 text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300'}`}>{providerText}</button>;
                            })}
                            {enabledSearchProviders.length === 0 && <span className="text-xs text-amber-600 dark:text-amber-400">Select at least one source</span>}
                        </div>

                        {searchResults.tracks.length > 0 && (
                            <div>
                                <h3 className="text-lg font-bold text-slate-700 dark:text-slate-300 mb-4">Tracks</h3>
                                <div className="flex flex-col gap-1.5">
                                    {searchResults.tracks.map((track, idx) => {
                                        const isTrackLiked = likedTracks.has(track.id);
                                        const isTrackPlaying = currentTrack?.id === track.id && isPlaying;
                                        return (
                                            <motion.div key={track.id} onClick={() => playTrackWithQueue(track, searchResults.tracks, idx)} onContextMenu={(e) => { e.preventDefault(); setContextMenu({ isOpen: true, track, position: { x: e.clientX, y: e.clientY } }); }} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: idx * 0.03 }} className={`flex items-center justify-between p-2 sm:p-3 rounded-2xl transition-colors group cursor-pointer border ${isTrackPlaying ? 'bg-indigo-50/50 dark:bg-indigo-500/10 border-indigo-100 dark:border-indigo-500/20' : 'border-transparent hover:bg-slate-50 dark:hover:bg-white/5 hover:border-slate-100 dark:hover:border-white/[0.05]'}`}>
                                                <div className="flex items-center gap-3 sm:gap-5 min-w-0 pr-4">
                                                    <div className="relative w-12 h-12 sm:w-14 sm:h-14 rounded-[1rem] overflow-hidden flex-shrink-0 shadow-sm dark:shadow-none border border-slate-100 dark:border-white/[0.05]">
                                                        {track.cover ? <img src={track.cover} className="w-full h-full object-cover" /> : <div className="w-full h-full bg-slate-200 dark:bg-slate-800" />}
                                                        <div className={`absolute inset-0 bg-black/20 dark:bg-[#000000]/40 flex items-center justify-center transition-all ${isTrackPlaying ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
                                                            {isTrackPlaying ? <Pause className="w-4 h-4 sm:w-5 sm:h-5 text-white fill-current" /> : <Play className="w-4 h-4 sm:w-5 sm:h-5 text-white fill-current" />}
                                                        </div>
                                                    </div>
                                                    <div className="flex flex-col min-w-0">
                                                        <span className="font-extrabold text-[15px] sm:text-[16px] leading-tight transition-colors mb-0.5 truncate text-slate-800 dark:text-slate-200 group-hover:text-indigo-600 dark:group-hover:text-indigo-400">{track.title}</span>
                                                        <div className="flex items-center gap-1.5 min-w-0">
                                                            <span className="text-slate-500 dark:text-slate-400 font-semibold text-[12px] sm:text-[13px] truncate hover:underline hover:text-indigo-600 dark:hover:text-indigo-400" onClick={(e) => { e.stopPropagation(); openTrackArtist(track); }}>{track.artist || 'Unknown'}</span>
                                                            {track.uploaderVerified && <BadgeCheck className="w-3.5 h-3.5 text-indigo-500 shrink-0" aria-label="Verified channel" />}
                                                            <span className="shrink-0 text-[9px] leading-none font-extrabold uppercase tracking-wide text-slate-400 dark:text-slate-500">{providerLabel(track.id)}</span>
                                                        </div>
                                                        {(track.viewCount || track.uploadDate || track.isLive) && <span className="mt-1 text-[11px] text-slate-400 dark:text-slate-500 truncate">{track.isLive ? 'LIVE' : [track.viewCount ? `${formatCount(track.viewCount)} views` : '', track.uploadDate || ''].filter(Boolean).join(' · ')}</span>}
                                                    </div>
                                                </div>
                                                <div className="flex items-center gap-2 sm:gap-6 text-slate-400 dark:text-slate-500 flex-shrink-0">
                                                    <button onClick={(e) => toggleLike(track.id, e)} className={`p-2 rounded-full transition-all ${isTrackLiked ? 'text-rose-500 opacity-100' : 'opacity-0 group-hover:opacity-100 hover:text-rose-500'}`}>
                                                        <Heart className="w-5 h-5" fill={isTrackLiked ? "currentColor" : "none"} />
                                                    </button>
                                                    {track.id.startsWith('y:') && <a href={`https://www.youtube.com/watch?v=${encodeURIComponent(track.id.slice(2))}`} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} title="Open on YouTube" className="p-2 rounded-full opacity-0 group-hover:opacity-100 hover:text-indigo-500 transition-all"><ExternalLink className="w-4 h-4" /></a>}
                                                    <button onClick={(e) => { e.stopPropagation(); addToQueue([track]); showToast('Added to queue'); }} title="Add to queue" className="p-2 rounded-full opacity-0 group-hover:opacity-100 hover:text-indigo-500 transition-all"><ListPlus className="w-4 h-4" /></button>
                                                    <span className="text-[12px] sm:text-sm font-bold tabular-nums pr-2 bg-slate-50 dark:bg-white/5 group-hover:bg-white dark:group-hover:bg-white/10 px-2 sm:px-3 py-1 rounded-full">{formatDuration(track.duration)}</span>
                                                </div>
                                            </motion.div>
                                        );
                                    })}
                                </div>
                                {searchHasMoreTracks && (
                                    <div className="flex justify-center pt-5">
                                        <button type="button" disabled={isSearching} onClick={() => handleSearch(searchQuery, searchTrackLimit + 8)} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-slate-100 dark:bg-white/[0.06] hover:bg-indigo-50 dark:hover:bg-indigo-500/10 text-sm font-bold text-slate-700 dark:text-slate-200 disabled:opacity-50 transition-colors">
                                            {isSearching ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                                            Show more tracks
                                        </button>
                                    </div>
                                )}
                            </div>
                        )}

                        {searchResults.albums.length > 0 && (
                            <section>
                                <h3 className="text-lg font-bold text-slate-700 dark:text-slate-300 mb-4">Mixes & playlists</h3>
                                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
                                    {searchResults.albums.map((playlist: any) => (
                                        <button key={playlist.id} type="button" onClick={() => openPlaylist(playlist)} className="group min-w-0 rounded-2xl p-3 text-left bg-slate-50 dark:bg-white/[0.03] hover:bg-slate-100 dark:hover:bg-white/[0.07] border border-slate-100 dark:border-white/[0.05] transition-all">
                                            <div className="relative aspect-square rounded-xl overflow-hidden mb-3 bg-slate-200 dark:bg-slate-800">
                                                {playlist.cover && <img src={playlist.cover} alt="" loading="lazy" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />}
                                                <span className="absolute bottom-2 right-2 rounded-lg bg-black/65 text-white p-2"><ListMusic className="w-4 h-4" /></span>
                                            </div>
                                            <span className="block truncate font-bold text-sm text-slate-800 dark:text-white">{playlist.title}</span>
                                            <span className="block truncate mt-1 text-xs text-slate-500 dark:text-slate-400">{playlist.creator || (typeof playlist.artist === 'string' ? playlist.artist : playlist.artist?.name) || providerLabel(playlist.id)}{playlist.trackCount ? ` · ${playlist.trackCount} ${String(playlist.id).startsWith('y:') ? 'videos' : 'tracks'}` : ''}</span>
                                        </button>
                                    ))}
                                </div>
                            </section>
                        )}

                        {searchResults.artists.length > 0 && (
                            <section>
                                <h3 className="text-lg font-bold text-slate-700 dark:text-slate-300 mb-4">Channels</h3>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                    {searchResults.artists.map((channel: any) => (
                                        <button key={channel.id} type="button" onClick={() => openArtist(channel)} className="flex items-center gap-3 rounded-2xl p-3 text-left bg-slate-50 dark:bg-white/[0.03] hover:bg-slate-100 dark:hover:bg-white/[0.07] border border-slate-100 dark:border-white/[0.05] transition-colors min-w-0">
                                            <div className="w-12 h-12 shrink-0 rounded-full overflow-hidden bg-slate-200 dark:bg-slate-800">{channel.avatar && <img src={channel.avatar} alt="" loading="lazy" className="w-full h-full object-cover" />}</div>
                                            <div className="min-w-0 flex-1"><span className="flex items-center gap-1 truncate font-bold text-sm text-slate-800 dark:text-white">{channel.name}{(channel.verified || channel.isVerified) && <BadgeCheck className="w-4 h-4 text-indigo-500 shrink-0" />}</span><span className="block truncate mt-1 text-xs text-slate-500 dark:text-slate-400">{channel.monthlyListeners || (channel.id?.startsWith('a:') ? channel.followerCount ? `${formatCount(channel.followerCount)} followers` : 'Audius artist' : providerLabel(channel.id))}{channel.trackCount ? ` · ${formatCount(channel.trackCount)} ${channel.id?.startsWith('y:') ? 'videos' : 'tracks'}` : ''}</span></div>
                                            <ExternalLink className="w-4 h-4 shrink-0 text-slate-400" />
                                        </button>
                                    ))}
                                </div>
                            </section>
                        )}

                        {youtubeCatalog?.suggestion && searchResults.tracks.length === 0 && searchResults.albums.length === 0 && searchResults.artists.length === 0 && (
                            <p className="text-center text-sm text-slate-500">Try YouTube suggestion: <button className="font-bold text-indigo-500 hover:underline" onClick={() => handleSearch(youtubeCatalog.suggestion!)}>{youtubeCatalog.suggestion}</button></p>
                        )}

                        {youtubeCatalog?.nextPage && (
                            <div className="flex justify-center pt-1"><button type="button" disabled={loadingMoreYoutube} onClick={loadMoreYouTube} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-slate-100 dark:bg-white/[0.06] hover:bg-indigo-50 dark:hover:bg-indigo-500/10 text-sm font-bold text-slate-700 dark:text-slate-200 disabled:opacity-50 transition-colors">{loadingMoreYoutube ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}More YouTube results</button></div>
                        )}

                        {searchResults.tracks.length === 0 && searchResults.albums.length === 0 && searchResults.artists.length === 0 && !isSearching && !youtubeCatalog?.suggestion && (
                            <div className="text-center py-20">
                                <Search className="w-16 h-16 text-slate-200 dark:text-slate-700 mx-auto mb-4" />
                                <h3 className="text-xl font-bold text-slate-800 dark:text-slate-200 mb-2">{allSearchProvidersFailed ? 'Music sources are temporarily unavailable' : t('main-search-no-results')}</h3>
                                <p className="text-slate-500 dark:text-slate-400">{allSearchProvidersFailed ? 'Try again in a moment, or turn on another source.' : t('main-search-no-results-desc')}</p>
                                {allSearchProvidersFailed && <button type="button" onClick={() => handleSearch(searchQuery, searchTrackLimit)} className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-full bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-500 transition-colors"><RefreshCw className="w-4 h-4" />Retry search</button>}
                            </div>
                        )}
                    </div>
                )}

                {/* Main content when not searching */}
                {!searchQuery && (
                    <>
                        {/* Hero Banner / Mix */}
                        <div className={`relative isolate min-h-[280px] sm:min-h-[300px] rounded-[14px] border p-6 sm:p-9 lg:px-11 lg:py-10 flex flex-col md:flex-row items-center justify-between overflow-hidden group transition-all duration-500 cursor-pointer ${isMixActive ? 'bg-[#EAD9BA] dark:bg-[#24211D] border-[#D5BD94] dark:border-[#5A4228] shadow-[0_14px_38px_rgba(87,65,35,0.08)] dark:shadow-[0_18px_48px_rgba(0,0,0,0.22)]' : 'bg-[#F0E7D5] dark:bg-[#201D19] border-[#DED2BE] dark:border-[#332E28] hover:border-[#CDB58D] dark:hover:border-[#514536] hover:shadow-[0_14px_38px_rgba(87,65,35,0.08)] dark:hover:shadow-[0_18px_48px_rgba(0,0,0,0.2)]'}`} onClick={startMix}>
                            {/* Playing Animation Background */}
                            <div className={`absolute inset-0 transition-opacity duration-700 pointer-events-none ${isMixActive ? 'opacity-100' : 'opacity-60'}`}>
                                <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_80%_50%,rgba(223,163,86,0.11),transparent_52%)]"></div>
                                <div className="absolute -right-28 -top-56 h-[520px] w-[520px] rounded-full border border-[#C77A12]/[0.18] dark:border-[#DFA356]/[0.10]"></div>
                                <div className="absolute -right-16 -top-44 h-[440px] w-[440px] rounded-full border border-[#8A7B68]/[0.18] dark:border-white/[0.07]"></div>
                                <div className="absolute right-[-8px] -top-32 h-[360px] w-[360px] rounded-full border border-[#C77A12]/[0.2] dark:border-[#DFA356]/[0.12]"></div>
                                <div className="absolute right-10 -top-20 h-[280px] w-[280px] rounded-full border border-[#8A7B68]/[0.18] dark:border-white/[0.07]"></div>
                            </div>

                            <div className="relative z-10 w-full max-w-lg mb-8 md:mb-0 text-center md:text-left flex flex-col items-center md:items-start">
                                <div className="flex items-center gap-2 text-[#965A0A] dark:text-[#DFA356] font-bold tracking-wide text-[13px] mb-3">
                                    <Clock className="w-4 h-4" />
                                    {t('main-daily-mix')}
                                </div>
                                <h1 className="text-[2.15rem] sm:text-4xl lg:text-[3rem] font-display font-bold text-[#241C16] dark:text-[#F2EFE9] mb-3 leading-[1.08] tracking-[-0.035em]">Cloud Nine Pastures</h1>
                                <p className="text-[#685744] dark:text-[#B6ADA0] mb-6 text-[14px] sm:text-[16px] font-medium max-w-2xl leading-relaxed">{t('main-mix-desc')}</p>

                                <div className="flex flex-wrap items-center justify-center md:justify-start gap-4 w-full" onClick={(e) => e.stopPropagation()}>
                                    <button
                                        onClick={startMix}
                                        disabled={mixLoading}
                                        className={`flex-1 sm:flex-none justify-center px-6 py-3 rounded-xl font-bold shadow-none transition-all outline-none flex items-center gap-2 relative overflow-hidden ${isMixActive ? 'bg-[#DFA356] text-[#11100E] hover:bg-[#E9B36F]' : 'bg-[#241C16] text-[#FBF8F1] hover:bg-[#38291E] dark:bg-[#F2EFE9] dark:text-[#11100E] dark:hover:bg-white hover:-translate-y-0.5'}`}
                                    >
                                        {mixLoading ? (
                                            <Loader2 className="w-5 h-5 animate-spin" />
                                        ) : isMixActive ? (
                                            <>
                                                <div className="flex items-end gap-0.5 h-3 mr-1">
                                                    <div className="w-1 bg-indigo-600 animate-[bounce_1s_infinite] h-full" />
                                                    <div className="w-1 bg-indigo-600 animate-[bounce_1.2s_infinite_0.1s] h-full" />
                                                    <div className="w-1 bg-indigo-600 animate-[bounce_0.8s_infinite_0.2s] h-full" />
                                                    <div className="w-1 bg-indigo-600 animate-[bounce_1.1s_infinite_0.15s] h-full" />
                                                </div>
                                                <span>{t('main-mix-pause')}</span>
                                            </>
                                        ) : (
                                            <>
                                                <Play className="w-5 h-5 fill-current" />
                                                <span>{t('main-mix-play')}</span>
                                            </>
                                        )}
                                    </button>
                                </div>
                            </div>

                            {/* Decorative Imagery */}
                            <div className="relative z-10 hidden md:flex items-center justify-center mr-2 lg:mr-5">
                                <div className="absolute w-[280px] h-[280px] rounded-full border border-[#C77A12]/25 dark:border-[#DFA356]/20"></div>
                                <div className="absolute w-[220px] h-[220px] rounded-full border border-[#8A7B68]/20 dark:border-white/[0.08]"></div>
                                <div className="relative w-40 h-40 lg:w-48 lg:h-48 rounded-[24px] bg-[#FBF8F1] dark:bg-[#F2EFE9] p-2 shadow-[0_12px_30px_rgba(87,65,35,0.12)] dark:shadow-[0_18px_60px_rgba(0,0,0,0.42)] rotate-2 group-hover:rotate-0 transition-transform duration-700">
                                    <div className="w-full h-full rounded-[18px] overflow-hidden border border-[#D6CDBD]">
                                        <img src="assets/cloud-nine-pastures.png" alt="Cloud Nine Pastures — illustrated woolly clouds and Nordic hills" className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-[1.03]" />
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Recommended Tracks */}
                        <div>
                            <div className="flex justify-between items-center mb-6 px-1">
                                <h2 className="text-xl font-display font-bold text-slate-900 dark:text-white tracking-tight">{t('main-for-you')}</h2>
                                <span className="text-sm font-medium text-slate-400 dark:text-[#9E978D]">{recommendedTracks.length} {t('main-items')}</span>
                            </div>

                            {loadingTracks ? (
                                <div className="flex flex-col gap-1.5">
                                    {[...Array(6)].map((_, i) => (
                                        <div key={i} className="flex items-center gap-4 p-3 rounded-2xl animate-pulse">
                                            <div className="w-14 h-14 rounded-[1rem] bg-slate-100 dark:bg-white/5" />
                                            <div className="flex-1">
                                                <div className="h-4 bg-slate-100 dark:bg-white/5 rounded-full w-3/4 mb-2" />
                                                <div className="h-3 bg-slate-100 dark:bg-white/5 rounded-full w-1/2" />
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ) : recommendedTracks.length > 0 ? (
                                <div className="flex flex-col gap-1.5">
                                    {recommendedTracks.map((track, idx) => {
                                        const isTrackLiked = likedTracks.has(track.id);
                                        const isTrackPlaying = currentTrack?.id === track.id && isPlaying;
                                        return (
                                            <motion.div key={track.id} onClick={() => playTrackWithQueue(track, recommendedTracks, idx)} onContextMenu={(e) => { e.preventDefault(); setContextMenu({ isOpen: true, track, position: { x: e.clientX, y: e.clientY } }); }} initial={{ opacity: 0, x: -10, scale: 0.98 }} animate={{ opacity: 1, x: 0, scale: 1 }} transition={{ delay: idx * 0.03, type: "spring", stiffness: 400, damping: 30 }} whileHover={{ x: 4 }} whileTap={{ scale: 0.98 }} className={`flex items-center justify-between p-2 sm:p-3 rounded-[14px] transition-colors group cursor-pointer border ${isTrackPlaying ? 'bg-[#24211D] dark:bg-[#24211D] border-[#332E28]' : 'border-transparent hover:bg-slate-50 dark:hover:bg-[#201D19] hover:border-slate-100 dark:hover:border-[#2D2924]'}`}>
                                                <div className="flex items-center gap-3 sm:gap-5 min-w-0 pr-4">
                                                    <div className={`font-extrabold w-5 text-right tabular-nums text-[15px] transition-colors hidden sm:block ${isTrackPlaying ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-300 dark:text-slate-600 group-hover:text-indigo-500 dark:group-hover:text-indigo-400'}`}>
                                                        {isTrackPlaying ? <div className="flex justify-end gap-0.5 items-end h-3"><div className="w-1 bg-indigo-600 dark:bg-indigo-400 animate-[bounce_1s_infinite] h-full" /><div className="w-1 bg-indigo-600 dark:bg-indigo-400 animate-[bounce_1.2s_infinite_0.1s] h-full" /><div className="w-1 bg-indigo-600 dark:bg-indigo-400 animate-[bounce_0.8s_infinite_0.2s] h-full" /></div> : String(idx + 1).padStart(2, '0')}
                                                    </div>
                                                    <div className="relative w-12 h-12 sm:w-14 sm:h-14 rounded-[1rem] overflow-hidden flex-shrink-0 shadow-sm dark:shadow-none border border-slate-100 dark:border-white/[0.05]">
                                                        {track.cover ? <img src={track.cover} className={`w-full h-full object-cover transition-transform duration-500 ${isTrackPlaying ? 'scale-110' : 'group-hover:scale-110'}`} /> : <div className="w-full h-full bg-slate-200 dark:bg-slate-800" />}
                                                        <div className={`absolute inset-0 bg-black/20 dark:bg-[#000000]/40 flex items-center justify-center transition-all ${isTrackPlaying ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
                                                            {isTrackPlaying ? <Pause className="w-4 h-4 sm:w-5 sm:h-5 text-white fill-current" /> : <Play className="w-4 h-4 sm:w-5 sm:h-5 text-white fill-current" />}
                                                        </div>
                                                    </div>
                                                    <div className="flex flex-col min-w-0">
                                                        <span className="font-extrabold text-[15px] sm:text-[16px] leading-tight transition-colors mb-0.5 truncate text-slate-800 dark:text-slate-200 group-hover:text-indigo-600 dark:group-hover:text-indigo-400">{track.title}</span>
                                                        <span className="text-slate-500 dark:text-slate-400 font-semibold text-[12px] sm:text-[13px] truncate hover:underline hover:text-indigo-600 dark:hover:text-indigo-400" onClick={(e) => { e.stopPropagation(); openTrackArtist(track); }}>{track.artist || 'Unknown'}</span>
                                                    </div>
                                                </div>
                                                <div className="flex items-center gap-2 sm:gap-6 text-slate-400 dark:text-slate-500 flex-shrink-0">
                                                    <button onClick={(e) => toggleLike(track.id, e)} className={`p-2 rounded-full transition-all ${isTrackLiked ? 'text-rose-500 opacity-100' : 'opacity-0 group-hover:opacity-100 hover:text-rose-500'}`}>
                                                        <Heart className="w-5 h-5" fill={isTrackLiked ? "currentColor" : "none"} />
                                                    </button>
                                                    <span className="text-[12px] sm:text-sm font-bold tabular-nums pr-2 bg-slate-50 dark:bg-white/5 group-hover:bg-white dark:group-hover:bg-white/10 px-2 sm:px-3 py-1 rounded-full">{formatDuration(track.duration)}</span>
                                                </div>
                                            </motion.div>
                                        );
                                    })}
                                </div>
                            ) : (
                                <div className="text-center py-12 text-slate-400 dark:text-slate-500">
                                    <Music className="w-12 h-12 mx-auto mb-3 opacity-50" />
                                    <p className="font-bold">{t('main-no-recommendations')}</p>
                                    <p className="text-sm mt-1">{t('main-no-recommendations-desc')}</p>
                                </div>
                            )}
                        </div>

                        {/* Recommended Albums */}
                        <div>
                            <div className="flex justify-between items-center mb-6 px-1">
                                <h2 className="text-2xl font-display font-extrabold text-slate-900 dark:text-white tracking-tight">{t('main-popular-albums')}</h2>
                                <button onClick={() => { setLoadingAlbums(true); loadContent(); }} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors">
                                    <RefreshCw className={`w-4 h-4 ${loadingAlbums ? 'animate-spin' : ''}`} />
                                </button>
                            </div>

                            {loadingAlbums ? (
                                <div className="flex gap-4 sm:gap-6 overflow-x-auto pb-4 hide-scrollbar -mx-4 px-4">
                                    {[...Array(5)].map((_, i) => (
                                        <div key={i} className="w-[160px] sm:w-[200px] flex-shrink-0 animate-pulse">
                                            <div className="w-full aspect-square rounded-[1.5rem] bg-slate-100 dark:bg-white/5 mb-3" />
                                            <div className="h-4 bg-slate-100 dark:bg-white/5 rounded-full w-3/4 mb-2" />
                                            <div className="h-3 bg-slate-100 dark:bg-white/5 rounded-full w-1/2" />
                                        </div>
                                    ))}
                                </div>
                            ) : recommendedAlbums.length > 0 ? (
                                <div className="flex gap-4 sm:gap-6 overflow-x-auto pb-4 hide-scrollbar -mx-4 px-4 snap-x snap-mandatory">
                                    {recommendedAlbums.map((album, idx) => (
                                        <motion.div key={album.id || idx} onClick={() => openPlaylist(album)} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.1 + idx * 0.08 }} className="w-[160px] sm:w-[200px] flex-shrink-0 group cursor-pointer snap-start p-2 sm:p-3 bg-white dark:bg-white/5 hover:bg-slate-50 dark:hover:bg-white/10 rounded-[2rem] border border-slate-100 dark:border-white/[0.05] transition-all hover:shadow-md dark:hover:shadow-none">
                                            <div className="relative w-full aspect-square rounded-[1.5rem] overflow-hidden mb-3 sm:mb-4 shadow-sm dark:shadow-none border border-slate-100 dark:border-white/[0.05]">
                                                {album.cover ? <img src={album.cover} className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105" /> : <div className="w-full h-full bg-gradient-to-br from-indigo-400 to-purple-500" />}
                                                <div className="absolute inset-0 bg-black/5 group-hover:bg-black/20 transition-colors duration-300" />
                                                <button className="absolute bottom-3 right-3 sm:bottom-4 sm:right-4 w-10 h-10 sm:w-12 sm:h-12 bg-white text-indigo-600 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 translate-y-4 group-hover:translate-y-0 transition-all duration-300 shadow-xl hover:scale-110">
                                                    <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-current ml-1" />
                                                </button>
                                            </div>
                                            <h3 className="font-extrabold text-[14px] sm:text-[16px] text-slate-800 dark:text-slate-200 line-clamp-1 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors px-1">{album.title}</h3>
                                            <p className="text-[12px] sm:text-[13px] font-bold text-slate-400 dark:text-slate-500 mt-0.5 sm:mt-1 line-clamp-1 px-1">{album.artist || 'Album'}</p>
                                        </motion.div>
                                    ))}
                                </div>
                            ) : (
                                <div className="text-center py-12 text-slate-400 dark:text-slate-500">
                                    <Disc className="w-12 h-12 mx-auto mb-3 opacity-50" />
                                    <p className="font-bold">No albums found</p>
                                </div>
                            )}
                        </div>

                        {/* Recommended Artists */}
                        <div>
                            <div className="flex justify-between items-center mb-6 px-1">
                                <h2 className="text-2xl font-display font-extrabold text-slate-900 dark:text-white tracking-tight">{t('main-popular-artists')}</h2>
                                <button onClick={() => { setLoadingArtists(true); loadContent(); }} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors">
                                    <RefreshCw className={`w-4 h-4 ${loadingArtists ? 'animate-spin' : ''}`} />
                                </button>
                            </div>

                            {loadingArtists ? (
                                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                                    {[...Array(6)].map((_, i) => (
                                        <div key={i} className="flex flex-col items-center animate-pulse">
                                            <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-slate-100 dark:bg-white/5 mb-3" />
                                            <div className="h-4 bg-slate-100 dark:bg-white/5 rounded-full w-20 mb-1" />
                                            <div className="h-3 bg-slate-100 dark:bg-white/5 rounded-full w-12" />
                                        </div>
                                    ))}
                                </div>
                            ) : recommendedArtists.length > 0 ? (
                                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 sm:gap-6">
                                    {recommendedArtists.map((artist, idx) => (
                                        <motion.div key={artist.id || idx} onClick={() => openArtist(artist)} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: idx * 0.05 }} className="flex flex-col items-center text-center group cursor-pointer p-4 hover:-translate-y-1 transition-transform">
                                            <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full overflow-hidden mb-3 shadow-sm dark:shadow-none group-hover:shadow-lg group-hover:shadow-indigo-200 dark:group-hover:shadow-indigo-500/20 transition-all relative border-[3px] border-white dark:border-[#121212]">
                                                {(artist.avatar || artist.cover) ? <img src={artist.avatar || artist.cover} className="w-full h-full object-cover" /> : <div className="w-full h-full bg-gradient-to-br from-indigo-400 to-purple-500" />}
                                            </div>
                                            <h4 className="font-extrabold text-slate-800 dark:text-slate-200 text-[14px] sm:text-[15px] mb-0.5 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors line-clamp-1">{artist.name || artist.title || artist.artist || 'Artist'}</h4>
                                            <p className="text-[11px] sm:text-[12px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">Artist</p>
                                        </motion.div>
                                    ))}
                                </div>
                            ) : (
                                <div className="text-center py-12 text-slate-400 dark:text-slate-500">
                                    <User className="w-12 h-12 mx-auto mb-3 opacity-50" />
                                    <p className="font-bold">No artists found</p>
                                </div>
                            )}
                        </div>
                    </>
                )}
            </div>

            <ContextMenu
                isOpen={contextMenu.isOpen}
                track={contextMenu.track}
                position={contextMenu.position}
                onClose={() => setContextMenu({ isOpen: false, track: null, position: { x: 0, y: 0 } })}
                onPlay={(t) => playTrackWithQueue(t, recommendedTracks)}
                onPlayNext={(t) => addNextToQueue([t])}
                onAddToQueue={(t) => addToQueue([t])}
                onToggleLike={(t) => toggleLike(t.id)}
                isLiked={contextMenu.track ? likedTracks.has(contextMenu.track.id) : false}
                onAddToPlaylist={(t) => setAddToPlaylistTrack(t)}
                onGoToArtist={(artist) => openArtist(artist)}
                onBlock={(t) => { blockTrack(t); showToast('Track blocked'); }}
            />

            <AddToPlaylistPicker
                isOpen={!!addToPlaylistTrack}
                track={addToPlaylistTrack}
                onClose={() => setAddToPlaylistTrack(null)}
            />
        </div>
    );
}

function mergeUniqueTracks(first: Track[], second: Track[]): Track[] {
    const merged = new Map<string, Track>();
    [...first, ...second].forEach(track => merged.set(track.id, track));
    return [...merged.values()];
}

function mergeUniqueById<T extends { id: string }>(first: T[], second: T[]): T[] {
    const merged = new Map<string, T>();
    [...first, ...second].forEach(item => merged.set(item.id, item));
    return [...merged.values()];
}

function formatCount(count: number): string {
    return new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(count);
}

function formatDuration(seconds: number): string {
    if (!seconds) return '0:00';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
}
