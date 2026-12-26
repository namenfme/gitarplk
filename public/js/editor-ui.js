/**
 * Buttons, keys and menus of the tab editor. The changes themselves are made
 * by engine/editor.js.
 *
 *   0–9 fret · ← → beat · ↑ ↓ string · 1 2 = fret 12 when typed quickly
 *   + − shorter / longer · . dot · / triplet · Backspace delete
 *   H S B V P I X N T A  techniques · Space play from here
 *   Ctrl+Z, Ctrl+Shift+Z · Ctrl+C, Ctrl+V bars · Ctrl+Enter new bar
 *   Drums: K kick, S snare, H hi-hat, O open, C crash, R ride, 1 2 3 toms
 */

import { reachedByKey } from '../engine/controls.js';
import { Editor, GUITARS, TUNINGS } from '../engine/editor.js';
import { drumInfo, instrumentOf, soundOf } from '../engine/instruments.js';
import { DURATIONS } from '../engine/model.js';
import { tuningName } from '../engine/tuning.js';
import { packsFor } from '../engine/sound/engine.js';

const $ = (id) => document.getElementById(id);
const PADS = [[36, 'Kick', 'k'], [38, 'Snare', 's'], [42, 'Hi-hat', 'h'], [46, 'Open hat', 'o'], [49, 'Crash', 'c'], [51, 'Ride', 'r'], [50, 'High tom', '1'], [47, 'Mid tom', '2'], [43, 'Floor tom', '3'], [37, 'Side stick', 'x'], [44, 'Hat pedal', 'p'], [53, 'Bell', 'b']];
const TECHNIQUES = { h: 'legato', s: 'slide', b: 'bend', v: 'vibrato', p: 'palmMute', i: 'letRing', x: 'dead', n: 'harmonic', t: 'tie', a: 'accent' };

export class EditorUi {
  /**
   * @param {{ player: object, sheet: object, engine: object }} stage
   * @param {{ onChange?: () => void }} [options]
   */
  constructor({ player, sheet, engine }, { onChange = () => {} } = {}) {
    Object.assign(this, { player, sheet, engine, onChange, on: false, editor: null });
    $('drum-pads').innerHTML = PADS.map(([id, name, key]) => `<button type="button" data-do="toggleDrum" data-arg="${id}" title="${name} (${key.toUpperCase()})">${name}</button>`).join('');
    $('part-sound').innerHTML = Object.entries(GUITARS).map(([label, program]) => `<option value="${program}">${label}</option>`).join('');
    this._pads();

    document.addEventListener('click', (event) => this._click(event));
    document.addEventListener('keydown', (event) => this._key(event));
    const change = (id, run) => $(id).addEventListener('change', (event) => this.editor && run(event.target.value));
    change('bar-time', (value) => this.editor.setTimeSignature(...value.split('/').map(Number)));
    change('bar-tempo', (value) => Number(value) && this.editor.setTempo(Number(value)));
    change('bar-section', (value) => this.editor.setSection(value));
    change('bar-repeat', (value) => this.editor.setRepeatEnd(Number(value)));
    change('part-rename', (value) => this.editor.renamePart(value));
    change('part-tuning', (value) => this.editor.setTuning(value.split(',').map(Number)));
    change('part-sound', (value) => this.editor.setSound(Number(value)));
    player.on('state', () => this.show());
    player.on('tracks', () => {
      if (!this.editor || this.editor.trackIndex === player.trackIndex) return;
      this.editor.showPart(player.trackIndex);
    });
  }

  /** Takes a song that is already in the player. */
  edit(song) {
    const { player, sheet } = this;
    this.editor = new Editor(song, {
      trackIndex: player.trackIndex,
      onChange: () => {
        player.trackIndex = this.editor.trackIndex;
        sheet.trackIndex = this.editor.trackIndex;
        player.update();
        this.show();
        this.onChange();
      },
      onMove: () => this.show(),
      onRefuse: () => {
        sheet.caret.classList.remove('refuse');
        void sheet.caret.offsetWidth; // restart the animation
        sheet.caret.classList.add('refuse');
      },
      onNote: (note) => this._sound(note),
    });
    this.show();
  }

  setOn(on) {
    this.on = on;
    if (!on) this._menu(null);
    this.show();
  }

  /** A click on the sheet: the caret goes there, and so does the music. */
  tap({ mi, bi, row }) {
    if (this.on && this.editor.writable) this.editor.moveTo(mi, bi, row);
  }

  /** Lets the note be heard as it is written. */
  _sound({ string, fret, drum, dead }) {
    const { engine, editor, player } = this;
    if (player.playing) return;
    const { track, trackIndex } = editor;
    const note = drum !== undefined ? { drum, hit: drumInfo(drum) } : { midi: track.strings[string - 1] + (track.capo || 0) + fret, lane: string };
    const opened = engine.open();
    Promise.all([opened, engine.supply(packsFor([soundOf(track)]))])
      .then(() => engine.touch({ track: trackIndex, velocity: 0.8, seconds: dead ? 0.06 : 0.7, ...note }))
      .catch(() => {}); // play() will say what is wrong
  }

  /* ---------------- Keys ---------------- */

  _key(event) {
    const { editor, player } = this;
    if (!this.on || !editor || event.defaultPrevented) return;
    const el = event.target;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && el.type !== 'range') return;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const command = event.ctrlKey || event.metaKey;
    let run = null;
    if (command) {
      run = {
        z: () => (event.shiftKey ? editor.redo() : editor.undo()),
        y: () => editor.redo(),
        c: () => (window.getSelection().isCollapsed ? this.do('copy') : false),
        v: () => editor.paste(),
        Enter: () => editor.addBar(),
        ArrowRight: () => editor.stepBar(1),
        ArrowLeft: () => editor.stepBar(-1),
      }[key];
    } else if (!event.altKey) {
      const drums = editor.track.isPercussion;
      const pad = drums && PADS.find(([, , k]) => k === key);
      if (key === ' ' && !reachedByKey(el)) {
        if (el.closest('button')) el.blur(); // or Space presses it again
        run = () => player.toggle();
      }
      else if (pad) run = () => editor.toggleDrum(pad[0]);
      else if (!drums && /^\d$/.test(key)) run = () => editor.type(Number(key));
      else if (!drums && TECHNIQUES[key]) run = () => editor.toggle(TECHNIQUES[key]);
      else {
        run = {
          ArrowRight: () => editor.step(1),
          ArrowLeft: () => editor.step(-1),
          ArrowUp: () => editor.stepRow(-1),
          ArrowDown: () => editor.stepRow(1),
          Home: () => editor.moveTo(0),
          End: () => editor.moveTo(editor.song.masterBars.length - 1),
          Backspace: () => editor.clear(),
          Delete: () => editor.clear(),
          '.': () => editor.toggleDot(),
          '/': () => editor.toggleTriplet(),
          '+': () => this._length(1),
          '=': () => this._length(1),
          '-': () => this._length(-1),
          Escape: () => this._menu(null),
        }[key];
      }
    }
    if (!run || run() === false) return;
    event.preventDefault();
  }

  _length(by) {
    const at = DURATIONS.indexOf(this.editor.length.duration) + by;
    if (at >= 0 && at < DURATIONS.length - 1) this.editor.setDuration(DURATIONS[at]);
  }

  /* ---------------- Buttons ---------------- */

  _click(event) {
    if (!this.on || !this.editor) return;
    const button = event.target.closest('button');
    if (button && button.dataset.menu) return this._menu(button.dataset.menu);
    if (button && button.dataset.do) {
      const { do: name, arg } = button.dataset;
      this.do(name, /^\d+$/.test(arg) ? Number(arg) : arg);
      // The keyboard goes on writing after a click with the mouse.
      if (event.detail) button.blur();
      if (button.closest('.tools-menu') && ['addBar', 'copy', 'paste', 'deleteBar', 'addPart', 'deletePart'].includes(name)) this._menu(null);
    } else if (!event.target.closest('.tools-menu')) this._menu(null);
    return undefined;
  }

  do(name, arg) {
    const { editor, player } = this;
    if (name === 'copy') {
      const count = editor.copy(player.loop || undefined);
      this._help(`${count === 1 ? 'Bar' : `${count} bars`} copied. Go to another bar and paste.`);
    } else editor[name](arg);
  }

  _menu(name) {
    for (const id of ['bar', 'part']) {
      const open = id === name && $(`menu-${id}`).hidden;
      $(`menu-${id}`).hidden = !open;
      document.querySelector(`[data-menu="${id}"]`).setAttribute('aria-expanded', String(open));
    }
    $('dock').classList.toggle('menu-open', !$('menu-bar').hidden || !$('menu-part').hidden);
  }

  /** Keys on the screen for phones: frets, or drums. */
  _pads() {
    const moves = [['before', '←', 'Beat before'], ['after', '→', 'Next beat'], ['delete', '⌫', 'Delete the note'], ['bar', '+ Bar', 'Add a bar']];
    const key = ([value, text, label]) => `<button type="button" data-pad="${value}"${label ? ` aria-label="${label}"` : ''}>${text}</button>`;
    const fret = (n) => key([n, n]);
    const pad = (id, keys) => {
      const el = document.createElement('div');
      el.id = id;
      el.className = 'pad';
      el.hidden = true;
      el.innerHTML = keys.join('');
      $('dock').prepend(el);
      el.addEventListener('click', (event) => {
        const { pad: value } = event.target.closest('[data-pad]')?.dataset || {};
        const { editor } = this;
        if (!value || !editor) return;
        const move = { before: () => editor.step(-1), after: () => editor.step(1), delete: () => editor.clear(), bar: () => editor.addBar() }[value];
        if (move) move();
        else if (id === 'pad-drums') editor.toggleDrum(Number(value));
        else editor.type(Number(value));
      });
    };
    pad('pad-frets', [...[1, 2, 3, 4, 5].map(fret), ...moves.slice(0, 2).map(key), ...[6, 7, 8, 9, 0].map(fret), ...moves.slice(2).map(key)]);
    pad('pad-drums', [...PADS.map(([id, name]) => key([id, name])), ...moves.map(key)]);
  }

  /* ---------------- What is shown ---------------- */

  show() {
    const { editor, on, sheet, player } = this;
    if (!editor) return;
    const writing = on && editor.writable;
    sheet.host.classList.toggle('writing', writing && !player.playing);
    $('tools').hidden = !writing;
    $('tools-note').hidden = !on || editor.writable;
    $('tools-help').hidden = !writing;
    $('pad-frets').hidden = !writing || editor.track.isPercussion;
    $('pad-drums').hidden = !writing || !editor.track.isPercussion;
    if (!writing) {
      sheet.hideCaret();
      return;
    }
    const { caret, track, bar } = editor;
    const drums = track.isPercussion;
    const { kind, sound } = instrumentOf(track);
    sheet.setCaret(caret.mi, caret.bi, drums ? null : caret.row);
    sheet.scrollToBar(caret.mi);
    if (!player.playing) player.placeAt(caret.mi, editor.beat ? editor.beat.start : 0);
    for (const el of document.querySelectorAll('[data-for]')) {
      const need = el.dataset.for;
      el.hidden = (need === 'strings' && drums) || (need === 'drums' && !drums) || (need === 'guitar' && !['electric', 'nylon', 'steel'].includes(sound));
    }

    const { length, note, beat } = editor;
    for (const button of $('tools').querySelectorAll('[data-do]')) {
      const { do: name, arg } = button.dataset;
      let pressed = null;
      if (name === 'setDuration') pressed = length.duration === Number(arg);
      else if (name === 'toggleDot') pressed = Boolean(length.dots);
      else if (name === 'toggleTriplet') pressed = Boolean(length.tuplet);
      else if (name === 'toggle') pressed = Boolean(note && note[arg]);
      else if (name === 'toggleDrum') pressed = Boolean(beat && beat.notes.some((n) => n.drum === Number(arg)));
      else if (name === 'undo') button.disabled = !editor.past.length;
      else if (name === 'redo') button.disabled = !editor.future.length;
      if (pressed !== null) button.setAttribute('aria-pressed', String(pressed));
    }
    for (const button of $('pad-drums').children) button.setAttribute('aria-pressed', String(Boolean(beat && beat.notes.some((n) => n.drum === Number(button.dataset.pad)))));

    $('tools-bar').textContent = caret.mi + 1;
    const time = bar.timeSignature.join('/');
    const select = $('bar-time');
    if (![...select.options].some((o) => o.text === time)) select.add(new Option(time));
    select.value = time;
    $('bar-tempo').value = editor.tempo;
    $('bar-section').value = bar.section || '';
    $('bar-repeat').value = String(bar.repeatCount || 0);
    $('bar-repeat-start').setAttribute('aria-pressed', String(bar.repeatStart));
    $('part-rename').value = track.name;
    if (!drums) {
      const current = track.strings.join(',');
      const list = (TUNINGS[track.strings.length] || []).map((t) => t.join(','));
      if (!list.includes(current)) list.unshift(current);
      $('part-tuning').innerHTML = list.map((t) => `<option value="${t}">${tuningName(t.split(',').map(Number))}</option>`).join('');
      $('part-tuning').value = current;
      if (kind === 'electric' || kind === 'acoustic') $('part-sound').value = String(Object.values(GUITARS).includes(track.program) ? track.program : 25);
    }
    this._help();
  }

  _help(text) {
    const drums = this.editor.track.isPercussion;
    const touch = window.matchMedia('(pointer: coarse)').matches;
    const how = touch
      ? `${drums ? 'Tap a beat, then the drums that sound on it.' : 'Tap a string, then the number of the fret.'} Play starts from here.`
      : `${drums ? 'Click a beat, then press the drums that sound on it.' : 'Click a string and type the number of the fret.'} The arrow keys move, Space plays from here.`;
    $('tools-help').textContent = text || how;
  }
}
