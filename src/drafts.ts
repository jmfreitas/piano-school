import { parseSong, slugify } from './song.js';

/** A song written or imported on this device, not (yet) published. */
export interface Draft {
  id: string;
  text: string;
  updated: number;
}

const KEY = 'piano-school:drafts';

function read(): Draft[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list)
      ? list.filter((d): d is Draft => d && typeof d.id === 'string' && typeof d.text === 'string')
      : [];
  } catch {
    return [];
  }
}

function write(drafts: Draft[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(drafts));
    return true;
  } catch {
    return false;
  }
}

export function listDrafts(): Draft[] {
  return read().sort((a, b) => b.updated - a.updated);
}

export function getDraft(id: string): Draft | undefined {
  return read().find((d) => d.id === id);
}

/**
 * Save a valid song text as a draft. Unless `fixedId` is given (a change to a
 * published song keeps its file name), the id follows the title, so renaming
 * the song renames the draft (`previousId` is the id it had before).
 * Returns the draft id, or throws if the text is not a valid song or storage fails.
 */
export function saveDraft(text: string, previousId: string | null, fixedId?: string): string {
  const song = parseSong(text);
  const drafts = read().filter((d) => d.id !== previousId && d.id !== fixedId);
  let id = fixedId ?? '';
  if (!fixedId) {
    const base = slugify(song.title);
    id = base;
    for (let n = 2; drafts.some((d) => d.id === id); n++) id = `${base}-${n}`;
  }
  drafts.push({ id, text, updated: Date.now() });
  if (!write(drafts)) throw new Error('Não há espaço para guardar neste dispositivo.');
  return id;
}

export function deleteDraft(id: string): void {
  write(read().filter((d) => d.id !== id));
}
