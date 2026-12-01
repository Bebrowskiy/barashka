import type { Track } from '../types';

export interface ImportedTrackQuery {
    id: string;
    artist: string;
    title: string;
    occurrences: number;
}

export interface TrackMatchCandidate {
    track: Track;
    score: number;
}

function recoverMojibake(text: string): string {
    const suspiciousCount = (value: string) => (value.match(/(?:Р[А-Яа-я]|С[А-Яа-я]|Ã.|Â.)/g) || []).length;
    if (suspiciousCount(text) < 2) return text;

    try {
        const decoder = new TextDecoder('windows-1251');
        const cp1251Bytes = new Map<string, number>();
        for (let byte = 0; byte < 256; byte++) cp1251Bytes.set(decoder.decode(new Uint8Array([byte])), byte);
        const bytes: number[] = [];
        for (const char of text) {
            const byte = cp1251Bytes.get(char);
            if (byte === undefined) return text;
            bytes.push(byte);
        }
        const recovered = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
        return suspiciousCount(recovered) < suspiciousCount(text) ? recovered : text;
    } catch {
        return text;
    }
}

function splitDelimitedRow(line: string, delimiter: ',' | '\t'): string[] {
    const fields: string[] = [];
    let field = '';
    let quoted = false;
    for (let index = 0; index < line.length; index++) {
        const char = line[index];
        if (char === '"' && line[index + 1] === '"' && quoted) {
            field += '"';
            index++;
        } else if (char === '"') {
            quoted = !quoted;
        } else if (char === delimiter && !quoted) {
            fields.push(field.trim());
            field = '';
        } else {
            field += char;
        }
    }
    fields.push(field.trim());
    return fields;
}

function parsePair(line: string, lineNumber: number): Omit<ImportedTrackQuery, 'occurrences'> | null {
    const cleaned = line.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, '').trim();
    if (!cleaned || cleaned.startsWith('#')) return null;

    const match = cleaned.match(/\s(?:-|–|—)\s/);
    const artist = match ? cleaned.slice(0, match.index).trim() : '';
    const title = match ? cleaned.slice(match.index! + match[0].length).trim() : cleaned;
    if (!title) return null;
    return { id: `row-${lineNumber}`, artist, title };
}

function normalizedKey(artist: string, title: string): string {
    return `${artist} ${title}`.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

export function parseTrackImport(input: string, fileName = 'tracks.txt'): ImportedTrackQuery[] {
    const text = recoverMojibake(input.replace(/^\uFEFF/, ''));
    const extension = fileName.split('.').pop()?.toLowerCase();
    let rows: Omit<ImportedTrackQuery, 'occurrences'>[] = [];

    if (extension === 'csv' || extension === 'tsv') {
        const delimiter = extension === 'tsv' ? '\t' : ',';
        const matrix = text.split(/\r?\n/).filter(line => line.trim()).map(line => splitDelimitedRow(line, delimiter));
        if (matrix.length > 0) {
            const headers = matrix[0].map(value => value.toLocaleLowerCase().replace(/[\s_-]+/g, ''));
            const artistColumn = headers.findIndex(value => ['artist', 'artists', 'исполнитель', 'исполнители'].includes(value));
            const titleColumn = headers.findIndex(value => ['title', 'track', 'trackname', 'название', 'трек'].includes(value));
            const hasHeader = artistColumn >= 0 || titleColumn >= 0;
            const start = hasHeader ? 1 : 0;
            rows = matrix.slice(start).flatMap((columns, index) => {
                const artist = hasHeader && artistColumn >= 0 ? (columns[artistColumn] || '') : (columns.length > 1 ? columns[0] : '');
                const title = hasHeader && titleColumn >= 0 ? (columns[titleColumn] || '') : (columns.length > 1 ? columns[1] : columns[0]);
                const pair = parsePair(artist && title ? `${artist} - ${title}` : title || '', index + start + 1);
                return pair ? [{ ...pair, artist: artist || pair.artist, title: title || pair.title }] : [];
            });
        }
    } else {
        rows = text.split(/\r?\n/).flatMap((line, index) => {
            const pair = parsePair(line, index + 1);
            return pair ? [pair] : [];
        });
    }

    const unique = new Map<string, ImportedTrackQuery>();
    for (const row of rows) {
        const key = normalizedKey(row.artist, row.title);
        if (!key) continue;
        const existing = unique.get(key);
        if (existing) existing.occurrences++;
        else unique.set(key, { ...row, occurrences: 1 });
    }
    return [...unique.values()];
}

const CYRILLIC_LATIN: Record<string, string> = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm',
    н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

function normalizeForMatch(value: string): string {
    return value.toLocaleLowerCase().replace(/[а-яё]/g, char => CYRILLIC_LATIN[char] ?? char).normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
        .replace(/\b(feat\.?|ft\.?|featuring|with)\b.*$/i, '')
        .replace(/\((?:official|audio|video|lyrics?|visualizer|remaster(?:ed)?|prod\.?)[^)]*\)/gi, ' ')
        .replace(/\[(?:official|audio|video|lyrics?|visualizer|remaster(?:ed)?)[^\]]*\]/gi, ' ')
        .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

function textSimilarity(left: string, right: string): number {
    const a = normalizeForMatch(left);
    const b = normalizeForMatch(right);
    if (!a || !b) return 0;
    if (a === b) return 1;
    if (a.includes(b) || b.includes(a)) return Math.min(a.length, b.length) / Math.max(a.length, b.length) * 0.25 + 0.75;

    const aTokens = new Set(a.split(' '));
    const bTokens = new Set(b.split(' '));
    const tokenOverlap = 2 * [...aTokens].filter(token => bTokens.has(token)).length / (aTokens.size + bTokens.size);
    const grams = (value: string) => new Set(Array.from({ length: Math.max(0, value.length - 2) }, (_, index) => value.slice(index, index + 3)));
    const aGrams = grams(a);
    const bGrams = grams(b);
    const gramOverlap = aGrams.size && bGrams.size
        ? 2 * [...aGrams].filter(gram => bGrams.has(gram)).length / (aGrams.size + bGrams.size)
        : 0;
    return tokenOverlap * 0.65 + gramOverlap * 0.35;
}

export function rankTrackMatches(query: ImportedTrackQuery, tracks: Track[]): TrackMatchCandidate[] {
    const uniqueTracks = [...new Map(tracks.map(track => [track.id, track])).values()];
    return uniqueTracks.map(track => {
        const titleScore = textSimilarity(query.title, track.title);
        const artistNames = [track.artist, ...(track.artists || []).map(artist => artist.name)].filter(Boolean) as string[];
        const artistScore = query.artist ? Math.max(0, ...artistNames.map(name => textSimilarity(query.artist, name))) : 0.45;
        const fullTitleScore = query.artist
            ? Math.max(0, ...artistNames.map(name => textSimilarity(`${query.artist} ${query.title}`, `${name} ${track.title}`)))
            : titleScore;
        const score = Math.min(1, titleScore * 0.62 + artistScore * 0.28 + fullTitleScore * 0.1);
        return { track, score };
    }).sort((a, b) => b.score - a.score).slice(0, 8);
}
