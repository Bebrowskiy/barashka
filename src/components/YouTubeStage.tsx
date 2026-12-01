import { useEffect, useRef, useState } from 'react';
import { ExternalLink, LoaderCircle, Youtube } from 'lucide-react';
import type { Track } from '../types';
import { audioEngine } from '../lib/audio-engine';
import { youtubeEmbed } from '../lib/youtube-embed';

export default function YouTubeStage({ track }: { track: Track }) {
    const mountRef = useRef<HTMLDivElement>(null);
    const [status, setStatus] = useState<'loading' | 'ready' | 'error' | 'blocked'>('loading');
    const [errorCode, setErrorCode] = useState<number | null>(null);
    const videoId = track.id.replace(/^y:/, '');
    const initialVideoIdRef = useRef(videoId);

    useEffect(() => {
        const element = mountRef.current;
        if (!element) return;
        let active = true;
        youtubeEmbed.mount(element, initialVideoIdRef.current, update => {
            if (!active) return;
            if (update.error) setErrorCode(update.error);
            setStatus(update.error ? 'error' : update.autoplayBlocked ? 'blocked' : 'ready');
            audioEngine.handleYouTubeUpdate(update);
        }).catch(() => {
            if (active) setStatus('error');
        });

        return () => {
            active = false;
            youtubeEmbed.destroy();
        };
    }, []);

    useEffect(() => {
        setStatus('loading');
        setErrorCode(null);
        youtubeEmbed.load(videoId);
    }, [videoId]);

    const getErrorMessage = () => {
        switch (errorCode) {
            case 2: return 'This YouTube video ID is invalid.';
            case 5: return 'YouTube’s video player reported a playback error.';
            case 100: return 'This video was removed or made private.';
            case 101:
            case 150: return 'The video owner has disabled playback inside other apps.';
            case 153: return 'YouTube could not verify this app’s identity. Try opening the video in your browser.';
            default: return 'YouTube could not load this video.';
        }
    };

    return (
        <section className="w-[min(100%,540px)] mx-auto rounded-[1.75rem] overflow-hidden border border-white/10 bg-[#111116]/90 shadow-[0_24px_90px_-30px_rgba(99,102,241,0.45)]">
            <div className="flex items-center justify-between px-4 py-2.5 bg-white/[0.035]">
                <div className="flex items-center gap-2 min-w-0">
                    <Youtube className="w-4 h-4 text-red-400 flex-shrink-0" />
                    <span className="text-[10px] font-black uppercase tracking-[0.2em] text-white/55">YouTube stage</span>
                    <span className="w-1 h-1 rounded-full bg-white/20" />
                    <span className="text-xs font-semibold text-white/75 truncate">{track.title}</span>
                </div>
                {status === 'loading' && <LoaderCircle className="w-4 h-4 text-white/50 animate-spin flex-shrink-0" />}
            </div>
            <div className="relative w-full aspect-video min-h-[200px] bg-black">
                <div ref={mountRef} className="absolute inset-0" />
            </div>
            {status === 'blocked' && (
                <div className="px-4 py-2 text-xs text-white/60">Autoplay was blocked. Press play in the YouTube player to start listening.</div>
            )}
            {status === 'error' && (
                <div className="flex items-center justify-between gap-3 px-4 py-3 text-xs text-white/65">
                    <span>{getErrorMessage()}</span>
                    <a href={`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-bold text-white hover:text-red-300">
                        Open on YouTube <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                </div>
            )}
        </section>
    );
}
