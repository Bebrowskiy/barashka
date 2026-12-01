export const REPEAT_MODE = {
    OFF: 0,
    ONE: 1,
    ALL: 2,
} as const;

export type RepeatMode = typeof REPEAT_MODE[keyof typeof REPEAT_MODE];

export const MUSIC_PROVIDERS = {
    YOUTUBE: 'youtube',
    JAMENDO: 'jamendo',
    INTERNET_ARCHIVE: 'internet_archive',
    AUDIUS: 'audius',
} as const;

export type MusicProvider = typeof MUSIC_PROVIDERS[keyof typeof MUSIC_PROVIDERS];

export const QUALITY_PRESETS = {
    HIGH: 'HIGH',
    MEDIUM: 'MEDIUM',
    LOW: 'LOW',
    HI_RES_LOSSLESS: 'HI_RES_LOSSLESS',
    LOSSLESS: 'LOSSLESS',
    MP3_320: 'MP3_320',
} as const;

export type QualityPreset = typeof QUALITY_PRESETS[keyof typeof QUALITY_PRESETS];

export interface Track {
    id: string;
    title: string;
    duration: number;
    artists?: Artist[];
    artist?: string;
    album?: Album;
    cover?: string;
    artwork?: Record<string, string | undefined>;
    genre?: string;
    playCount?: number;
    repostCount?: number;
    source?: string;
    userHandle?: string;
    dominantColor?: string;
    createdAt?: string;
    viewCount?: number;
    uploadDate?: string;
    uploaderVerified?: boolean;
    isLive?: boolean;
    audioUrl?: string;
    remoteUrl?: string;
    isLocal?: boolean;
    file?: File;
    isTracker?: boolean;
    isUnavailable?: boolean;
    mixes?: Record<string, unknown>;
    trackNumber?: number;
    discNumber?: number;
    releaseDate?: string;
    copyright?: string;
    isrc?: string;
}

export interface Album {
    id: string;
    title: string;
    artist?: Artist | string;
    artistId?: string;
    cover?: string | number;
    videoCover?: string;
    releaseDate?: string;
    trackCount?: number;
    description?: string;
    tracks?: Track[];
    duration?: number;
    explicit?: boolean;
    type?: string;
    year?: number;
}

export interface Artist {
    id: string;
    name: string;
    avatar?: string | number;
    picture?: string | number;
    monthlyListeners?: string;
    verified?: boolean;
    bio?: string;
    handle?: string;
    coverPhoto?: string;
    followerCount?: number;
    trackCount?: number;
    location?: string;
    isVerified?: boolean;
}

export interface Playlist {
    id: string;
    title: string;
    creator?: string;
    description?: string;
    cover?: string;
    trackCount?: number;
    tracks?: Track[];
    isPublic?: boolean;
    createdAt?: string;
    duration?: number;
    isLoading?: boolean;
    nextPage?: string;
    loadError?: string;
}

export interface Mix {
    id: string;
    title: string;
    subtitle?: string;
    cover?: string;
    tracks?: Track[];
}

export interface LocalTrack {
    id: string;
    title: string;
    artist?: string;
    album?: string;
    cover?: string;
    duration: number;
    fileBlob: Blob;
    fileName: string;
    mimeType: string;
    addedAt: string;
    fileSize: number;
}

export interface SearchResult<T = Track> {
    items: T[];
    limit: number;
    offset: number;
    totalNumberOfItems: number;
}

export interface StreamUrl {
    url: string;
    manifest?: string;
}

export interface ReplayGainValues {
    trackReplayGain?: number;
    trackPeakAmplitude?: number;
    albumReplayGain?: number;
    albumPeakAmplitude?: number;
}
