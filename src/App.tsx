import { useState, useCallback, useEffect, Suspense, lazy } from 'react';
import Sidebar from './components/Sidebar';
import Player from './components/Player';
import MainView from './components/MainView';
import { usePlayer } from './context/PlayerContext';
import { AnimatePresence, motion } from 'motion/react';
import { useKeyboardShortcuts } from './lib/keyboard-shortcuts';
import { audioEngine } from './lib/audio-engine';

const RightSidebar = lazy(() => import('./components/RightSidebar'));
const ArtistView = lazy(() => import('./components/ArtistView'));
const LibraryView = lazy(() => import('./components/LibraryView'));
const PlaylistView = lazy(() => import('./components/PlaylistView'));
const SettingsView = lazy(() => import('./components/SettingsView'));
const CreatePlaylistModal = lazy(() => import('./components/CreatePlaylistModal'));
const AboutModal = lazy(() => import('./components/AboutModal'));
const AudioPanel = lazy(() => import('./components/AudioPanel'));
const FullscreenPlayer = lazy(() => import('./components/FullscreenPlayer'));
const SyncModal = lazy(() => import('./components/SyncModal'));
const HistoryView = lazy(() => import('./components/HistoryView'));
const ProfileView = lazy(() => import('./components/ProfileView'));
const ProfileEditModal = lazy(() => import('./components/ProfileEditModal'));
const LocalFilesView = lazy(() => import('./components/LocalFilesView'));
const ShortcutsModal = lazy(() => import('./components/ShortcutsModal'));

function ViewLoader() {
  return (
    <div className="flex-1 flex items-center justify-center">
      <div className="w-6 h-6 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
    </div>
  );
}

export default function App() {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isSyncOpen, setIsSyncOpen] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [isProfileEditOpen, setIsProfileEditOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [profileRefreshKey, setProfileRefreshKey] = useState(0);
  const {
    activeView, toastMessage,
    isAudioPanelOpen, setIsAudioPanelOpen,
    isFullscreen, setIsFullscreen,
    isQueueOpen, setIsQueueOpen,
    togglePlay,
  } = usePlayer();

  // Auto-detect sync import from URL hash
  useEffect(() => {
    const hash = window.location.hash;
    if (hash.startsWith('#sync=')) {
      setIsSyncOpen(true);
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, []);

  useEffect(() => {
    const openYouTubeStage = () => setIsFullscreen(true);
    window.addEventListener('barashka:youtube-stage-open', openYouTubeStage);
    return () => window.removeEventListener('barashka:youtube-stage-open', openYouTubeStage);
  }, [setIsFullscreen]);

  const handleTogglePlay = useCallback(() => togglePlay(), [togglePlay]);
  const handlePlayNext = useCallback(() => audioEngine.playNext(), []);
  const handlePlayPrev = useCallback(() => audioEngine.playPrev(), []);
  const handleToggleShuffle = useCallback(() => audioEngine.toggleShuffle(), []);
  const handleToggleRepeat = useCallback(() => audioEngine.toggleRepeat(), []);
  const handleSetVolume = useCallback((v: number) => audioEngine.setVolume(v), []);
  const handleSeekRelative = useCallback((s: number) => {
    if (s >= 0) audioEngine.seekForward(s);
    else audioEngine.seekBackward(Math.abs(s));
  }, []);
  const handleToggleMute = useCallback(() => audioEngine.toggleMute(), []);
  const handleToggleFullscreen = useCallback(() => setIsFullscreen(!isFullscreen), [isFullscreen, setIsFullscreen]);
  const handleToggleQueue = useCallback(() => setIsQueueOpen(!isQueueOpen), [isQueueOpen, setIsQueueOpen]);
  const handleToggleLyrics = useCallback(() => {
    if (!isFullscreen) setIsFullscreen(true);
  }, [isFullscreen, setIsFullscreen]);
  const handleShowShortcuts = useCallback(() => setIsShortcutsOpen(true), []);

  useKeyboardShortcuts({
    togglePlay: handleTogglePlay,
    playNext: handlePlayNext,
    playPrev: handlePlayPrev,
    toggleShuffle: handleToggleShuffle,
    toggleRepeat: handleToggleRepeat,
    setVolume: handleSetVolume,
    seekRelative: handleSeekRelative,
    toggleMute: handleToggleMute,
    toggleFullscreen: handleToggleFullscreen,
    toggleQueue: handleToggleQueue,
    toggleLyrics: handleToggleLyrics,
    showShortcuts: handleShowShortcuts,
  });

  return (
    <div className="app-root flex h-[100dvh] w-full min-w-0 min-h-0 bg-[#F2F4F8] dark:bg-[#11100E] text-slate-800 dark:text-[#F2EFE9] p-1.5 sm:p-3 xl:p-4 gap-1.5 sm:gap-3 xl:gap-4 overflow-hidden font-sans selection:bg-indigo-200 dark:selection:bg-[#DFA356]/30">

      {/* Mobile Overlay */}
      {isMobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 bg-slate-950/55 backdrop-blur-sm z-[60] transition-opacity"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar Responsive Container */}
      <div className={`fixed inset-y-2 left-2 z-[70] transform ${isMobileMenuOpen ? 'translate-x-0' : '-translate-x-[120%]'} lg:translate-x-0 transition-transform duration-300 ease-in-out lg:static lg:inset-auto lg:flex h-[calc(100dvh-1rem)] lg:h-full`}>
        <Sidebar onClose={() => setIsMobileMenuOpen(false)} onOpenProfile={() => setShowProfile(true)} />
      </div>

      <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col">
        <Suspense fallback={<ViewLoader />}>
          {showHistory ? (
            <HistoryView onBack={() => setShowHistory(false)} />
          ) : showProfile ? (
            <ProfileView onBack={() => setShowProfile(false)} onEditProfile={() => setIsProfileEditOpen(true)} refreshKey={profileRefreshKey} />
          ) : activeView === 'home' ? (
            <MainView onMenuClick={() => setIsMobileMenuOpen(true)} onOpenHistory={() => setShowHistory(true)} />
          ) : activeView === 'library' ? (
            <LibraryView onMenuClick={() => setIsMobileMenuOpen(true)} />
          ) : activeView === 'playlist' ? (
            <PlaylistView onMenuClick={() => setIsMobileMenuOpen(true)} />
          ) : activeView === 'settings' ? (
            <SettingsView onMenuClick={() => setIsMobileMenuOpen(true)} onSyncOpen={() => setIsSyncOpen(true)} onOpenProfile={() => setShowProfile(true)} />
          ) : activeView === 'local' ? (
            <LocalFilesView onMenuClick={() => setIsMobileMenuOpen(true)} />
          ) : (
            <ArtistView onMenuClick={() => setIsMobileMenuOpen(true)} />
          )}
        </Suspense>
        <Player />
      </div>
      <div className="hidden 2xl:flex h-full">
        <Suspense fallback={null}>
          <RightSidebar />
        </Suspense>
      </div>

      <Suspense fallback={null}>
        <CreatePlaylistModal />
        <AboutModal />
        <AudioPanel isOpen={isAudioPanelOpen} onClose={() => setIsAudioPanelOpen(false)} />
        <FullscreenPlayer />
        <SyncModal isOpen={isSyncOpen} onClose={() => setIsSyncOpen(false)} />
        <ProfileEditModal isOpen={isProfileEditOpen} onClose={() => setIsProfileEditOpen(false)} onSaved={() => setProfileRefreshKey(k => k + 1)} />
      </Suspense>

      {/* Global Toast */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            initial={{ opacity: 0, y: 50, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 50, scale: 0.9 }}
            className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] sm:bottom-32 left-1/2 -translate-x-1/2 max-w-[calc(100vw-1.5rem)] break-words text-center bg-slate-900 text-white px-5 sm:px-6 py-3 rounded-full shadow-2xl font-bold z-[100] border border-slate-700/50"
          >
            {toastMessage}
          </motion.div>
        )}
      </AnimatePresence>

      <Suspense fallback={null}>
        <ShortcutsModal isOpen={isShortcutsOpen} onClose={() => setIsShortcutsOpen(false)} />
      </Suspense>
    </div>
  );
}
