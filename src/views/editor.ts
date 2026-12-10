import { parseSong, SongParseError, type Song } from '../song.js';
import { deleteDraft, getDraft, saveDraft } from '../drafts.js';
import { DRAFT_PREFIX, findEntry, idPath, isPublished } from '../catalog.js';
import { editFileUrl, newFileUrl } from '../repo.js';
import { shareSong } from '../share.js';
import { ICONS, esc, toast } from '../dom.js';
import { previewParts } from './preview.js';
import { NotePlayer, partSteps } from '../synth.js';
import { ListenError, PianoListener } from '../listen.js';
import { NOTE_INFO, fromMidi } from '../notes.js';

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
        <div class="ed-input-head">
          <label class="ed-label" for="song-text">Notas da música</label>
          <button class="btn-secondary ed-dict-toggle" data-action="dictate" aria-pressed="false">${ICONS.micOff}<span>Ditar do piano</span></button>
        </div>
        <div class="dictate" hidden>
          <div class="dict-heard"><span class="dict-name">Toca uma nota no piano…</span><code class="dict-code"></code></div>
          <div class="dict-buttons">
            <button class="btn-primary dict-next" data-action="dict-next"><span>Próxima nota</span>${ICONS.next}</button>
            <button class="btn-secondary" data-action="dict-rest"><span>Pausa</span> <code>.</code></button>
            <button class="btn-secondary" data-action="dict-part"><span>Nova parte</span></button>
          </div>
          <p class="dict-hint">A nota que tocas é escrita no texto e vai sendo trocada enquanto tocas outras. Só avança quando carregas em <strong>Próxima nota</strong> (ou <kbd>Espaço</kbd> / <kbd>→</kbd>). Toca no texto para escolher onde escrever. No fim, acrescenta as sílabas.</p>
        </div>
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
        <div class="ed-preview-head">
          <h2 class="ed-label">Pré-visualização</h2>
          <button class="btn-secondary ed-hear" data-action="hear-all">${ICONS.play}<span>Ouvir tudo</span></button>
        </div>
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
      pvParts.innerHTML = previewParts(song, true);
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

  const onInput = () => changed();

  /** React to a change of the text (typed, or written by dictation). */
  function changed(): void {
    text = textarea.value;
    confirmDelete = false;
    analyse();
    paint();
    window.clearTimeout(saveTimer);
    if (!error) saveTimer = window.setTimeout(save, 400);
  }


  const player = new NotePlayer();

  /** Play some parts of the song (all by default), lighting each note in the preview. */
  function hear(parts?: number[]): void {
    if (!song) return;
    const wasPlaying = player.playing;
    player.stop();
    if (wasPlaying && !parts) return; // "Ouvir tudo" again = stop
    const steps: Array<number | null> = [];
    const where: Array<[number, number] | null> = [];
    (parts ?? song.parts.map((_, i) => i)).forEach((p, n) => {
      if (n > 0) { steps.push(null); where.push(null); } // a breath between parts
      partSteps(song!.parts[p]!).forEach((midi, i) => { steps.push(midi); where.push([p, i]); });
    });
    setHearLabel(true);
    window.clearTimeout(unmuteTimer);
    listener.muted = true; // don't write down the app's own sound
    player.play(steps, {
      onStep: (k) => {
        pvParts.querySelectorAll('.sounding').forEach((el) => el.classList.remove('sounding'));
        if (k === null) {
          setHearLabel(false);
          unmuteTimer = window.setTimeout(() => { listener.muted = false; }, 600);
          return;
        }
        const at = where[k];
        if (at) pvParts.querySelector(`[data-p="${at[0]}"][data-i="${at[1]}"]`)?.classList.add('sounding');
      },
    });
  }

  function setHearLabel(playing: boolean): void {
    const btn = root.querySelector<HTMLElement>('[data-action="hear-all"]')!;
    btn.innerHTML = playing ? `${ICONS.stop}<span>Parar</span>` : `${ICONS.play}<span>Ouvir tudo</span>`;
  }

  // ---------- Dictation: the microphone writes the note being played ----------

  const dictPanel = root.querySelector<HTMLElement>('.dictate')!;
  const dictToggle = root.querySelector<HTMLElement>('.ed-dict-toggle')!;
  const dictName = root.querySelector<HTMLElement>('.dict-name')!;
  const dictCode = root.querySelector<HTMLElement>('.dict-code')!;
  /** The note being written occupies textarea.value[slotStart, slotEnd). */
  let slotStart = 0;
  let slotEnd = 0;
  let unmuteTimer: number | undefined;

  const listener = new PianoListener((midi) => {
    if (midi === null) return; // keep the last note heard until "Próxima nota"
    const n = fromMidi(midi);
    const token = `${n.letter}${n.sharp ? '#' : ''}${n.octave}`;
    const v = textarea.value;
    let after = v.slice(slotEnd);
    if (after && !/^\s/.test(after)) after = ' ' + after;
    setText(v.slice(0, slotStart) + token + after);
    slotEnd = slotStart + token.length;
    dictName.textContent = NOTE_INFO[n.letter].name + (n.sharp ? '#' : '');
    dictCode.textContent = token;
  });

  function setText(value: string): void {
    textarea.value = value;
    changed();
  }

  /** Start a new (empty) slot at `pos`, separated from the previous word. */
  function slotAt(pos: number): void {
    const v = textarea.value;
    if (pos > 0 && !/\s/.test(v[pos - 1]!)) {
      setText(v.slice(0, pos) + ' ' + v.slice(pos));
      pos += 1;
    }
    slotStart = slotEnd = pos;
    dictName.textContent = 'Toca uma nota no piano…';
    dictCode.textContent = '';
  }

  /** Keep the note in the slot and move past it. Returns false if there was none. */
  function finishSlot(): boolean {
    if (slotEnd === slotStart) return false;
    const v = textarea.value;
    const pos = slotEnd;
    if (v[pos] === ' ') slotAt(pos + 1);
    else { setText(v.slice(0, pos) + ' ' + v.slice(pos)); slotAt(pos + 1); }
    return true;
  }

  function insertAtSlot(insert: string): void {
    const v = textarea.value;
    setText(v.slice(0, slotStart) + insert + v.slice(slotStart));
    slotStart = slotEnd = slotStart + insert.length;
  }

  async function toggleDictation(): Promise<void> {
    if (listener.active) {
      listener.stop();
    } else {
      try {
        await listener.start();
      } catch (err) {
        toast(err instanceof ListenError ? err.message : 'Não consegui ligar o microfone.');
      }
      if (listener.active) {
        const focused = document.activeElement === textarea;
        slotAt(focused ? textarea.selectionStart : textarea.value.length);
      }
    }
    const on = listener.active;
    dictPanel.hidden = !on;
    dictToggle.setAttribute('aria-pressed', String(on));
    dictToggle.classList.toggle('on', on);
    dictToggle.innerHTML = on ? `${ICONS.mic}<span>A ditar…</span>` : `${ICONS.micOff}<span>Ditar do piano</span>`;
  }

  function dictate(action: string): void {
    if (!listener.active) return;
    if (action === 'dict-next') {
      if (!finishSlot()) toast('Ainda não ouvi nenhuma nota. Toca uma tecla no piano.');
    } else if (action === 'dict-rest') {
      finishSlot();
      insertAtSlot('. ');
    } else if (action === 'dict-part') {
      finishSlot();
      const v = textarea.value;
      if (slotStart > 0 && v[slotStart - 1] === ' ') {
        setText(v.slice(0, slotStart - 1) + '\n' + v.slice(slotStart));
      } else {
        insertAtSlot('\n');
      }
      slotAt(slotStart);
    }
  }

  // Tapping in the text chooses where dictation writes.
  const onCaret = () => { if (listener.active) slotAt(textarea.selectionStart); };

  const onKey = (event: KeyboardEvent) => {
    if (!listener.active || event.altKey || event.ctrlKey || event.metaKey) return;
    const tag = (event.target as HTMLElement).tagName;
    if (tag === 'TEXTAREA' || tag === 'INPUT') return;
    if (tag === 'BUTTON' && (event.key === ' ' || event.key === 'Enter')) return;
    const map: Record<string, string> = { ' ': 'dict-next', ArrowRight: 'dict-next', '.': 'dict-rest', Enter: 'dict-part' };
    const action = map[event.key];
    if (action) { event.preventDefault(); dictate(action); }
  };

  async function act(action: string, el?: HTMLElement): Promise<void> {
    if (action === 'dictate') { await toggleDictation(); return; }
    if (action.startsWith('dict-')) { dictate(action); return; }
    if (action === 'hear-all') { hear(); return; }
    if (action === 'hear-part') { hear([Number(el?.dataset.part ?? 0)]); return; }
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
    const el = (event.target as HTMLElement).closest<HTMLElement>('[data-action]');
    if (el?.dataset.action) void act(el.dataset.action, el);
  };

  analyse();
  paint();
  textarea.addEventListener('input', onInput);
  textarea.addEventListener('click', onCaret);
  textarea.addEventListener('keyup', onCaret);
  window.addEventListener('keydown', onKey);
  root.addEventListener('click', onClick);
  return () => {
    player.stop();
    listener.stop();
    window.clearTimeout(unmuteTimer);
    window.removeEventListener('keydown', onKey);
    textarea.removeEventListener('click', onCaret);
    textarea.removeEventListener('keyup', onCaret);
    flush(false); // the URL already belongs to the next screen
    textarea.removeEventListener('input', onInput);
    root.removeEventListener('click', onClick);
  };
}
