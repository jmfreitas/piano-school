import { parseSong, SongParseError, type Song } from '../song.js';
import { deleteDraft, getDraft, saveDraft } from '../drafts.js';
import { DRAFT_PREFIX, findEntry, idPath, isPublished } from '../catalog.js';
import { editFileUrl, newFileUrl } from '../repo.js';
import { shareSong } from '../share.js';
import { ICONS, esc, toast } from '../dom.js';
import { previewParts } from './preview.js';

const TEMPLATE = `titulo: Nova música
tom: C

C4:Dó D4:Ré E4:Mi . C4:Dó
`;

export type EditorTarget =
  | { kind: 'new' }
  | { kind: 'draft'; id: string }
  | { kind: 'library'; key: string };

/** Song editor: text on one side, live preview on the other. Valid changes save themselves as a draft. */
export function mountEditor(root: HTMLElement, target: EditorTarget, nav: { go(hash: string): void }): () => void {
  let text = TEMPLATE;
  let draftId: string | null = null;
  /** A change to a published song keeps that song's file name. */
  let fixedKey: string | undefined;
  let libraryKey: string | null = null;

  if (target.kind === 'draft') {
    const d = getDraft(target.id);
    if (d) { text = d.text; draftId = d.id; }
  } else if (target.kind === 'library') {
    const existing = getDraft(target.key);
    const entry = findEntry(target.key);
    if (existing) { text = existing.text; draftId = existing.id; }
    else if (entry) { text = entry.text; libraryKey = target.key; }
    fixedKey = target.key;
  }
  if (draftId && isPublished(draftId)) fixedKey = draftId;

  let song: Song | null = null;
  let error = '';
  let confirmDelete = false;
  let saveTimer: number | undefined;

  root.innerHTML = `
  <div class="editor">
    <header class="bar ed-bar">
      <button class="icon-btn" data-action="home" aria-label="Voltar às músicas">${ICONS.back}</button>
      <div class="bar-text">
        <h1 class="song-title">Editor de músicas</h1>
        <div class="part-label ed-where"></div>
      </div>
    </header>
    <div class="ed-main">
      <section class="ed-input">
        <label class="ed-label" for="song-text">Notas da música</label>
        <textarea id="song-text" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off">${esc(text)}</textarea>
        <div class="ed-status" role="status"></div>
        <details class="ed-help">
          <summary>Como escrever</summary>
          <ul>
            <li><code>titulo: Nome</code> no início; <code>tom:</code> e <code>autor:</code> são opcionais.</li>
            <li>Cada linha é uma <strong>parte</strong> (um ecrã).</li>
            <li>Nota = letra + oitava: <code>C4</code> é o Dó central, <code>G3</code> está abaixo, <code>C5</code> acima. Sustenido: <code>F#4</code>.</li>
            <li>Sílaba da letra: <code>C4:Pa-</code> (o hífen junta à sílaba seguinte).</li>
            <li><code>.</code> marca uma pausa; <code>//</code> é um comentário.</li>
          </ul>
        </details>
      </section>
      <section class="ed-preview" aria-label="Pré-visualização">
        <h2 class="ed-label">Pré-visualização</h2>
        <div class="ed-preview-title"></div>
        <div class="ed-preview-parts"></div>
      </section>
    </div>
    <nav class="ed-actions" aria-label="Ações">
      <button class="btn-primary ed-btn" data-action="try">${ICONS.play}<span>Experimentar</span></button>
      <button class="btn-secondary ed-btn" data-action="share">${ICONS.share}<span>Partilhar link</span></button>
      <button class="btn-secondary ed-btn" data-action="publish">${ICONS.publish}<span>Publicar para todos</span></button>
      <button class="btn-danger ed-btn" data-action="delete">${ICONS.trash}<span>Apagar rascunho</span></button>
    </nav>
    <p class="ed-note">
      <strong>Publicar para todos</strong> abre o GitHub com a música pronta: confirma com <em>Commit changes</em>
      (precisas de sessão iniciada com acesso ao repositório). Em 1–2 minutos aparece em todos os dispositivos.
    </p>
  </div>`;

  const textarea = root.querySelector<HTMLTextAreaElement>('#song-text')!;
  const status = root.querySelector<HTMLElement>('.ed-status')!;
  const where = root.querySelector<HTMLElement>('.ed-where')!;
  const pvTitle = root.querySelector<HTMLElement>('.ed-preview-title')!;
  const pvParts = root.querySelector<HTMLElement>('.ed-preview-parts')!;
  const deleteBtn = root.querySelector<HTMLButtonElement>('[data-action="delete"]')!;

  function analyse(): void {
    try {
      song = parseSong(text);
      error = '';
    } catch (err) {
      error = err instanceof SongParseError ? err.message : String(err);
    }
  }

  function paint(saved?: boolean): void {
    if (song) {
      pvTitle.textContent = song.title;
      pvParts.innerHTML = previewParts(song);
    }
    status.classList.toggle('error', !!error);
    status.textContent = error
      ? `Erro — ${error}`
      : saved ? '✓ Guardado neste dispositivo' : draftId ? 'Rascunho guardado neste dispositivo' : '';
    where.textContent = draftId
      ? (fixedKey && isPublished(fixedKey) ? 'Alteração a uma música publicada' : 'Rascunho neste dispositivo')
      : libraryKey ? 'Música publicada (as alterações ficam em rascunho)' : 'Nova música';
    deleteBtn.hidden = !draftId;
    deleteBtn.querySelector('span')!.textContent = confirmDelete ? 'Toca outra vez para apagar' : 'Apagar rascunho';
  }

  function save(updateUrl = true): void {
    if (error) return;
    try {
      const previous = draftId;
      draftId = saveDraft(text, draftId, fixedKey);
      if (updateUrl && draftId !== previous) history.replaceState(null, '', `#/editar/${DRAFT_PREFIX}${idPath(draftId)}`);
      paint(true);
    } catch (err) {
      error = (err as Error).message;
      paint();
    }
  }

  const onInput = () => {
    text = textarea.value;
    confirmDelete = false;
    analyse();
    paint();
    window.clearTimeout(saveTimer);
    if (!error) saveTimer = window.setTimeout(save, 400);
  };

  async function act(action: string): Promise<void> {
    if (action === 'home') { flush(); nav.go('#/'); return; }
    if (action !== 'delete') confirmDelete = false;
    if (error && action !== 'delete') { toast('Corrige primeiro o erro assinalado.'); paint(); return; }
    if ((action === 'try' || action === 'publish') && !draftId && !libraryKey) save();
    switch (action) {
      case 'try':
        flush();
        nav.go(draftId ? `#/tocar/${DRAFT_PREFIX}${idPath(draftId)}` : `#/tocar/${idPath(libraryKey ?? '')}`);
        break;
      case 'share': {
        const result = await shareSong(song!.title, text).catch(() => 'failed' as const);
        if (result === 'copied') toast('Link copiado. Cola-o numa mensagem para abrir noutro dispositivo.');
        else if (result === 'failed') toast('Não consegui partilhar o link.');
        break;
      }
      case 'publish': {
        flush();
        const key = draftId ?? libraryKey;
        if (key && isPublished(key)) {
          // GitHub cannot prefill an edit, so the new text goes to the clipboard.
          await navigator.clipboard.writeText(text).catch(() => {});
          window.open(editFileUrl(key), '_blank', 'noopener');
          toast('Texto copiado. No GitHub, apaga o conteúdo, cola o novo e confirma.');
        } else {
          window.open(newFileUrl(draftId!, text), '_blank', 'noopener');
        }
        break;
      }
      case 'delete':
        if (!draftId) return;
        if (!confirmDelete) { confirmDelete = true; paint(); return; }
        deleteDraft(draftId);
        toast('Rascunho apagado.');
        nav.go('#/');
        break;
    }
    paint();
  }

  /** Save pending changes now (before leaving the screen). */
  function flush(updateUrl = true): void {
    if (saveTimer !== undefined) { window.clearTimeout(saveTimer); saveTimer = undefined; save(updateUrl); }
  }

  const onClick = (event: MouseEvent) => {
    const action = (event.target as HTMLElement).closest<HTMLElement>('[data-action]')?.dataset.action;
    if (action) void act(action);
  };

  analyse();
  paint();
  textarea.addEventListener('input', onInput);
  root.addEventListener('click', onClick);
  return () => {
    flush(false); // the URL already belongs to the next screen
    textarea.removeEventListener('input', onInput);
    root.removeEventListener('click', onClick);
  };
}
