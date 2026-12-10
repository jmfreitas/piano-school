import { HOME_OCTAVE, NOTE_INFO } from '../notes.js';
import { type Song, letterLabel } from '../song.js';
import { ICONS, esc } from '../dom.js';

/** Compact view of every part of a song (editor and import screens). */
export function previewParts(song: Song): string {
  return song.parts.map((part, i) => `
    <div class="pv-part">
      <div class="pv-num" aria-hidden="true">${i + 1}</div>
      <div class="pv-row">
        ${part.map((item) => {
          if (item.kind === 'rest') return '<span class="pv-rest" role="img" aria-label="pausa"><span></span></span>';
          const c = NOTE_INFO[item.letter];
          const dir = item.octave > HOME_OCTAVE ? 'up' : item.octave < HOME_OCTAVE ? 'down' : '';
          return `
            <span class="pv-note">
              <span class="pv-chip ${dir}" style="--bg:${c.bg};--nink:${c.ink}">
                ${dir === 'up' ? ICONS.up : ''}<b>${letterLabel(item)}</b>${dir === 'down' ? ICONS.down : ''}
              </span>
              <span class="pv-syll">${esc(item.syllable)}</span>
            </span>`;
        }).join('')}
      </div>
    </div>`).join('');
}
