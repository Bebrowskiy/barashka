import { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, ArrowLeft, Check, CheckCircle2, ChevronDown, FileText, Loader2, Music2, Search, Sparkles, Undo2, Upload, X } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { useI18n } from '../lib/i18n';
import { db } from '../lib/db';
import { youtubeAPI } from '../lib/youtube-api';
import { parseTrackImport, rankTrackMatches, type ImportedTrackQuery, type TrackMatchCandidate } from '../lib/track-import';
import type { Playlist } from '../types';

type Phase = 'setup' | 'searching' | 'review' | 'saving' | 'done';
type RowState = ImportedTrackQuery & { candidates: TrackMatchCandidate[]; selectedId?: string; include: boolean; status: 'pending' | 'matched' | 'not-found' | 'error' };

const copy = {
    en: {
        title: 'Bring your music with you', subtitle: 'Import a track list, find the closest YouTube versions, then review everything before creating a playlist.',
        choose: 'Choose export file', formats: 'TXT, CSV or TSV · artist — title', playlist: 'Playlist name', search: 'Find matches on YouTube', searching: 'Searching YouTube…',
        progress: 'tracks checked', stop: 'Stop search', back: 'Back', review: 'Review matches', matched: 'Ready to add', reviewNeeded: 'Needs review', missing: 'Not found', all: 'All tracks',
        included: 'selected', add: 'Create playlist', saving: 'Creating playlist…', cancel: 'Cancel', done: 'Playlist created', undo: 'Undo import', close: 'Close',
        chooseFile: 'Choose a TXT, CSV or TSV export first.', empty: 'No track lines found. Expected lines like “Artist — Track title”.', fileError: 'Could not read this file.',
        uncertain: 'Review match', noMatch: 'No good match found', manual: 'Choose a YouTube result…', notAdd: 'Skip this track', confidence: 'match', duplicates: 'duplicate lines grouped',
        undoDone: 'Import removed', undoFailed: 'Could not undo the import.', noSelected: 'Select at least one matched track.', fileName: 'No file selected',
        autoHint: 'Strong matches are preselected. Check uncertain versions before adding.', source: 'Original request', result: 'YouTube result',
    },
    ru: {
        title: 'Перенесите музыку с собой', subtitle: 'Импортируйте список треков, найдите подходящие версии на YouTube и проверьте всё перед созданием плейлиста.',
        choose: 'Выбрать файл экспорта', formats: 'TXT, CSV или TSV · исполнитель — трек', playlist: 'Название плейлиста', search: 'Найти совпадения на YouTube', searching: 'Ищем на YouTube…',
        progress: 'треков проверено', stop: 'Остановить поиск', back: 'Назад', review: 'Проверка совпадений', matched: 'Готовы к добавлению', reviewNeeded: 'Нужна проверка', missing: 'Не найдены', all: 'Все треки',
        included: 'выбрано', add: 'Создать плейлист', saving: 'Создаём плейлист…', cancel: 'Отмена', done: 'Плейлист создан', undo: 'Отменить импорт', close: 'Закрыть',
        chooseFile: 'Сначала выберите TXT, CSV или TSV файл.', empty: 'Не найдено строк с треками. Ожидается формат «Исполнитель — Название».', fileError: 'Не удалось прочитать файл.',
        uncertain: 'Проверьте совпадение', noMatch: 'Подходящего совпадения нет', manual: 'Выберите версию с YouTube…', notAdd: 'Пропустить трек', confidence: 'совпадение', duplicates: 'повторяющиеся строки объединены',
        undoDone: 'Импорт отменён', undoFailed: 'Не удалось отменить импорт.', noSelected: 'Выберите хотя бы один найденный трек.', fileName: 'Файл не выбран',
        autoHint: 'Надёжные совпадения отмечены заранее. Проверьте сомнительные версии перед добавлением.', source: 'В вашем списке', result: 'Версия на YouTube',
    },
};

export default function ImportTracksModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
    const { lang } = useI18n();
    const { openPlaylist, refreshPlaylists, deletePlaylist } = usePlayer();
    const t = copy[lang];
    const inputRef = useRef<HTMLInputElement>(null);
    const abortRef = useRef<AbortController | null>(null);
    const searchRunRef = useRef(0);
    const [fileName, setFileName] = useState('');
    const [playlistName, setPlaylistName] = useState('');
    const [rows, setRows] = useState<RowState[]>([]);
    const [phase, setPhase] = useState<Phase>('setup');
    const [completed, setCompleted] = useState(0);
    const [error, setError] = useState('');
    const [filter, setFilter] = useState<'all' | 'matched' | 'review' | 'missing'>('all');
    const [createdPlaylist, setCreatedPlaylist] = useState<Playlist | null>(null);
    const [undoing, setUndoing] = useState(false);

    const totals = useMemo(() => ({
        ready: rows.filter(row => row.include && row.selectedId).length,
        matched: rows.filter(row => row.status === 'matched').length,
        review: rows.filter(row => row.status === 'matched' && !row.include).length,
        missing: rows.filter(row => row.status === 'not-found' || row.status === 'error').length,
        duplicates: rows.reduce((sum, row) => sum + row.occurrences - 1, 0),
    }), [rows]);

    const reset = () => {
        searchRunRef.current++;
        abortRef.current?.abort();
        abortRef.current = null;
        setFileName(''); setPlaylistName(''); setRows([]); setPhase('setup'); setCompleted(0); setError(''); setFilter('all'); setCreatedPlaylist(null);
    };

    const close = () => { if (phase !== 'saving') { reset(); onClose(); } };

    const readFile = async (file?: File) => {
        if (!file) return;
        setError('');
        try {
            const parsed = parseTrackImport(await file.text(), file.name);
            if (parsed.length === 0) { setError(t.empty); return; }
            setFileName(file.name);
            setPlaylistName(file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'Imported tracks');
            setRows(parsed.map(item => ({ ...item, candidates: [], include: false, status: 'pending' })));
            setCompleted(0);
        } catch { setError(t.fileError); }
    };

    const searchMatches = async () => {
        if (!rows.length) { setError(t.chooseFile); return; }
        setPhase('searching'); setError(''); setCompleted(0);
        const controller = new AbortController(); abortRef.current = controller;
        const searchRun = ++searchRunRef.current;
        const pending = rows.map((row, index) => ({ row, index })).filter(({ row }) => row.status === 'pending' || row.status === 'error' || row.status === 'not-found');
        let cursor = 0;
        let finished = 0;
        const worker = async () => {
            while (!controller.signal.aborted) {
                const taskIndex = cursor++;
                if (taskIndex >= pending.length) return;
                const { row, index } = pending[taskIndex];
                try {
                    const query = [row.artist, row.title].filter(Boolean).join(' ');
                    const first = await youtubeAPI.searchTracks(query, { limit: 12, signal: controller.signal, strict: true });
                    let candidates = rankTrackMatches(row, first.items);
                    if ((candidates[0]?.score || 0) < 0.48 && row.artist) {
                        const titleOnly = await youtubeAPI.searchTracks(row.title, { limit: 10, signal: controller.signal, strict: true });
                        candidates = rankTrackMatches(row, [...first.items, ...titleOnly.items]);
                    }
                    const top = candidates[0];
                    const confident = Boolean(top && top.score >= 0.78 && (!candidates[1] || top.score - candidates[1].score >= 0.055));
                    setRows(current => current.map((item, itemIndex) => itemIndex === index
                        ? { ...item, candidates, status: candidates.length ? 'matched' : 'not-found', selectedId: top?.track.id, include: confident }
                        : item));
                } catch {
                    if (!controller.signal.aborted) setRows(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, status: 'error' } : item));
                } finally {
                    finished++;
                    setCompleted(finished);
                }
            }
        };
        await Promise.all(Array.from({ length: Math.min(3, pending.length) }, () => worker()));
        abortRef.current = null;
        if (searchRun === searchRunRef.current) setPhase('review');
    };

    const stopSearch = () => { abortRef.current?.abort(); };

    const updateRow = (id: string, updates: Partial<RowState>) => setRows(current => current.map(row => row.id === id ? { ...row, ...updates } : row));

    const createPlaylist = async () => {
        const selectedTracks = rows.filter(row => row.include && row.selectedId).map(row => row.candidates.find(candidate => candidate.track.id === row.selectedId)?.track).filter((track): track is NonNullable<typeof track> => Boolean(track));
        if (!selectedTracks.length) { setError(t.noSelected); return; }
        setPhase('saving'); setError('');
        try {
            const playlist = await db.createPlaylist({
                title: playlistName.trim() || 'Imported tracks',
                creator: 'Barashka',
                description: `Imported from ${fileName} · matched on YouTube`,
                cover: selectedTracks.find(track => track.cover)?.cover,
                tracks: selectedTracks,
            });
            await refreshPlaylists();
            openPlaylist(playlist);
            setCreatedPlaylist(playlist);
            setPhase('done');
        } catch (saveError) {
            console.error('Playlist import failed:', saveError);
            setError(t.fileError); setPhase('review');
        }
    };

    const undoImport = async () => {
        if (!createdPlaylist) return;
        setUndoing(true);
        try {
            await deletePlaylist(createdPlaylist.id);
            setCreatedPlaylist(null);
            close();
        } catch (undoError) {
            console.error('Could not undo playlist import:', undoError);
            setError(t.undoFailed);
        } finally { setUndoing(false); }
    };

    const visibleRows = rows.filter(row => filter === 'all'
        || (filter === 'matched' && row.include && row.selectedId)
        || (filter === 'review' && row.status === 'matched' && (!row.include || !row.selectedId))
        || (filter === 'missing' && (row.status === 'not-found' || row.status === 'error')));

    return (
        <AnimatePresence>
            {isOpen && <motion.div className="fixed inset-0 z-[260] flex items-center justify-center bg-slate-950/65 p-0 backdrop-blur-md sm:p-5" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={event => { if (event.target === event.currentTarget && phase !== 'saving') close(); }}>
                <motion.section role="dialog" aria-modal="true" aria-labelledby="track-import-title" className="flex h-full max-h-[900px] w-full max-w-5xl flex-col overflow-hidden bg-white shadow-2xl dark:bg-[#11131c] sm:rounded-[2rem] sm:border sm:border-white/10" initial={{ opacity: 0, y: 18, scale: .985 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 14, scale: .985 }}>
                    <header className="relative shrink-0 overflow-hidden border-b border-slate-200/70 px-5 py-5 dark:border-white/[.07] sm:px-8 sm:py-6">
                        <div className="pointer-events-none absolute -right-20 -top-32 h-72 w-72 rounded-full bg-indigo-500/15 blur-3xl" />
                        <div className="relative flex items-start justify-between gap-4">
                            <div className="flex items-start gap-4">
                                <div className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-indigo-500/10 text-indigo-500 sm:flex"><Music2 className="h-6 w-6" /></div>
                                <div><p className="mb-1 flex items-center gap-2 text-[11px] font-black uppercase tracking-[.17em] text-indigo-500"><Sparkles className="h-3.5 w-3.5" /> YouTube library import</p><h2 id="track-import-title" className="text-xl font-black tracking-tight text-slate-900 dark:text-white sm:text-2xl">{phase === 'done' ? t.done : t.title}</h2><p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-500 dark:text-slate-400">{t.subtitle}</p></div>
                            </div>
                            {phase !== 'saving' && <button aria-label={t.close} onClick={close} className="rounded-full p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-white/10 dark:hover:text-white"><X className="h-5 w-5" /></button>}
                        </div>
                        {rows.length > 0 && phase !== 'done' && <div className="mt-5 flex flex-wrap items-center gap-2 text-xs font-bold">
                            <span className="rounded-full bg-slate-100 px-3 py-1.5 text-slate-600 dark:bg-white/[.06] dark:text-slate-300">{rows.length} {t.progress.replace('checked', '').replace('проверено', '').trim()}</span>
                            {totals.duplicates > 0 && <span className="rounded-full bg-amber-50 px-3 py-1.5 text-amber-700 dark:bg-amber-400/10 dark:text-amber-300">{totals.duplicates} {t.duplicates}</span>}
                            {phase === 'searching' && <span className="ml-auto flex items-center gap-2 text-indigo-500"><Loader2 className="h-4 w-4 animate-spin" />{completed}/{pendingSafe(rows)} {t.progress}</span>}
                        </div>}
                    </header>

                    {phase === 'setup' && <main className="flex-1 overflow-y-auto p-5 sm:p-8">
                        <button onClick={() => inputRef.current?.click()} className="group flex w-full flex-col items-center justify-center rounded-[1.75rem] border-2 border-dashed border-slate-200 bg-slate-50/70 px-5 py-10 text-center transition hover:border-indigo-400 hover:bg-indigo-50/50 dark:border-white/10 dark:bg-white/[.025] dark:hover:border-indigo-400/60 dark:hover:bg-indigo-500/[.06] sm:py-14">
                            <span className="mb-4 flex h-16 w-16 items-center justify-center rounded-[1.35rem] bg-white text-indigo-500 shadow-sm transition group-hover:-translate-y-1 dark:bg-white/[.08]"><Upload className="h-7 w-7" /></span>
                            <span className="text-base font-extrabold text-slate-800 dark:text-white">{fileName || t.choose}</span><span className="mt-2 text-sm text-slate-500">{t.formats}</span>
                            <input ref={inputRef} type="file" accept=".txt,.csv,.tsv,text/plain,text/csv,text/tab-separated-values" className="hidden" onChange={event => { void readFile(event.target.files?.[0]); event.currentTarget.value = ''; }} />
                        </button>
                        <label className="mt-6 block"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wider text-slate-500">{t.playlist}</span><input value={playlistName} onChange={event => setPlaylistName(event.target.value)} placeholder="My tracks" className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3.5 font-bold text-slate-900 outline-none transition focus:border-indigo-400 focus:ring-4 focus:ring-indigo-500/10 dark:border-white/10 dark:bg-white/[.04] dark:text-white" /></label>
                        {rows.length > 0 && <div className="mt-5 flex items-center gap-3 rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:bg-emerald-400/10 dark:text-emerald-200"><FileText className="h-5 w-5 shrink-0" /><span><b>{rows.length}</b> {t.progress.replace('checked', '').replace('проверено', '').trim()} {fileName && <span className="opacity-70">· {fileName}</span>}</span><CheckCircle2 className="ml-auto h-5 w-5 shrink-0" /></div>}
                    </main>}

                    {phase === 'searching' && <main className="flex-1 overflow-y-auto p-5 sm:p-8"><div className="mx-auto max-w-xl py-10 text-center"><div className="relative mx-auto mb-7 flex h-24 w-24 items-center justify-center rounded-[2rem] bg-indigo-500/10 text-indigo-500"><Search className="h-10 w-10" /><span className="absolute -right-1 -top-1 flex h-8 w-8 items-center justify-center rounded-full bg-indigo-500 text-white"><Loader2 className="h-4 w-4 animate-spin" /></span></div><h3 className="text-xl font-black text-slate-900 dark:text-white">{t.searching}</h3><p className="mt-2 text-sm text-slate-500">{completed} / {rows.length} · {fileName}</p><div className="mt-7 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10"><div className="h-full rounded-full bg-indigo-500 transition-all" style={{ width: `${rows.length ? completed / rows.length * 100 : 0}%` }} /></div><button onClick={stopSearch} className="mt-7 rounded-full bg-slate-100 px-5 py-2.5 text-sm font-bold text-slate-600 transition hover:bg-slate-200 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/15">{t.stop}</button></div></main>}

                    {phase === 'review' && <main className="flex min-h-0 flex-1 flex-col">
                        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-100 px-5 py-4 dark:border-white/[.06] sm:px-8"><p className="mr-auto flex items-center gap-2 text-xs font-semibold text-slate-500"><CheckCircle2 className="h-4 w-4 text-emerald-500" />{t.autoHint}</p>{(['all', 'matched', 'review', 'missing'] as const).map(key => <button key={key} onClick={() => setFilter(key)} className={`rounded-full px-3 py-2 text-xs font-extrabold transition ${filter === key ? 'bg-indigo-500 text-white shadow-md shadow-indigo-500/20' : 'bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-white/[.06] dark:text-slate-300 dark:hover:bg-white/10'}`}>{t[key === 'matched' ? 'matched' : key === 'review' ? 'reviewNeeded' : key === 'missing' ? 'missing' : 'all']} <span className="opacity-70">{key === 'all' ? rows.length : key === 'matched' ? totals.ready : key === 'review' ? totals.review : totals.missing}</span></button>)}</div>
                        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 sm:px-8 sm:py-5">
                            {visibleRows.length === 0 ? <div className="py-16 text-center text-sm font-semibold text-slate-500">{t.missing}</div> : <div className="space-y-2.5">{visibleRows.map(row => {
                                const selected = row.candidates.find(candidate => candidate.track.id === row.selectedId);
                                const score = selected?.score || 0;
                                return <article key={row.id} className={`rounded-2xl border p-3 transition sm:p-4 ${row.include ? 'border-indigo-200 bg-indigo-50/45 dark:border-indigo-400/20 dark:bg-indigo-500/[.06]' : 'border-slate-200/80 bg-white dark:border-white/[.07] dark:bg-white/[.02]'}`}>
                                    <div className="flex items-start gap-3"><button aria-label={row.include ? t.notAdd : t.add} disabled={!row.selectedId} onClick={() => updateRow(row.id, { include: !row.include })} className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${row.include ? 'border-indigo-500 bg-indigo-500 text-white' : 'border-slate-300 text-transparent dark:border-white/20'} disabled:opacity-30`}>{row.include && <Check className="h-3.5 w-3.5" />}</button>
                                        <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="min-w-0 truncate text-sm font-extrabold text-slate-800 dark:text-slate-100">{row.title}</span>{row.artist && <span className="min-w-0 truncate text-xs font-semibold text-slate-500">{row.artist}</span>}{row.occurrences > 1 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-black text-amber-700 dark:bg-amber-400/10 dark:text-amber-300">×{row.occurrences}</span>}</div>
                                            {selected ? <div className="mt-2 flex min-w-0 items-center gap-2.5"><img src={selected.track.cover} alt="" className="h-9 w-9 shrink-0 rounded-lg bg-slate-200 object-cover dark:bg-white/10" /><div className="min-w-0 flex-1"><p className="truncate text-xs font-bold text-slate-700 dark:text-slate-200">{selected.track.title}</p><p className="truncate text-[11px] text-slate-500">{selected.track.artist || 'YouTube'}</p></div><span className={`hidden shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[10px] font-black sm:flex ${score >= .78 ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-300' : 'bg-amber-100 text-amber-700 dark:bg-amber-400/10 dark:text-amber-300'}`}><Sparkles className="h-3 w-3" />{Math.round(score * 100)}% {t.confidence}</span></div> : <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-300"><AlertCircle className="h-3.5 w-3.5" />{row.status === 'pending' ? t.searching : row.status === 'error' ? t.noMatch : t.noMatch}</p>}
                                        </div>
                                        <div className="relative shrink-0">{row.candidates.length > 0 && <label className="flex max-w-[190px] items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-bold text-slate-600 dark:border-white/10 dark:bg-[#191b25] dark:text-slate-200 sm:max-w-[220px]"><span className="sr-only">{t.result}</span><select value={row.selectedId || ''} onChange={event => { const candidate = row.candidates.find(item => item.track.id === event.target.value); updateRow(row.id, { selectedId: candidate?.track.id, include: Boolean(candidate && candidate.score >= .58) }); }} className="w-full min-w-0 cursor-pointer appearance-none bg-transparent pr-4 outline-none"><option value="">{t.manual}</option>{row.candidates.map(candidate => <option key={candidate.track.id} value={candidate.track.id}>{Math.round(candidate.score * 100)}% · {candidate.track.title}</option>)}</select><ChevronDown className="pointer-events-none -ml-4 h-3.5 w-3.5" /></label>}</div>
                                    </div>
                                </article>;
                            })}</div>}
                        </div>
                        <div className="flex shrink-0 flex-col gap-3 border-t border-slate-200/70 px-5 py-4 dark:border-white/[.07] sm:flex-row sm:items-center sm:px-8"><div className="mr-auto text-sm font-bold text-slate-500"><span className="text-slate-900 dark:text-white">{totals.ready}</span> {t.included} · {totals.missing} {t.missing.toLocaleLowerCase()}</div><label className="sr-only" htmlFor="import-playlist-name">{t.playlist}</label><input id="import-playlist-name" value={playlistName} onChange={event => setPlaylistName(event.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-bold outline-none focus:border-indigo-400 dark:border-white/10 dark:bg-white/[.04] dark:text-white sm:w-52" /><button onClick={() => setPhase('setup')} className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 py-2.5 text-sm font-bold text-slate-600 transition hover:bg-slate-200 dark:bg-white/[.07] dark:text-slate-200 dark:hover:bg-white/10"><ArrowLeft className="h-4 w-4" />{t.back}</button><button onClick={() => void createPlaylist()} disabled={!totals.ready} className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-extrabold text-white shadow-lg shadow-indigo-500/20 transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"><CheckCircle2 className="h-4 w-4" />{t.add} · {totals.ready}</button></div>
                    </main>}

                    {phase === 'saving' && <main className="flex flex-1 items-center justify-center"><div className="text-center"><Loader2 className="mx-auto h-10 w-10 animate-spin text-indigo-500" /><p className="mt-4 font-bold text-slate-700 dark:text-white">{t.saving}</p></div></main>}
                    {phase === 'done' && <main className="flex flex-1 flex-col items-center justify-center px-6 text-center"><span className="mb-5 flex h-20 w-20 items-center justify-center rounded-[1.75rem] bg-emerald-500/10 text-emerald-500"><CheckCircle2 className="h-10 w-10" /></span><h3 className="text-2xl font-black text-slate-900 dark:text-white">{createdPlaylist?.title}</h3><p className="mt-2 text-sm text-slate-500">{createdPlaylist?.tracks?.length} {t.included}</p><div className="mt-8 flex flex-wrap justify-center gap-3"><button onClick={() => void undoImport()} disabled={undoing} className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-5 py-3 text-sm font-bold text-slate-600 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-60 dark:bg-white/[.07] dark:text-slate-200 dark:hover:bg-rose-500/10 dark:hover:text-rose-300">{undoing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Undo2 className="h-4 w-4" />}{t.undo}</button><button onClick={close} className="rounded-full bg-indigo-500 px-6 py-3 text-sm font-extrabold text-white transition hover:bg-indigo-400">{t.close}</button></div></main>}

                    {error && <div role="alert" className="mx-5 mb-4 flex shrink-0 items-center gap-2 rounded-xl bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700 dark:bg-rose-500/10 dark:text-rose-300 sm:mx-8"><AlertCircle className="h-4 w-4 shrink-0" />{error}</div>}
                    {phase === 'setup' && <footer className="flex shrink-0 flex-col-reverse gap-3 border-t border-slate-200/70 px-5 py-4 dark:border-white/[.07] sm:flex-row sm:justify-end sm:px-8"><button onClick={close} className="rounded-xl bg-slate-100 px-5 py-3 text-sm font-bold text-slate-600 transition hover:bg-slate-200 dark:bg-white/[.07] dark:text-slate-200 dark:hover:bg-white/10">{t.cancel}</button><button onClick={() => void searchMatches()} disabled={!rows.length || !playlistName.trim()} className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-500 px-6 py-3 text-sm font-extrabold text-white shadow-lg shadow-indigo-500/20 transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"><Search className="h-4 w-4" />{t.search}</button></footer>}
                </motion.section>
            </motion.div>}
        </AnimatePresence>
    );
}

function pendingSafe(rows: RowState[]) { return rows.length; }
