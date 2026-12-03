import React, { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import type { IScannerControls } from '@zxing/browser';
import { AlertTriangle, Check, ChevronLeft, Download, FileUp, FolderSync, Camera, CameraOff, Copy, QrCode, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { createSyncFrames, decodeSyncFrames, decodeSyncInput, exportSyncData, formatDataSize, getDataSize, importSyncData, parseSyncFrame, type SyncData } from '../lib/sync';

type TransferStats = Awaited<ReturnType<typeof importSyncData>>;
type TransferTab = 'export' | 'import';

export default function SyncModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
    const { showToast, refreshLibrary } = usePlayer();
    const [tab, setTab] = useState<TransferTab>('export');
    const [data, setData] = useState<SyncData | null>(null);
    const [frames, setFrames] = useState<string[]>([]);
    const [frameIndex, setFrameIndex] = useState(0);
    const [qr, setQr] = useState('');
    const [input, setInput] = useState('');
    const [preview, setPreview] = useState<SyncData | null>(null);
    const [mode, setMode] = useState<'merge' | 'replace'>('merge');
    const [replaceConfirmed, setReplaceConfirmed] = useState(false);
    const [busy, setBusy] = useState(false);
    const [scanning, setScanning] = useState(false);
    const [received, setReceived] = useState(0);
    const [scanMessage, setScanMessage] = useState('');
    const [error, setError] = useState('');
    const [stats, setStats] = useState<TransferStats | null>(null);
    const [copied, setCopied] = useState(false);
    const videoRef = useRef<HTMLVideoElement>(null);
    const scannerRef = useRef<IScannerControls | null>(null);
    const framesRef = useRef<Map<number, string>>(new Map());

    const stopScanner = useCallback(() => {
        scannerRef.current?.stop();
        scannerRef.current = null;
        setScanning(false);
    }, []);

    const reset = useCallback(() => {
        stopScanner();
        setData(null); setFrames([]); setFrameIndex(0); setQr(''); setInput(''); setPreview(null);
        setBusy(false); setReceived(0); setScanMessage(''); setError(''); setStats(null); setReplaceConfirmed(false);
        framesRef.current.clear();
    }, [stopScanner]);

    useEffect(() => {
        if (!isOpen) { reset(); setTab('export'); }
        return () => { stopScanner(); };
    }, [isOpen, reset, stopScanner]);

    useEffect(() => {
        if (!isOpen || tab !== 'export' || frames.length < 2) return;
        const timer = window.setInterval(() => setFrameIndex(index => (index + 1) % frames.length), 1200);
        return () => window.clearInterval(timer);
    }, [frames.length, isOpen, tab]);

    useEffect(() => {
        let cancelled = false;
        const value = frames[frameIndex];
        if (!value) { setQr(''); return; }
        QRCode.toDataURL(value, { width: 360, margin: 2, errorCorrectionLevel: 'L', color: { dark: '#111827', light: '#ffffff' } })
            .then(url => { if (!cancelled) setQr(url); })
            .catch(() => { if (!cancelled) setError('Не удалось создать QR-код. Скачайте файл резервной копии.'); });
        return () => { cancelled = true; };
    }, [frameIndex, frames]);

    const makeExport = async () => {
        setBusy(true); setError('');
        try {
            const exported = await exportSyncData();
            const generatedFrames = await createSyncFrames(exported);
            setData(exported); setFrames(generatedFrames); setFrameIndex(0); setTab('export');
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : 'Не удалось подготовить синхронизацию.');
        } finally { setBusy(false); }
    };

    const acceptInput = async (value: string) => {
        setInput(value); setError(''); setPreview(null);
        const lines = value.split(/[\r\n\s]+/).filter(Boolean);
        const qrFrames = lines.filter(line => parseSyncFrame(line));
        if (qrFrames.length) {
            const first = parseSyncFrame(qrFrames[0]);
            framesRef.current = new Map(qrFrames.map(line => { const frame = parseSyncFrame(line)!; return [frame.part, line]; }));
            setReceived(framesRef.current.size);
            setScanMessage(`Получено ${framesRef.current.size} из ${first?.total || '…'} частей`);
            const assembled = await decodeSyncFrames(qrFrames);
            if (assembled) { setPreview(assembled); setScanMessage('Передача собрана и проверена'); }
            else if (first && framesRef.current.size >= first.total) setError('Не удалось проверить пакет. Попробуйте отсканировать QR ещё раз.');
            return;
        }
        const decoded = await decodeSyncInput(value);
        if (decoded) { setPreview(decoded); setScanMessage('Данные готовы к проверке'); }
        else if (value.trim()) setError('Не распознаны данные. Вставьте ссылку, JSON-файл или отсканируйте все кадры QR.');
    };

    const startScanner = async () => {
        if (!videoRef.current) return;
        setError(''); setScanMessage('Запрашиваем доступ к камере…'); framesRef.current.clear(); setReceived(0);
        try {
            const { BrowserQRCodeReader } = await import('@zxing/browser');
            const reader = new BrowserQRCodeReader(undefined, { delayBetweenScanAttempts: 100 });
            const controls = await reader.decodeFromVideoDevice(undefined, videoRef.current, async result => {
                if (!result) return;
                const text = result.getText();
                const frame = parseSyncFrame(text);
                if (frame) {
                    const existing = framesRef.current;
                    if (!existing.has(frame.part)) {
                        existing.set(frame.part, text);
                        setReceived(existing.size);
                        setScanMessage(`Сканирование кадров: ${existing.size} из ${frame.total}`);
                    }
                    if (existing.size === frame.total) {
                        const decoded = await decodeSyncFrames(Array.from(existing.values()));
                        if (decoded) { stopScanner(); setPreview(decoded); setInput(Array.from(existing.values()).join('\n')); setScanMessage('Передача собрана и проверена'); }
                        else { setError('Проверка целостности не прошла. Начните сканирование заново.'); existing.clear(); setReceived(0); }
                    }
                    return;
                }
                const decoded = await decodeSyncInput(text);
                if (decoded) { stopScanner(); setPreview(decoded); setInput(text); setScanMessage('QR-код распознан'); }
            });
            scannerRef.current = controls; setScanning(true); setScanMessage('Наведите камеру на QR-код источника');
        } catch (reason) {
            setScanning(false);
            setError(reason instanceof Error ? `Не удалось открыть камеру: ${reason.message}` : 'Не удалось открыть камеру. Проверьте разрешение браузера.');
        }
    };

    const importLibrary = async () => {
        if (!preview || (mode === 'replace' && !replaceConfirmed)) return;
        setBusy(true); setError('');
        try {
            const result = await importSyncData(preview, mode);
            await refreshLibrary(); setStats(result); showToast('Библиотека синхронизирована');
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : 'Не удалось импортировать библиотеку.');
        } finally { setBusy(false); }
    };

    const downloadBackup = () => {
        if (!data) return;
        const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
        const anchor = document.createElement('a'); anchor.href = url;
        anchor.download = `barashka-library-${new Date().toISOString().slice(0, 10)}.json`; anchor.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    const copyTransfer = async () => {
        if (!frames.length) return;
        try {
            await navigator.clipboard.writeText(frames.join('\n'));
            setCopied(true); window.setTimeout(() => setCopied(false), 1800); showToast('Кадры переноса скопированы');
        } catch { setError('Буфер обмена недоступен. Скачайте резервную копию JSON.'); }
    };

    const chooseFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0]; if (!file) return;
        const text = await file.text(); await acceptInput(text); event.target.value = '';
    };

    if (!isOpen) return null;
    const playlistTracks = preview?.playlists.reduce((sum, playlist) => sum + (playlist.tracks?.length || 0), 0) || 0;
    const replacementReady = mode !== 'replace' || replaceConfirmed;

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-6">
            <button aria-label="Закрыть" className="absolute inset-0 bg-slate-950/70 backdrop-blur-md" onClick={onClose} />
            <section className="relative flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-[28px] border border-white/10 bg-[#11121a] text-white shadow-2xl shadow-black/50">
                <header className="border-b border-white/[0.07] p-5 sm:p-7">
                    <div className="flex items-start justify-between gap-4">
                        <div className="flex items-center gap-3">
                            <div className="grid h-11 w-11 place-items-center rounded-2xl bg-violet-500/15 text-violet-300"><FolderSync size={22} /></div>
                            <div><h2 className="text-lg font-bold sm:text-xl">Синхронизация библиотеки</h2><p className="mt-0.5 text-xs text-white/45">Перенесите музыку и настройки между устройствами</p></div>
                        </div>
                        <button onClick={onClose} className="rounded-full p-2 text-white/50 transition hover:bg-white/10 hover:text-white"><X size={20} /></button>
                    </div>
                    <nav className="mt-5 grid grid-cols-2 rounded-2xl bg-white/[0.045] p-1">
                        {(['export', 'import'] as const).map(item => <button key={item} onClick={() => { stopScanner(); setTab(item); setError(''); }} className={`rounded-xl px-4 py-2.5 text-sm font-semibold transition ${tab === item ? 'bg-white/10 text-white shadow' : 'text-white/45 hover:text-white/80'}`}>{item === 'export' ? 'Отправить' : 'Получить'}</button>)}
                    </nav>
                </header>

                <main className="overflow-y-auto p-5 sm:p-7">
                    {tab === 'export' && <div className="grid gap-6 sm:grid-cols-[1fr_230px] sm:items-center">
                        <div>
                            <div className="mb-4 inline-flex items-center gap-2 rounded-full bg-emerald-400/10 px-3 py-1.5 text-xs font-semibold text-emerald-300"><ShieldCheck size={14} /> Передача с проверкой целостности</div>
                            <h3 className="text-2xl font-bold">Ваша библиотека — с вами</h3>
                            <p className="mt-2 max-w-md text-sm leading-6 text-white/55">Избранное, плейлисты с треками, история, очередь, профиль и настройки. Большой перенос автоматически разбивается на сменяющиеся QR-кадры.</p>
                            {data && <div className="mt-5 grid grid-cols-2 gap-2 text-xs">
                                <Metric label="Треки" value={data.likedTracks.length} /><Metric label="Плейлисты" value={`${data.playlists.length} · ${data.playlists.reduce((n, p) => n + p.tracks.length, 0)} треков`} /><Metric label="Альбомы и артисты" value={`${data.likedAlbums.length} · ${data.likedArtists.length}`} /><Metric label="Объём" value={`${formatDataSize(getDataSize(data))} · ${frames.length} QR`} />
                            </div>}
                            <div className="mt-5 flex flex-wrap gap-2">
                                {!data ? <button disabled={busy} onClick={makeExport} className="inline-flex items-center gap-2 rounded-xl bg-violet-500 px-4 py-3 text-sm font-bold transition hover:bg-violet-400 disabled:opacity-50">{busy ? <RefreshCw className="animate-spin" size={17} /> : <QrCode size={17} />} Создать перенос</button> : <>
                                    <button onClick={downloadBackup} className="inline-flex items-center gap-2 rounded-xl bg-white/[0.09] px-4 py-3 text-sm font-semibold hover:bg-white/15"><Download size={16} /> Скачать резервную копию</button>
                                    <button onClick={copyTransfer} className="inline-flex items-center gap-2 rounded-xl bg-white/[0.05] px-4 py-3 text-sm font-semibold text-white/75 hover:bg-white/10"><Copy size={16} /> {copied ? 'Скопировано' : 'Копировать кадры'}</button>
                                </>}
                            </div>
                            <p className="mt-4 text-[11px] leading-5 text-white/35">Ключи API и токены не передаются. Загруженные и локальные аудиофайлы остаются на исходном устройстве.</p>
                        </div>
                        <div className="mx-auto w-full max-w-[230px]">
                            <div className="grid aspect-square place-items-center overflow-hidden rounded-[26px] bg-white p-3 shadow-xl shadow-violet-950/30">
                                {qr ? <img src={qr} alt="QR для переноса библиотеки" className="h-full w-full" /> : <div className="text-center text-slate-400"><QrCode size={58} strokeWidth={1.3} className="mx-auto mb-3 opacity-60" /><span className="text-xs">QR появится здесь</span></div>}
                            </div>
                            {frames.length > 0 && <div className="mt-3 text-center"><p className="text-xs font-semibold text-white/75">Кадр {frameIndex + 1} из {frames.length}</p><div className="mt-2 h-1 overflow-hidden rounded bg-white/10"><div className="h-full rounded bg-violet-400 transition-all" style={{ width: `${((frameIndex + 1) / frames.length) * 100}%` }} /></div><p className="mt-2 text-[10px] text-white/35">На втором устройстве нажмите «Сканировать» и держите этот экран открытым</p></div>}
                        </div>
                    </div>}

                    {tab === 'import' && <div className="space-y-5">
                        {!stats ? <>
                            <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-center">
                                <div><h3 className="text-xl font-bold">Подключить устройство</h3><p className="mt-1 text-sm leading-6 text-white/50">Сканируйте последовательность QR или загрузите резервную копию.</p></div>
                                <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-white/[0.08] px-4 py-3 text-sm font-semibold hover:bg-white/15"><FileUp size={17} /> Открыть файл<input type="file" accept=".json,.txt" className="hidden" onChange={chooseFile} /></label>
                            </div>
                            <div className="grid gap-4 md:grid-cols-2">
                                <div className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4">
                                    <div className="mb-3 flex items-center justify-between"><span className="text-sm font-semibold">Камера</span><button onClick={scanning ? stopScanner : startScanner} className="inline-flex items-center gap-2 rounded-lg bg-violet-500/15 px-3 py-2 text-xs font-bold text-violet-200 hover:bg-violet-500/25">{scanning ? <CameraOff size={15} /> : <Camera size={15} />}{scanning ? 'Остановить' : 'Сканировать'}</button></div>
                                    <div className="relative aspect-video overflow-hidden rounded-xl bg-black/40">{scanning ? <video ref={videoRef} className="h-full w-full object-cover" muted playsInline /> : <div className="grid h-full place-items-center text-white/25"><Camera size={30} /></div>}</div>
                                    <p className="mt-2 min-h-4 text-xs text-white/45">{scanMessage || 'Разрешите доступ к камере для сканирования.'}</p>
                                    {scanning && received > 0 && <div className="mt-2 rounded-lg bg-violet-400/10 px-2.5 py-2 text-[11px] text-violet-200">Получено QR-кадров: {received}</div>}
                                </div>
                                <div className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4"><label htmlFor="sync-data" className="mb-3 block text-sm font-semibold">Или вставьте данные переноса</label><textarea id="sync-data" value={input} onChange={event => void acceptInput(event.target.value)} placeholder="Ссылка, JSON или кадры QR по одному на строку" className="h-[150px] w-full resize-none rounded-xl border border-white/10 bg-black/20 p-3 font-mono text-xs leading-5 text-white placeholder:text-white/25 outline-none transition focus:border-violet-400/60" /><p className="mt-2 text-[11px] text-white/35">Для QR-переноса можно вставить все кадры сразу.</p></div>
                            </div>
                            {error && <div className="flex gap-2 rounded-xl border border-rose-400/20 bg-rose-400/10 p-3 text-sm text-rose-200"><AlertTriangle size={17} className="mt-0.5 shrink-0" />{error}</div>}
                            {preview && <>
                                <div className="rounded-2xl border border-emerald-300/15 bg-emerald-300/[0.055] p-4 sm:p-5">
                                    <div className="flex items-center gap-2 text-sm font-bold text-emerald-200"><Check size={17} /> Резервная копия готова к проверке</div>
                                    <p className="mt-1 text-xs text-white/45">Создана {new Date(preview.exportDate).toLocaleString()} · {formatDataSize(getDataSize(preview))}</p>
                                    <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4"><Metric label="Избранные треки" value={preview.likedTracks.length} /><Metric label="Плейлисты" value={preview.playlists.length} /><Metric label="Треков в плейлистах" value={playlistTracks} /><Metric label="История / очередь" value={`${preview.history.length} / ${preview.queue.queue.length}`} /><Metric label="Альбомы" value={preview.likedAlbums.length} /><Metric label="Артисты" value={preview.likedArtists.length} /><Metric label="Профиль" value={preview.profile.nickname || 'Есть'} /><Metric label="Настройки" value="Включены" /></div>
                                </div>
                                <div className="grid gap-3 sm:grid-cols-2">
                                    <button onClick={() => { setMode('merge'); setReplaceConfirmed(false); }} className={`rounded-xl border p-4 text-left transition ${mode === 'merge' ? 'border-violet-400/50 bg-violet-400/10' : 'border-white/[0.08] bg-white/[0.025]'}`}><span className="text-sm font-bold">Объединить</span><p className="mt-1 text-xs leading-5 text-white/45">Добавить и объединить плейлисты, избранное и историю с текущей библиотекой.</p></button>
                                    <button onClick={() => setMode('replace')} className={`rounded-xl border p-4 text-left transition ${mode === 'replace' ? 'border-amber-300/45 bg-amber-300/[0.08]' : 'border-white/[0.08] bg-white/[0.025]'}`}><span className="text-sm font-bold">Заменить библиотеку</span><p className="mt-1 text-xs leading-5 text-white/45">Полностью заменить избранное, плейлисты, историю и настройки.</p></button>
                                </div>
                                {mode === 'replace' && <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-amber-300/20 bg-amber-300/[0.06] p-3 text-xs leading-5 text-amber-100/80"><input type="checkbox" checked={replaceConfirmed} onChange={event => setReplaceConfirmed(event.target.checked)} className="mt-1 accent-amber-300" />Я понимаю, что текущая библиотека, история и настройки на этом устройстве будут заменены.</label>}
                                <div className="flex flex-wrap items-center justify-between gap-3"><p className="max-w-md text-[11px] leading-5 text-white/35">Секреты сервисов не синхронизируются; локальные файлы и скачанные аудио остаются на устройстве.</p><button disabled={busy || !replacementReady} onClick={() => void importLibrary()} className="inline-flex items-center gap-2 rounded-xl bg-violet-500 px-5 py-3 text-sm font-bold hover:bg-violet-400 disabled:cursor-not-allowed disabled:opacity-40">{busy ? <RefreshCw size={16} className="animate-spin" /> : <ChevronLeft size={17} className="rotate-180" />}{busy ? 'Синхронизация…' : mode === 'merge' ? 'Объединить библиотеку' : 'Заменить и продолжить'}</button></div>
                            </>}
                        </> : <div className="py-4">
                            <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-emerald-400/15 text-emerald-300"><Check size={27} /></div><h3 className="mt-4 text-center text-xl font-bold">Синхронизация завершена</h3><p className="mt-1 text-center text-sm text-white/45">{mode === 'merge' ? 'Данные объединены с этой библиотекой.' : 'Библиотека заменена данными переноса.'}</p>
                            <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3"><Metric label="Треки" value={stats.breakdown.tracks} /><Metric label="Альбомы / артисты" value={`${stats.breakdown.albums} / ${stats.breakdown.artists}`} /><Metric label="Плейлисты" value={stats.breakdown.playlists} /><Metric label="Треков добавлено в плейлисты" value={stats.breakdown.playlistTracks} /><Metric label="История" value={stats.breakdown.history} /><Metric label="Пропущено дублей" value={stats.skipped} /><Metric label="Профиль / настройки" value={`${stats.breakdown.profile ? 'да' : 'нет'} / ${stats.breakdown.settings ? 'да' : 'нет'}`} /></div>
                            <button onClick={onClose} className="mt-6 w-full rounded-xl bg-violet-500 px-4 py-3 text-sm font-bold hover:bg-violet-400">Готово</button>
                        </div>}
                    </div>}
                </main>
            </section>
        </div>
    );
}

function Metric({ label, value }: { label: string; value: React.ReactNode }) {
    return <div className="min-w-0 rounded-xl bg-white/[0.045] px-3 py-2.5"><p className="truncate text-[10px] text-white/40">{label}</p><p className="mt-1 truncate text-sm font-bold text-white/85">{value}</p></div>;
}
