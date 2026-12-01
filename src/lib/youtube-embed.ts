export interface YouTubePlaybackUpdate {
    playing: boolean;
    currentTime: number;
    duration: number;
    ended: boolean;
    error?: number;
    autoplayBlocked?: boolean;
}

interface YouTubePlayerInstance {
    playVideo(): void;
    pauseVideo(): void;
    seekTo(seconds: number, allowSeekAhead: boolean): void;
    setVolume(volume: number): void;
    loadVideoById(videoId: string): void;
    getCurrentTime(): number;
    getDuration(): number;
    destroy(): void;
  }

interface YouTubeApi {
    Player: new (element: HTMLElement, options: Record<string, unknown>) => YouTubePlayerInstance;
    PlayerState: { ENDED: number; PLAYING: number; PAUSED: number; BUFFERING: number; CUED: number };
}

declare global {
    interface Window {
        YT?: YouTubeApi;
        onYouTubeIframeAPIReady?: () => void;
    }
}

let apiPromise: Promise<YouTubeApi> | null = null;

function loadApi(): Promise<YouTubeApi> {
    if (window.YT?.Player) return Promise.resolve(window.YT);
    if (apiPromise) return apiPromise;

    apiPromise = new Promise((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error('YouTube player could not be loaded')), 15000);
        const previousReady = window.onYouTubeIframeAPIReady;
        window.onYouTubeIframeAPIReady = () => {
            previousReady?.();
            window.clearTimeout(timeout);
            if (window.YT?.Player) resolve(window.YT);
            else reject(new Error('YouTube player API is unavailable'));
        };

        if (!document.querySelector('script[data-youtube-iframe-api]')) {
            const script = document.createElement('script');
            script.src = 'https://www.youtube.com/iframe_api';
            script.async = true;
            script.dataset.youtubeIframeApi = 'true';
            script.onerror = () => {
                window.clearTimeout(timeout);
                reject(new Error('YouTube player could not be loaded'));
            };
            document.head.appendChild(script);
        }
    });
    apiPromise.catch(() => { apiPromise = null; });
    return apiPromise;
}

class YouTubeEmbed {
    private player: YouTubePlayerInstance | null = null;
    private pendingVideoId: string | null = null;
    private update: (state: YouTubePlaybackUpdate) => void = () => {};
    private pollTimer: number | null = null;
    private playing = false;
    private activeVideoId: string | null = null;
    private playRequested = false;
    private generation = 0;
    private errorCode: number | null = null;
    private autoplayBlocked = false;

    async mount(element: HTMLElement, videoId: string, onUpdate: (state: YouTubePlaybackUpdate) => void): Promise<void> {
        this.destroy();
        this.update = onUpdate;
        this.pendingVideoId = videoId;
        this.activeVideoId = videoId;
        const generation = this.generation;
        const api = await loadApi();
        if (!element.isConnected || generation !== this.generation) return;
        const origin = /^https?:$/.test(window.location.protocol) ? window.location.origin : undefined;

        this.player = new api.Player(element, {
            width: '100%',
            height: '100%',
            videoId,
            playerVars: {
                autoplay: 1,
                controls: 1,
                playsinline: 1,
                rel: 0,
                enablejsapi: 1,
                ...(origin ? { origin } : {}),
            },
            events: {
                onReady: (event: { target: YouTubePlayerInstance }) => {
                    if (generation !== this.generation) return;
                    this.player = event.target;
                    this.player.setVolume(Math.round(audioEngineVolume()));
                    if (this.playRequested) this.player.playVideo();
                    if (this.pendingVideoId && this.pendingVideoId !== videoId) {
                        this.player.loadVideoById(this.pendingVideoId);
                    }
                    this.startPolling();
                },
                onStateChange: (event: { data: number }) => {
                    if (generation !== this.generation) return;
                    const state = api.PlayerState;
                    this.playing = event.data === state.PLAYING || event.data === state.BUFFERING;
                    if (event.data === state.PLAYING) {
                        this.errorCode = null;
                        this.autoplayBlocked = false;
                    }
                    this.emit(event.data === state.ENDED);
                },
                onError: (event: { data: number }) => {
                    if (generation !== this.generation) return;
                    this.playing = false;
                    this.errorCode = event.data;
                    this.emit(false);
                },
                onAutoplayBlocked: () => {
                    if (generation !== this.generation) return;
                    this.playing = false;
                    this.autoplayBlocked = true;
                    this.emit(false);
                },
            },
        });
    }

    load(videoId: string, force = false): void {
        if (!force && this.activeVideoId === videoId) return;
        this.activeVideoId = videoId;
        this.pendingVideoId = videoId;
        this.errorCode = null;
        this.autoplayBlocked = false;
        this.player?.loadVideoById(videoId);
    }

    play(): void {
        this.playRequested = true;
        this.player?.playVideo();
    }
    pause(): void {
        this.playRequested = false;
        this.errorCode = null;
        this.autoplayBlocked = false;
        this.player?.pauseVideo();
    }
    seek(seconds: number): void { this.player?.seekTo(seconds, true); }
    setVolume(volume: number): void { this.player?.setVolume(Math.round(volume * 100)); }
    isPlaying(): boolean { return this.playing; }

    destroy(): void {
        this.generation++;
        if (this.pollTimer !== null) window.clearInterval(this.pollTimer);
        this.pollTimer = null;
        this.player?.destroy();
        this.player = null;
        this.playing = false;
        this.activeVideoId = null;
        this.playRequested = false;
    }

    private startPolling(): void {
        if (this.pollTimer !== null) window.clearInterval(this.pollTimer);
        this.pollTimer = window.setInterval(() => this.emit(false), 500);
    }

    private emit(ended: boolean): void {
        const currentTime = this.player?.getCurrentTime() || 0;
        const duration = this.player?.getDuration() || 0;
        this.update({
            playing: this.playing,
            currentTime,
            duration,
            ended,
            ...(this.errorCode !== null ? { error: this.errorCode } : {}),
            ...(this.autoplayBlocked ? { autoplayBlocked: true } : {}),
        });
    }
}

function audioEngineVolume(): number {
    const raw = localStorage.getItem('barashka-volume');
    if (raw === null) return 70;
    const stored = Number(raw);
    return Number.isFinite(stored) ? Math.max(0, Math.min(1, stored)) * 100 : 70;
}

export const youtubeEmbed = new YouTubeEmbed();
