import { Play, Pause, MoreHorizontal, ArrowLeft, BadgeCheck, Menu, Users, ExternalLink, Loader2, RefreshCw } from 'lucide-react';
import { motion } from 'motion/react';
import { useState, useEffect } from 'react';
import { usePlayer } from '../context/PlayerContext';
import { useI18n } from '../lib/i18n';
import { musicAPI } from '../lib/music-api';
import { youtubeAPI } from '../lib/youtube-api';
import { deezerAPI } from '../lib/deezer-api';
import type { Track } from '../types';

export default function ArtistView({ onMenuClick }: { onMenuClick?: () => void }) {
    const { t } = useI18n();
    const { selectedArtist, setActiveView, currentTrack, isPlaying, openPlaylist, playTrackWithQueue } = usePlayer();
    const [artistTracks, setArtistTracks] = useState<Track[]>([]);
    const [artistAlbums, setArtistAlbums] = useState<any[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(false);
    const [deezerData, setDeezerData] = useState<{ picture: string; pictureXl: string; fans: number } | null>(null);
    const [youtubeChannel, setYoutubeChannel] = useState<{ name: string; avatar?: string; coverPhoto?: string; bio?: string; followerCount?: number; trackCount?: number; verified?: boolean } | null>(null);
    const [youtubeNextPage, setYoutubeNextPage] = useState<string | undefined>();
    const [loadingMore, setLoadingMore] = useState(false);
    const [retryCount, setRetryCount] = useState(0);
    const isYouTubeChannel = Boolean(selectedArtist?.id.startsWith('y:'));
    const isAudiusArtist = Boolean(selectedArtist?.id.startsWith('a:'));

    // Fetch Deezer data for picture and fans
    useEffect(() => {
        if (!selectedArtist?.name || selectedArtist.id.startsWith('y:') || selectedArtist.id.startsWith('a:')) {
            setDeezerData(null);
            return;
        }
        deezerAPI.enrichArtist(selectedArtist.name, selectedArtist.avatar).then(data => {
            setDeezerData(data);
        }).catch(() => {});
    }, [selectedArtist?.name]);

    useEffect(() => {
        if (!selectedArtist?.id) return;

        setLoading(true);
        setError(false);
        setArtistTracks([]);
        setArtistAlbums([]);
        setYoutubeChannel(null);
        setYoutubeNextPage(undefined);

        const controller = new AbortController();
        const artistName = selectedArtist.name;

        musicAPI.getArtist(selectedArtist.id)
            .then(result => {
                if (controller.signal.aborted) return;
                if (selectedArtist.id.startsWith('y:')) {
                    setYoutubeChannel({ ...result.artist, trackCount: result.artist.trackCount || selectedArtist.trackCount });
                    setYoutubeNextPage(result.nextPage);
                }
                setArtistTracks(result.tracks || []);
                setArtistAlbums(result.albums || []);
                setLoading(false);
            })
            .catch(async (err) => {
                if (controller.signal.aborted) return;
                console.error('getArtist failed:', err);
                if (selectedArtist.id.startsWith('y:')) {
                    setError(true);
                    setLoading(false);
                    return;
                }
                // Fallback: search tracks by artist name
                if (artistName) {
                    try {
                        const result = await musicAPI.searchTracks(artistName, { limit: 30 });
                        if (controller.signal.aborted) return;
                        // Strict filter: only tracks where artist name matches closely
                        const nameLower = artistName.toLowerCase().replace(/\s*-\s*topic$/i, '').trim();
                        const matching = result.items.filter(t => {
                            const trackArtist = (t.artist || '').toLowerCase().replace(/\s*-\s*topic$/i, '').trim();
                            return trackArtist === nameLower ||
                                   trackArtist.includes(nameLower) ||
                                   nameLower.includes(trackArtist);
                        });
                        setArtistTracks(matching.length > 0 ? matching.slice(0, 20) : []);
                    } catch {
                        if (!controller.signal.aborted) setError(true);
                    }
                } else {
                    setError(true);
                }
                setLoading(false);
            });

        return () => controller.abort();
    }, [selectedArtist?.id, retryCount]);

    const loadMoreChannelVideos = async () => {
        if (!selectedArtist || !youtubeNextPage || loadingMore) return;
        setLoadingMore(true);
        try {
            const page = await youtubeAPI.getArtistNextPage(selectedArtist.id, youtubeNextPage);
            setArtistTracks(current => {
                const known = new Set(current.map(track => track.id));
                return [...current, ...page.tracks.filter(track => !known.has(track.id))];
            });
            setYoutubeNextPage(page.nextPage);
        } catch {
            console.error('Failed to load the next YouTube channel page');
        } finally {
            setLoadingMore(false);
        }
    };

    if (!selectedArtist) return null;

    const channelSubscribers = youtubeChannel?.followerCount || selectedArtist.followerCount || Number(selectedArtist.monthlyListeners);
    const subscriberLabel = channelSubscribers > 0
        ? `${formatCompact(channelSubscribers)} subscribers`
        : selectedArtist.monthlyListeners || 'YouTube channel';
    const channelVideoCount = youtubeChannel?.trackCount || selectedArtist.trackCount;

    return (
        <div className="flex-1 min-h-0 bg-white dark:bg-white/[0.02] rounded-2xl sm:rounded-[2.5rem] shadow-sm dark:shadow-none border border-slate-100 dark:border-white/[0.05] overflow-y-auto relative hide-scrollbar pb-32">
            {/* Header Image Area */}
            <div className="relative min-h-[310px] sm:min-h-[350px] w-full bg-slate-900 group">
                <div
                    className="absolute inset-0 bg-cover bg-center opacity-60 dark:opacity-40 transition-opacity duration-500"
                    style={{ backgroundImage: `url(${youtubeChannel?.coverPhoto || selectedArtist.coverPhoto || (isYouTubeChannel ? youtubeChannel?.avatar || selectedArtist.avatar : deezerData?.pictureXl || selectedArtist.avatar)})` }}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-white dark:from-[#121212] via-white/80 dark:via-[#121212]/80 to-transparent" />

                <div className="absolute top-4 sm:top-6 left-4 sm:left-6 z-30 flex items-center gap-2">
                    <button onClick={onMenuClick} className="lg:hidden p-3 bg-white/50 dark:bg-black/50 backdrop-blur-md hover:bg-white dark:hover:bg-black/80 rounded-full shadow-sm dark:shadow-none transition-all text-slate-800 dark:text-white border border-transparent dark:border-white/10">
                        <Menu className="w-5 h-5" />
                    </button>
                    <button
                        onClick={() => setActiveView('home')}
                        className="p-3 bg-white/50 dark:bg-black/50 backdrop-blur-md hover:bg-white dark:hover:bg-black/80 rounded-full shadow-sm dark:shadow-none transition-all text-slate-800 dark:text-white border border-transparent dark:border-white/10 hidden sm:block"
                    >
                        <ArrowLeft className="w-5 h-5" />
                    </button>
                </div>

                {/* Artist Title Area */}
                <div className="relative z-10 flex min-h-[310px] w-full flex-col items-start justify-end gap-4 p-4 pt-20 sm:min-h-[350px] sm:flex-row sm:items-end sm:gap-6 sm:p-10">
                    <div className="flex min-w-0 max-w-full flex-col gap-2">
                        {(youtubeChannel?.verified ?? selectedArtist.verified) && (
                            <div className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400 bg-white/90 dark:bg-black/50 backdrop-blur-sm px-3 py-1 rounded-full w-fit border border-transparent dark:border-white/10">
                                <BadgeCheck className="w-4 h-4 fill-current text-white dark:text-black bg-indigo-600 dark:bg-indigo-400 rounded-full" />
                                <span className="text-xs font-bold uppercase tracking-wider">{isYouTubeChannel ? 'Verified YouTube channel' : isAudiusArtist ? 'Verified Audius artist' : t('artist-verified')}</span>
                            </div>
                        )}
                        <h1 className="max-w-full text-[clamp(2rem,9vw,4.5rem)] font-display font-black text-slate-900 dark:text-white tracking-tight leading-[1.05] drop-shadow-sm line-clamp-2 [overflow-wrap:anywhere]">
                            {selectedArtist.name}
                        </h1>
                        <div className="ml-1 flex min-w-0 flex-wrap items-center gap-2 text-xs sm:text-sm">
                            {isYouTubeChannel ? (
                                <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400 font-bold">
                                    <Users className="w-4 h-4" />
                                    <span>{subscriberLabel}{channelVideoCount && channelVideoCount > 0 ? ` · ${formatCompact(channelVideoCount)} videos` : ''}</span>
                                </div>
                            ) : isAudiusArtist ? (
                                <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400 font-bold">
                                    <Users className="w-4 h-4" />
                                    <span>{selectedArtist.followerCount ? `${formatCompact(selectedArtist.followerCount)} followers` : 'Audius artist'}{selectedArtist.trackCount ? ` · ${formatCompact(selectedArtist.trackCount)} tracks` : ''}</span>
                                </div>
                            ) : deezerData && deezerData.fans > 0 ? (
                                <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400 font-bold">
                                    <Users className="w-4 h-4" />
                                    <span>{deezerAPI.formatFans(deezerData.fans)} {t('artist-listeners')}</span>
                                </div>
                            ) : (
                                <p className="text-slate-600 dark:text-slate-400 font-bold">{selectedArtist.monthlyListeners || ''}</p>
                            )}
                        </div>
                    </div>

                    <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto sm:flex-nowrap sm:gap-4">
                        {artistTracks.length > 0 && (
                            <motion.button
                                onClick={() => playTrackWithQueue(artistTracks[0], artistTracks, 0)}
                                whileHover={{ scale: 1.05 }}
                                whileTap={{ scale: 0.95 }}
                                className="w-14 h-14 sm:w-16 sm:h-16 flex items-center justify-center bg-indigo-600 dark:bg-indigo-500 text-white rounded-full shadow-xl shadow-indigo-600/30 dark:shadow-indigo-500/20 hover:bg-indigo-500 dark:hover:bg-indigo-400 transition-colors flex-shrink-0"
                            >
                                {currentTrack?.artist === selectedArtist.name && isPlaying ? (
                                    <Pause className="w-6 h-6 sm:w-7 sm:h-7 fill-current" />
                                ) : (
                                    <Play className="w-6 h-6 sm:w-7 sm:h-7 fill-current pl-1" />
                                )}
                            </motion.button>
                        )}
                        {isYouTubeChannel && <a href={`https://www.youtube.com/channel/${encodeURIComponent(selectedArtist.id.slice(2))}`} target="_blank" rel="noreferrer" title="Open channel on YouTube" className="w-12 h-12 flex items-center justify-center rounded-full text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10"><ExternalLink className="w-5 h-5" /></a>}
                        {isAudiusArtist && selectedArtist.handle && <a href={`https://audius.co/${encodeURIComponent(selectedArtist.handle)}`} target="_blank" rel="noreferrer" title="Open artist on Audius" className="w-12 h-12 flex items-center justify-center rounded-full text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10"><ExternalLink className="w-5 h-5" /></a>}
                        <button className="w-12 h-12 sm:w-14 sm:h-14 flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10 rounded-full transition-colors hidden sm:flex border border-transparent dark:border-white/5">
                            <MoreHorizontal className="w-6 h-6" />
                        </button>
                    </div>
                </div>
            </div>

            <div className="px-4 sm:px-10 py-6 sm:py-8 grid grid-cols-1 xl:grid-cols-3 gap-7 sm:gap-10">
                <div className="xl:col-span-2">
                    <h2 className="text-2xl font-display font-extrabold text-slate-900 dark:text-white tracking-tight mb-6 hidden sm:block">{isYouTubeChannel ? 'Videos' : t('artist-popular-tracks')}</h2>

                    {loading ? (
                        <div className="flex flex-col gap-1.5">
                            {[...Array(6)].map((_, i) => (
                                <div key={i} className="flex items-center gap-4 p-3 rounded-2xl animate-pulse">
                                    <div className="w-5 h-5 bg-slate-100 dark:bg-white/5 rounded" />
                                    <div className="w-12 h-12 rounded-[1rem] bg-slate-100 dark:bg-white/5" />
                                    <div className="flex-1">
                                        <div className="h-4 bg-slate-100 dark:bg-white/5 rounded-full w-2/3 mb-2" />
                                        <div className="h-3 bg-slate-100 dark:bg-white/5 rounded-full w-1/3" />
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : error ? (
                        <div className="text-center py-12">
                            <p className="text-slate-500 dark:text-slate-400 mb-4">{t('artist-load-error')}</p>
                            <button onClick={() => setRetryCount(count => count + 1)} className="inline-flex items-center gap-2 text-indigo-600 dark:text-indigo-400 font-bold hover:underline"><RefreshCw className="w-4 h-4" />Retry</button>
                        </div>
                    ) : artistTracks.length > 0 ? (
                        <div className="flex flex-col gap-1.5">
                            {artistTracks.map((track, idx) => {
                                const isTrackPlaying = currentTrack?.id === track.id && isPlaying;
                                return (
                                    <motion.div
                                        key={track.id}
                                        onClick={() => playTrackWithQueue(track, artistTracks, idx)}
                                        initial={{ opacity: 0, y: 10, scale: 0.98 }}
                                        animate={{ opacity: 1, y: 0, scale: 1 }}
                                        transition={{ delay: idx * 0.05, type: "spring", stiffness: 400, damping: 30 }}
                                        className={`flex items-center justify-between p-2 sm:p-3 rounded-2xl transition-colors group cursor-pointer border ${isTrackPlaying ? 'bg-indigo-50/50 dark:bg-indigo-500/10 border-indigo-100 dark:border-indigo-500/20' : 'border-transparent hover:bg-slate-50 dark:hover:bg-white/5 hover:border-slate-100 dark:hover:border-white/[0.05]'}`}
                                    >
                                        <div className="flex items-center gap-4 min-w-0 pr-4">
                                            <div className={`font-extrabold w-5 text-right tabular-nums text-[15px] transition-colors hidden sm:block ${isTrackPlaying ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-300 dark:text-slate-600 group-hover:text-indigo-500 dark:group-hover:text-indigo-400'}`}>
                                                {isTrackPlaying ? <div className="flex justify-end gap-0.5 items-end h-3">
                                                    <div className="w-1 bg-indigo-600 dark:bg-indigo-400 animate-[bounce_1s_infinite] h-full" />
                                                    <div className="w-1 bg-indigo-600 dark:bg-indigo-400 animate-[bounce_1.2s_infinite_0.1s] h-full" />
                                                    <div className="w-1 bg-indigo-600 dark:bg-indigo-400 animate-[bounce_0.8s_infinite_0.2s] h-full" />
                                                </div> : String(idx + 1).padStart(2, '0')}
                                            </div>
                                            <div className="relative w-12 h-12 rounded-[1rem] overflow-hidden flex-shrink-0 shadow-sm dark:shadow-none border border-slate-100 dark:border-white/[0.05]">
                                                {track.cover ? (
                                                    <img src={track.cover} className={`w-full h-full object-cover transition-transform duration-500 ${isTrackPlaying ? 'scale-110' : 'group-hover:scale-110'}`} />
                                                ) : (
                                                    <div className="w-full h-full bg-slate-200 dark:bg-slate-800" />
                                                )}
                                                <div className={`absolute inset-0 bg-black/20 dark:bg-[#000000]/40 flex items-center justify-center transition-all ${isTrackPlaying ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
                                                    {isTrackPlaying ? <Pause className="w-4 h-4 text-white fill-current" /> : <Play className="w-4 h-4 text-white fill-current" />}
                                                </div>
                                            </div>
                                            <div className="flex flex-col min-w-0">
                                                <span className={`font-extrabold text-[15px] sm:text-[16px] leading-tight transition-colors mb-0.5 truncate ${isTrackPlaying ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-800 dark:text-slate-200 group-hover:text-indigo-600 dark:group-hover:text-indigo-400'}`}>{track.title}</span>
                                                {track.artist && (
                                                    <span className="text-slate-500 dark:text-slate-400 font-semibold text-[12px] sm:text-[13px] truncate">{track.artist}</span>
                                                )}
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-6 text-slate-400 dark:text-slate-500 flex-shrink-0">
                                            <span className="text-sm font-bold tabular-nums pr-2 bg-slate-50 dark:bg-white/5 group-hover:bg-white dark:group-hover:bg-white/10 px-3 py-1 rounded-full">{formatDuration(track.duration)}</span>
                                        </div>
                                    </motion.div>
                                );
                            })}
                            {isYouTubeChannel && youtubeNextPage && <div className="flex justify-center py-5"><button type="button" disabled={loadingMore} onClick={loadMoreChannelVideos} className="inline-flex items-center gap-2 rounded-full bg-slate-100 dark:bg-white/[0.06] px-5 py-2.5 text-sm font-bold text-slate-700 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-indigo-500/10 disabled:opacity-50">{loadingMore && <Loader2 className="w-4 h-4 animate-spin" />}Load more videos</button></div>}
                        </div>
                    ) : (
                        <div className="text-center py-12">
                            <p className="text-slate-500 dark:text-slate-400">{isYouTubeChannel ? 'This channel has no public videos.' : t('artist-no-tracks')}</p>
                        </div>
                    )}
                </div>

                {isYouTubeChannel ? (
                    <aside className="xl:col-span-1 rounded-3xl bg-slate-50 dark:bg-white/[0.04] border border-slate-100 dark:border-white/[0.06] p-5 sm:p-6 h-fit">
                        <h2 className="text-xl font-display font-extrabold text-slate-900 dark:text-white mb-3">About this channel</h2>
                        <p className="text-sm text-slate-600 dark:text-slate-400 whitespace-pre-line break-words">{youtubeChannel?.bio || selectedArtist.bio || 'No channel description provided.'}</p>
                    </aside>
                ) : <div className="xl:col-span-1">
                    <h2 className="text-2xl font-display font-extrabold text-slate-900 dark:text-white tracking-tight mb-6">{t('artist-discography')}</h2>
                    {loading ? (
                        <div className="flex flex-col gap-4">
                            {[...Array(3)].map((_, i) => (
                                <div key={i} className="flex items-center gap-4 p-3 rounded-[2rem] animate-pulse">
                                    <div className="w-20 h-20 rounded-[1.5rem] bg-slate-100 dark:bg-white/5" />
                                    <div className="flex-1">
                                        <div className="h-4 bg-slate-100 dark:bg-white/5 rounded-full w-2/3 mb-2" />
                                        <div className="h-3 bg-slate-100 dark:bg-white/5 rounded-full w-1/3" />
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : artistAlbums.length > 0 ? (
                        <div className="flex flex-col gap-4">
                            {artistAlbums.slice(0, 5).map((album, idx) => (
                                <div
                                    key={album.id || idx}
                                    onClick={() => openPlaylist(album)}
                                    className="group cursor-pointer p-3 bg-slate-50 dark:bg-white/5 hover:bg-white dark:hover:bg-white/10 rounded-[2rem] border border-slate-100 dark:border-white/[0.05] transition-all hover:shadow-md dark:hover:shadow-none flex items-center gap-4"
                                >
                                    <div className="relative w-20 h-20 rounded-[1.5rem] overflow-hidden flex-shrink-0 shadow-sm dark:shadow-none border border-slate-100 dark:border-white/[0.05]">
                                        {album.cover ? (
                                            <img src={album.cover} className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105" />
                                        ) : (
                                            <div className="w-full h-full bg-gradient-to-br from-indigo-400 to-purple-500" />
                                        )}
                                        <div className="absolute inset-0 bg-black/5 dark:bg-[#000000]/20 group-hover:bg-black/20 dark:group-hover:bg-[#000000]/40 transition-colors duration-300" />
                                        <button className="absolute inset-0 m-auto w-10 h-10 bg-white text-indigo-600 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 scale-90 group-hover:scale-100 transition-all duration-300 shadow-xl">
                                            <Play className="w-4 h-4 fill-current ml-1" />
                                        </button>
                                    </div>
                                    <div className="flex flex-col items-start gap-0.5 min-w-0 pr-2">
                                        <h3 className="font-extrabold text-[15px] sm:text-[16px] text-slate-800 dark:text-slate-200 line-clamp-1 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors text-left">{album.title}</h3>
                                        <p className="text-[12px] sm:text-[13px] font-bold text-slate-400 dark:text-slate-500 line-clamp-1">{album.type || 'Album'}</p>
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className="text-center py-8">
                            <p className="text-slate-500 dark:text-slate-400">No albums available.</p>
                        </div>
                    )}
                </div>}
            </div>
        </div>
    );
}

function formatDuration(seconds: number): string {
    if (!seconds) return '0:00';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function formatCompact(value: number): string {
    return new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}
