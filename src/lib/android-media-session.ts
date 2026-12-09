import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface AndroidMediaAction {
    action: 'play' | 'pause' | 'next' | 'previous' | 'seek' | string;
    position?: number;
}

interface AndroidMediaSessionPlugin {
    setMetadata(options: {
        title: string;
        artist: string;
        album: string;
        duration: number;
        artwork?: string;
    }): Promise<void>;
    setPlaybackState(options: {
        playing: boolean;
        position: number;
        duration: number;
    }): Promise<void>;
    addListener(eventName: 'mediaAction', listener: (event: AndroidMediaAction) => void): Promise<PluginListenerHandle>;
}

const nativeSession = registerPlugin<AndroidMediaSessionPlugin>('AndroidMediaSession');

export const isAndroidMediaSessionAvailable = (): boolean =>
    Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

export const androidMediaSession = nativeSession;

export async function resolveArtworkForNative(cover?: string): Promise<string | undefined> {
    if (!cover) return undefined;
    if (!cover.startsWith('blob:')) return cover;

    try {
        const response = await fetch(cover);
        if (!response.ok) return undefined;
        const blob = await response.blob();
        if (blob.size > 2 * 1024 * 1024) return undefined;
        return await new Promise<string | undefined>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : undefined);
            reader.onerror = () => resolve(undefined);
            reader.readAsDataURL(blob);
        });
    } catch {
        return undefined;
    }
}
