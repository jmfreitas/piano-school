import { parseSong, sameText, type Song } from '../song.js';
import { saveDraft } from '../drafts.js';
import { DRAFT_PREFIX, draftEntries, idPath, libraryEntries } from '../catalog.js';
import { decodeSong } from '../share.js';
import { ICONS, esc } from '../dom.js';
import { previewParts } from './preview.js';

/** Screen opened by a shared link (#/importar?m=…): preview the song and keep it on this device. */
export function mountImport(root: HTMLElement, code: string, nav: { go(hash: string): void }): () => void {
  let text = '';
  let song: Song | null = null;

  const shell = (body: string) => {
    root.innerHTML = `
    <div class="editor">
      <header class="bar ed-bar">
        <button class="icon-btn" data-action="home" aria-label="Voltar às músicas">${ICONS.back}</button>
        <div class="bar-text"><h1 class="song-title">Música recebida</h1></div>
      </header>
      ${body}
    </div>`;
  };

  shell('<p class="ed-note">A abrir…</p>');

  decodeSong(code)
    .then((t) => {
      text = t;
      song = parseSong(t);
      const same = [...libraryEntries(), ...draftEntries()].find((e) => sameText(e.text, t));
      shell(`
        <section class="ed-preview import-preview">
          <div class="ed-preview-title">${esc(song.title)}</div>
          <div class="ed-preview-parts">${previewParts(song)}</div>
        </section>
        <nav class="ed-actions">
          ${same
            ? `<a class="btn-primary ed-btn" href="#/tocar/${idPath(same.song.id)}">${ICONS.play}<span>Já tens esta música — tocar</span></a>`
            : `<button class="btn-primary ed-btn" data-action="keep">${ICONS.play}<span>Guardar e tocar</span></button>`}
          <button class="btn-secondary ed-btn" data-action="home"><span>Cancelar</span></button>
        </nav>
        <p class="ed-note">A música fica guardada só neste dispositivo, como rascunho. Para a juntar à biblioteca de todos, abre-a no editor e escolhe <strong>Publicar para todos</strong>.</p>`);
    })
    .catch(() => {
      shell(`<p class="ed-note">Este link não tem uma música válida. Pede para o enviarem outra vez.</p>
        <nav class="ed-actions"><button class="btn-secondary ed-btn" data-action="home"><span>Ver as músicas</span></button></nav>`);
    });

  const onClick = (event: MouseEvent) => {
    const action = (event.target as HTMLElement).closest<HTMLElement>('[data-action]')?.dataset.action;
    if (action === 'home') nav.go('#/');
    if (action === 'keep' && song) {
      const id = saveDraft(text, null);
      nav.go(`#/tocar/${DRAFT_PREFIX}${idPath(id)}`);
    }
  };
  root.addEventListener('click', onClick);
  return () => root.removeEventListener('click', onClick);
}
