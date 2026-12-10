import { parseSong, sameText, type Song } from './song.js';
import { deleteDraft, listDrafts } from './drafts.js';

/** A song plus the text it came from and where it lives. */
export interface Entry {
  song: Song;
  text: string;
  /** `library`: published for every device (app/songs). `draft`: only on this device. */
  source: 'library' | 'draft';
  /** File name (library) or draft key, without the "rascunho/" prefix. */
  key: string;
}

/** Draft songs use ids with this prefix, so they never clash with library songs. */
export const DRAFT_PREFIX = 'rascunho/';

let library: Entry[] = [];

/** Load the published songs (app/songs/library.json). */
export async function loadLibrary(): Promise<void> {
  const response = await fetch('songs/library.json', { cache: 'no-cache' });
  if (!response.ok) throw new Error(`songs/library.json: ${response.status}`);
  const raw = (await response.json()) as Array<{ id: string; text: string }>;
  library = [];
  for (const { id, text } of raw) {
    try {
      library.push({ song: parseSong(text, id), text, source: 'library', key: id });
    } catch (err) {
      console.warn(`Música ${id} ignorada:`, err);
    }
  }
  // A draft that is now published unchanged is no longer needed.
  for (const draft of listDrafts()) {
    const published = library.find((e) => e.key === draft.id);
    if (published && sameText(published.text, draft.text)) deleteDraft(draft.id);
  }
}

export function libraryEntries(): Entry[] {
  return library;
}

export function draftEntries(): Entry[] {
  const out: Entry[] = [];
  for (const d of listDrafts()) {
    try {
      out.push({ song: parseSong(d.text, DRAFT_PREFIX + d.id), text: d.text, source: 'draft', key: d.id });
    } catch {
      // Drafts are only saved when valid; skip anything unexpected.
    }
  }
  return out;
}

export function findEntry(id: string): Entry | undefined {
  if (id.startsWith(DRAFT_PREFIX)) return draftEntries().find((e) => e.song.id === id);
  return library.find((e) => e.song.id === id);
}

export function isPublished(key: string): boolean {
  return library.some((e) => e.key === key);
}

/** Route fragment for a song id ("rascunho/x" keeps its slash). */
export function idPath(id: string): string {
  return id.split('/').map(encodeURIComponent).join('/');
}
