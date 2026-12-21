/**
 * "Add Song" dashboard.
 *
 * A three-step form - song details, rig, tab - over one song record. It owns
 * the whole modal: step navigation, the rig editor (amp controls and
 * pedalboard), the live rig preview, validation, and the POST to /api/songs.
 *
 * The tab comes from one of:
 *   - a Guitar Pro file, parsed right here in the browser: title, artist,
 *     tempo, tuning, capo and tracks are filled in, and the first bars are
 *     previewed before anything is uploaded
 *   - the built-in editor, saved as GITARPLK's own 'gplk' JSON score
 *   - nothing ("rig only")
 *
 * Every part of a file is kept - guitars, bass, drums, keys - and plays in
 * the preview. The rig and tuning fields describe the main guitar part.
 *
 * Picklist contents (tunings, amps, cabs, pedals, amp knob names) come from
 * /api/rig/catalog so the form and the server agree on one vocabulary.
 */

import { parseGuitarPro } from '../engine/parser-gp.js';
import { TabRenderer } from '../engine/renderer.js';
import { TabEditor } from '../engine/editor.js';
import { Player } from '../engine/player.js';
import { serializeSong, midiToName, nameToMidi, buildTimeline, STANDARD_TUNING } from '../engine/model.js';
import { defaultTrack } from '../engine/player.js';
import { instrumentOf } from '../engine/instruments.js';
import { formatTime } from './ui-transport.js';
import { describe } from './ui-mixer.js';
import { partKinds } from './song-page.js';
import { adminToken, adminHeaders } from './admin.js';

const STEPS = ['tab-info', 'tab-rig', 'tab-score'];
const QUICK_IMPORT_TEXT = 'Drop .gp / .gpx / .gp5 / .gp4 / .gp3 here — title, artist, tempo, tuning and tracks are filled in for you.';

export class AddSongDashboard {
  /**
   * @param {object} options
   * @param {() => Promise<void>} options.onSaved - called after a successful save
   * @param {() => string[]} options.getArtists - existing artists, for autocomplete
   * @param {import('../engine/audio.js').BandAudio} [options.audio] - shared sound engine for "Listen"
   */
  constructor({ onSaved, getArtists, audio }) {
    this.onSaved = onSaved;
    this.getArtists = getArtists || (() => []);
    this.audio = audio;
    this.gpFileObject = null; // the chosen Guitar Pro File
    this.gpSong = null; // its parsed model
    this.gpShow = 0; // the part previewed (and opened in the editor)
    this.autoFilled = new Set(); // fields last written by the importer
    this.previewRenderer = null;
    this.editor = null;
    this.editorPlayer = null;

    this.catalog = null;
    this.pedals = []; // the chain being edited: { model, type, settings: [{knob, value}] }
    this.stepIndex = 0;
    this.isSaving = false;

    this.els = {
      modal: document.getElementById('add-song-modal'),
      steps: document.querySelectorAll('.step-item'),
      panes: document.querySelectorAll('.tab-content'),
      prev: document.getElementById('btn-prev-step'),
      next: document.getElementById('btn-next-step'),
      submit: document.getElementById('btn-submit-song'),
      error: document.getElementById('form-error'),

      artist: document.getElementById('new-artist'),
      artistOptions: document.getElementById('artist-options'),
      title: document.getElementById('new-title'),
      album: document.getElementById('new-album'),
      year: document.getElementById('new-year'),
      bpm: document.getElementById('new-bpm'),
      difficulty: document.getElementById('new-difficulty'),
      tuning: document.getElementById('new-tuning'),
      tuningPreview: document.getElementById('tuning-preview'),
      capo: document.getElementById('new-capo'),

      presetName: document.getElementById('new-preset-name'),
      guitarModel: document.getElementById('new-guitar-model'),
      guitarOptions: document.getElementById('guitar-options'),
      ampModel: document.getElementById('new-amp-model'),
      ampOptions: document.getElementById('amp-options'),
      cab: document.getElementById('new-cab'),
      cabOptions: document.getElementById('cab-options'),
      ampKnobs: document.getElementById('amp-knobs'),
      rigNotes: document.getElementById('new-rig-notes'),

      pedalSearch: document.getElementById('pedal-search'),
      pedalSuggestions: document.getElementById('pedal-suggestions'),
      addCustomPedal: document.getElementById('btn-add-custom-pedal'),
      pedalChain: document.getElementById('pedal-chain'),
      pedalEmpty: document.getElementById('pedal-empty'),

      gpDropzone: document.getElementById('gp-dropzone'),
      gpFile: document.getElementById('gp-file'),
      gpFileName: document.getElementById('gp-file-name'),
      gpSummary: document.getElementById('gp-summary'),
      gpFacts: document.getElementById('gp-facts'),
      gpTracks: document.getElementById('gp-tracks'),
      gpPreview: document.getElementById('gp-preview'),
      gpToEditor: document.getElementById('btn-gp-to-editor'),
      quickImport: document.getElementById('quick-import'),
      quickImportText: document.getElementById('quick-import-text'),

      pvAmp: document.getElementById('pv-amp'),
      pvKnobs: document.getElementById('pv-knobs'),
      pvCab: document.getElementById('pv-cab'),
      pvPedals: document.getElementById('pv-pedals'),
      pvTuning: document.getElementById('pv-tuning'),
      pvPreset: document.getElementById('pv-preset'),
    };
  }

  /** Fetches the catalog and wires every control. Safe to call once. */
  async init() {
    try {
      const response = await fetch('/api/rig/catalog');
      this.catalog = await response.json();
    } catch (error) {
      console.error('Could not load the rig catalog', error);
      this.catalog = { tunings: [], amps: [], cabs: [], pedals: [], ampKnobs: [] };
    }

    this._populatePicklists();
    this._buildAmpKnobs();
    this._bindChrome();
    this._bindRigEditor();
    this._bindScorePane();
    this._refreshPreview();
    return this;
  }

  /* ------------------------------------------------------------------ *
   * Setup
   * ------------------------------------------------------------------ */

  _populatePicklists() {
    const { tunings = [], amps = [], cabs = [] } = this.catalog;

    this.els.tuning.innerHTML = tunings
      .map((t, i) => `<option value="${i}">${escapeHtml(t.name)}</option>`)
      .join('');

    fillDatalist(this.els.ampOptions, amps);
    fillDatalist(this.els.cabOptions, cabs);
    fillDatalist(this.els.guitarOptions, [
      'Fender Stratocaster',
      'Fender Telecaster',
      'Fender Jaguar',
      'Fender Mustang',
      'Gibson Les Paul',
      'Gibson SG',
      'Dean ML',
      'G&L Rampage',
      'Ibanez RG',
      'Jackson Soloist',
      'Epiphone Les Paul',
    ]);
  }

  /** One labelled 0-10 slider per amp knob named in the catalog. */
  _buildAmpKnobs() {
    const knobs = this.catalog.ampKnobs || ['Gain', 'Bass', 'Mid', 'Treble'];

    this.els.ampKnobs.innerHTML = knobs
      .map(
        (knob) => `
        <div class="knob-control" data-knob="${escapeHtml(knob)}">
          <label for="knob-${slug(knob)}">${escapeHtml(knob)}</label>
          <input type="range" id="knob-${slug(knob)}" min="0" max="10" step="1" value="5">
          <output for="knob-${slug(knob)}">5</output>
        </div>`
      )
      .join('');

    this.els.ampKnobs.querySelectorAll('input[type="range"]').forEach((slider) => {
      slider.addEventListener('input', () => {
        slider.nextElementSibling.textContent = slider.value;
        this._refreshPreview();
      });
    });
  }

  _bindChrome() {
    const { els } = this;

    document.getElementById('btn-open-modal').addEventListener('click', () => this.open());
    document.getElementById('btn-close-modal').addEventListener('click', () => this.close());
    document.getElementById('btn-cancel-modal').addEventListener('click', () => this.close());

    // Click the backdrop (but not the window) to dismiss.
    els.modal.addEventListener('mousedown', (e) => {
      if (e.target === els.modal) this.close();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !els.modal.classList.contains('hidden')) this.close();
    });

    els.steps.forEach((step, index) => {
      step.addEventListener('click', () => this._goToStep(index));
    });
    els.prev.addEventListener('click', () => this._goToStep(this.stepIndex - 1));
    els.next.addEventListener('click', () => this._goToStep(this.stepIndex + 1));
    els.submit.addEventListener('click', () => this._submit());

    // Tuning drives the pitch preview shown under the select.
    els.tuning.addEventListener('change', () => {
      const tuning = this._selectedTuning();
      els.tuningPreview.textContent = tuning ? tuning.pitches.join(' ') : '—';
      this._refreshPreview();
    });

    // Suggest a preset name from the artist, so the field is rarely empty.
    els.artist.addEventListener('blur', () => {
      if (!els.presetName.value.trim() && els.artist.value.trim()) {
        els.presetName.value = `${els.artist.value.trim()} tone`;
        this._refreshPreview();
      }
    });
  }

  _bindRigEditor() {
    const { els } = this;

    [els.presetName, els.ampModel, els.cab, els.guitarModel].forEach((input) => {
      input.addEventListener('input', () => this._refreshPreview());
    });

    // Pedal search: filter the catalog as the user types.
    els.pedalSearch.addEventListener('input', () => this._renderPedalSuggestions());
    els.pedalSearch.addEventListener('focus', () => this._renderPedalSuggestions());
    els.pedalSearch.addEventListener('blur', () => {
      // Delay so a click on a suggestion registers before the list closes.
      setTimeout(() => els.pedalSuggestions.classList.remove('open'), 150);
    });

    els.addCustomPedal.addEventListener('click', () => {
      this._addPedal({ model: '', type: 'Overdrive', knobs: [] });
    });
  }

  _bindScorePane() {
    const { els } = this;

    document.querySelectorAll('input[name="score-format"]').forEach((radio) => {
      radio.addEventListener('change', () => this._showFormat(radio.value));
    });

    const browse = () => els.gpFile.click();
    for (const zone of [els.gpDropzone, els.quickImport]) {
      zone.addEventListener('click', browse);
      zone.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          browse();
        }
      });
    }
    // Dropping a file anywhere on the modal imports it.
    const setDragging = (on) => {
      els.gpDropzone.classList.toggle('dragging', on);
      els.quickImport.classList.toggle('dragging', on);
    };
    els.modal.addEventListener('dragover', (e) => {
      if (!e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
      e.preventDefault();
      setDragging(true);
    });
    els.modal.addEventListener('dragleave', (e) => {
      if (!els.modal.contains(e.relatedTarget)) setDragging(false);
    });
    els.modal.addEventListener('drop', (e) => {
      if (!e.dataTransfer || !e.dataTransfer.files.length) return;
      e.preventDefault();
      setDragging(false);
      this.importFile(e.dataTransfer.files[0]);
    });
    els.gpFile.addEventListener('change', () => {
      if (els.gpFile.files.length) this.importFile(els.gpFile.files[0]);
    });

    els.gpToEditor.addEventListener('click', () => {
      if (!this.gpSong) return;
      const editor = this._ensureEditor();
      editor.load(this.gpSong, this.gpShow);
      document.querySelector('input[name="score-format"][value="gplk"]').checked = true;
      this._showFormat('gplk');
    });

    // Keep the editor in step with the tuning and tempo of step 1.
    els.tuning.addEventListener('change', () => {
      if (this.editor && this.editor.song) this.editor.setTuning(this._tuningMidis());
    });
    els.bpm.addEventListener('change', () => {
      if (this.editor && this.editor.song) this.editor.setTempo(Number(els.bpm.value) || 120);
    });
  }

  _showFormat(format) {
    document.querySelectorAll('.format-pane').forEach((pane) => {
      pane.classList.toggle('active', pane.dataset.format === format);
    });
    if (format === 'gplk') {
      const editor = this._ensureEditor();
      if (!editor.song) {
        editor.newSong({
          title: this.els.title.value.trim(),
          artist: this.els.artist.value.trim(),
          tempo: Number(this.els.bpm.value) || 120,
          strings: this._tuningMidis(),
        });
      }
      requestAnimationFrame(() => {
        editor.renderer.relayout();
        editor._showCaret();
      });
    }
    if (format === 'gp' && this.previewRenderer) requestAnimationFrame(() => this.previewRenderer.relayout());
    this._clearError();
  }

  /** Open-string MIDI pitches (high → low) of the tuning picked in step 1. */
  _tuningMidis() {
    const tuning = this._selectedTuning();
    const midis = tuning ? tuning.pitches.map(nameToMidi).filter((m) => m !== null) : [];
    return midis.length >= 6 ? midis : STANDARD_TUNING.slice();
  }

  _ensureEditor() {
    if (this.editor) return this.editor;
    this.editor = new TabEditor({
      viewport: document.getElementById('editor-viewport'),
      toolbar: document.querySelector('.editor-toolbar'),
      keypad: document.getElementById('editor-keypad'),
      position: document.getElementById('ed-position'),
      fill: document.getElementById('ed-fill'),
      trackSelect: document.getElementById('ed-track'),
    });
    const listen = document.getElementById('ed-play');
    listen.addEventListener('click', () => {
      if (!this.audio || !this.editor.song) return;
      if (!this.editorPlayer) {
        this.editorPlayer = new Player({ renderer: this.editor.renderer, audio: this.audio });
        this.editorPlayer.on('state', (state) => {
          listen.textContent = state === 'playing' ? '■ Stop' : '▶ Listen';
          if (state === 'ready') this.editor._showCaret();
        });
      }
      const p = this.editorPlayer;
      if (p.state === 'playing') {
        p.stop();
        return;
      }
      const { mi, bi } = this.editor.caret;
      const top = this.editor.els.viewport.scrollTop;
      p.load(this.editor.song);
      this.editor.els.viewport.scrollTop = top;
      p.playFrom(mi, bi);
    });
    return this.editor;
  }

  /** Parses a Guitar Pro file in the browser and fills the form from it. */
  async importFile(file) {
    const { els } = this;
    this._clearError();
    els.gpFileName.textContent = `Reading ${file.name}…`;
    try {
      const song = await parseGuitarPro(await file.arrayBuffer());
      if (!song.tracks.length) throw new Error('it has no tracks');
      this.gpFileObject = file;
      this.gpSong = song;
      this.gpShow = defaultTrack(song);
      this._autofill(song, song.tracks[this.gpShow]);
      this._renderGpSummary(song);
      this._renderPreview(song, this.gpShow);

      document.querySelector('input[name="score-format"][value="gp"]').checked = true;
      this._showFormat('gp');
      els.gpFileName.textContent = file.name;
      els.gpFileName.classList.add('has-file');
      els.quickImport.classList.add('has-file');
      els.quickImportText.textContent = `${file.name} — ${partsSummary(song)}, ${song.masterBars.length} bars. Check the details below; the preview is in step 3.`;
    } catch (error) {
      this.gpFileObject = null;
      this.gpSong = null;
      els.gpFileName.textContent = 'No file chosen';
      els.gpFileName.classList.remove('has-file');
      els.quickImport.classList.remove('has-file');
      els.gpSummary.classList.add('hidden');
      els.gpPreview.classList.add('hidden');
      this._showError(`Could not read ${file.name}: ${error.message}`);
    }
  }

  /** Fills empty (or previously auto-filled) fields from the file. */
  _autofill(song, track) {
    const { els } = this;
    const fill = (input, value) => {
      if (value === undefined || value === null || value === '') return;
      if (input.value.trim() && !this.autoFilled.has(input)) return;
      input.value = String(value);
      this.autoFilled.add(input);
    };
    fill(els.title, song.title);
    fill(els.artist, song.artist);
    fill(els.album, song.album);
    // Number fields always carry a default, so these follow the file.
    els.bpm.value = String(Math.round(song.tempo));
    els.capo.value = String(track.capo || 0);

    // Tuning (of a guitar part): match a catalog entry by pitch, else add the file's own.
    if (!track.strings || track.strings.length < 6) {
      if (!els.presetName.value.trim() && song.artist) els.presetName.value = `${song.artist} tone`;
      this._refreshPreview();
      return;
    }
    const names = track.strings.map(midiToName);
    const tunings = this.catalog.tunings;
    let index = tunings.findIndex(
      (t) => t.pitches.length === names.length && t.pitches.every((p, i) => nameToMidi(p) === track.strings[i])
    );
    if (index < 0) {
      const label = names.slice().reverse().map((n) => n.replace(/-?\d+$/, '')).join(' ');
      tunings.push({ name: `From file (${label})`, pitches: names, custom: true });
      index = tunings.length - 1;
      const option = document.createElement('option');
      option.value = String(index);
      option.textContent = tunings[index].name;
      els.tuning.appendChild(option);
    }
    els.tuning.value = String(index);
    els.tuningPreview.textContent = tunings[index].pitches.join(' ');
    if (!els.presetName.value.trim() && song.artist) els.presetName.value = `${song.artist} tone`;
    this._refreshPreview();
  }

  _renderGpSummary(song) {
    const { els } = this;
    const facts = [
      ['Format', { gp345: 'Guitar Pro 3–5', gpx: 'Guitar Pro 6', gp7: 'Guitar Pro 7+' }[song.sourceFormat] || 'Guitar Pro'],
      ['Bars', song.masterBars.length],
      ['Tempo', `${Math.round(song.tempo)} BPM`],
      ['Length', formatTime(buildTimeline(song).duration)],
    ];
    els.gpFacts.innerHTML = facts
      .map(([k, v]) => `<div><span>${escapeHtml(k)}</span><b>${escapeHtml(v)}</b></div>`)
      .join('');
    const rows = song.tracks.map((track, i) => {
      const info = instrumentOf(track);
      return `<li><button type="button" data-track="${i}" aria-pressed="${i === this.gpShow}" style="--kind:${info.color}">
        <svg aria-hidden="true"><use href="#i-${info.kind}"/></svg>
        <span>${escapeHtml(track.name || `Track ${i + 1}`)}</span><small>${escapeHtml(describe(track, info))}</small></button></li>`;
    });
    els.gpTracks.innerHTML = `<p class="gp-tracks-hint">All ${song.tracks.length} part${song.tracks.length === 1 ? '' : 's'} are kept. Tap one to preview it.</p><ul>${rows.join('')}</ul>`;
    els.gpTracks.querySelectorAll('[data-track]').forEach((button) => {
      button.addEventListener('click', () => {
        this.gpShow = Number(button.dataset.track);
        els.gpTracks.querySelectorAll('[data-track]').forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
        this._renderPreview(this.gpSong, this.gpShow);
      });
    });
    els.gpSummary.classList.remove('hidden');
  }

  _renderPreview(song, trackIndex) {
    const { els } = this;
    els.gpPreview.classList.remove('hidden');
    if (!this.previewRenderer) this.previewRenderer = new TabRenderer(els.gpPreview, { maxMeasures: 12 });
    this.previewRenderer.setSong(song, trackIndex);
    els.gpPreview.scrollTop = 0;
  }

  /* ------------------------------------------------------------------ *
   * Pedalboard
   * ------------------------------------------------------------------ */

  _renderPedalSuggestions() {
    const query = this.els.pedalSearch.value.trim().toLowerCase();
    const all = this.catalog.pedals || [];
    const matches = (query
      ? all.filter(
          (p) => p.model.toLowerCase().includes(query) || p.type.toLowerCase().includes(query)
        )
      : all
    ).slice(0, 8);

    if (matches.length === 0) {
      this.els.pedalSuggestions.classList.remove('open');
      return;
    }

    this.els.pedalSuggestions.innerHTML = matches
      .map(
        (pedal) => `
        <button type="button" class="pedal-suggestion" data-model="${escapeHtml(pedal.model)}">
          <span class="ps-name">${escapeHtml(pedal.model)}</span>
          <span class="ps-type">${escapeHtml(pedal.type)}</span>
        </button>`
      )
      .join('');
    this.els.pedalSuggestions.classList.add('open');

    this.els.pedalSuggestions.querySelectorAll('.pedal-suggestion').forEach((button) => {
      button.addEventListener('click', () => {
        const pedal = all.find((p) => p.model === button.dataset.model);
        if (pedal) this._addPedal(pedal);
        this.els.pedalSearch.value = '';
        this.els.pedalSuggestions.classList.remove('open');
      });
    });
  }

  /** @param {{model: string, type: string, knobs?: string[]}} pedal */
  _addPedal(pedal) {
    this.pedals.push({
      model: pedal.model || '',
      type: pedal.type || 'Utility',
      settings: (pedal.knobs || []).map((knob) => ({ knob, value: '' })),
    });
    this._renderPedalChain();
    this._refreshPreview();
  }

  _renderPedalChain() {
    const { pedalChain, pedalEmpty } = this.els;
    const types = this.catalog.pedalTypes || ['Overdrive', 'Distortion', 'Utility'];

    pedalEmpty.classList.toggle('hidden', this.pedals.length > 0);
    pedalChain.innerHTML = '';

    this.pedals.forEach((pedal, index) => {
      const card = document.createElement('div');
      card.className = 'pedal-card';
      card.innerHTML = `
        <div class="pedal-card-head">
          <span class="pedal-index">${index + 1}</span>
          <input class="pedal-model" type="text" value="${escapeHtml(pedal.model)}"
                 placeholder="Pedal name">
          <select class="pedal-type">
            ${types
              .map(
                (t) =>
                  `<option${t === pedal.type ? ' selected' : ''}>${escapeHtml(t)}</option>`
              )
              .join('')}
          </select>
          <div class="pedal-card-actions">
            <button type="button" class="icon-btn pedal-up" title="Move earlier in the chain"
                    ${index === 0 ? 'disabled' : ''}>↑</button>
            <button type="button" class="icon-btn pedal-down" title="Move later in the chain"
                    ${index === this.pedals.length - 1 ? 'disabled' : ''}>↓</button>
            <button type="button" class="icon-btn danger pedal-remove" title="Remove">×</button>
          </div>
        </div>
        <div class="pedal-knobs"></div>
        <button type="button" class="sm-btn ghost pedal-add-knob">+ knob</button>
      `;

      const knobsHost = card.querySelector('.pedal-knobs');
      pedal.settings.forEach((setting, knobIndex) => {
        knobsHost.appendChild(this._buildKnobRow(index, knobIndex, setting));
      });

      card.querySelector('.pedal-model').addEventListener('input', (e) => {
        pedal.model = e.target.value;
        this._refreshPreview();
      });
      card.querySelector('.pedal-type').addEventListener('change', (e) => {
        pedal.type = e.target.value;
        this._refreshPreview();
      });
      card.querySelector('.pedal-remove').addEventListener('click', () => {
        this.pedals.splice(index, 1);
        this._renderPedalChain();
        this._refreshPreview();
      });
      card.querySelector('.pedal-up').addEventListener('click', () => this._movePedal(index, -1));
      card.querySelector('.pedal-down').addEventListener('click', () => this._movePedal(index, 1));
      card.querySelector('.pedal-add-knob').addEventListener('click', () => {
        pedal.settings.push({ knob: '', value: '' });
        this._renderPedalChain();
      });

      pedalChain.appendChild(card);
    });
  }

  _buildKnobRow(pedalIndex, knobIndex, setting) {
    const row = document.createElement('div');
    row.className = 'pedal-knob-row';
    row.innerHTML = `
      <input class="pk-name" type="text" value="${escapeHtml(setting.knob)}" placeholder="Knob">
      <input class="pk-value" type="text" value="${escapeHtml(setting.value)}" placeholder="Value">
      <button type="button" class="icon-btn danger pk-remove" title="Remove knob">×</button>
    `;

    row.querySelector('.pk-name').addEventListener('input', (e) => {
      setting.knob = e.target.value;
    });
    row.querySelector('.pk-value').addEventListener('input', (e) => {
      setting.value = e.target.value;
    });
    row.querySelector('.pk-remove').addEventListener('click', () => {
      this.pedals[pedalIndex].settings.splice(knobIndex, 1);
      this._renderPedalChain();
    });

    return row;
  }

  _movePedal(index, delta) {
    const target = index + delta;
    if (target < 0 || target >= this.pedals.length) return;
    const [pedal] = this.pedals.splice(index, 1);
    this.pedals.splice(target, 0, pedal);
    this._renderPedalChain();
    this._refreshPreview();
  }

  /* ------------------------------------------------------------------ *
   * Live preview
   * ------------------------------------------------------------------ */

  _refreshPreview() {
    const { els } = this;
    const rig = this._collectRig();
    const tuning = this._selectedTuning();

    els.pvAmp.textContent = rig.amp.model || 'Custom Tube Amp';
    els.pvCab.textContent = rig.cab || '';
    els.pvPreset.textContent = rig.preset || '—';
    els.pvTuning.textContent = tuning ? tuning.name : '—';

    els.pvKnobs.innerHTML = Object.entries(rig.amp.settings)
      .map(
        ([knob, value]) =>
          `<div class="knob-unit" style="--v:${Number(value) || 0}"><i class="knob-dial" aria-hidden="true"></i><strong>${value}</strong><span>${escapeHtml(knob)}</span></div>`
      )
      .join('');

    const named = rig.pedals.filter((p) => p.model);
    els.pvPedals.innerHTML = named.length
      ? named
          .map((p) => `<div class="pedal-row" data-type="${escapeHtml(String(p.type || '').toLowerCase())}"><span class="pedal-name">${escapeHtml(p.model)}</span></div>`)
          .join('')
      : '<span class="muted-note">No pedals, straight into the amp</span>';
  }

  /* ------------------------------------------------------------------ *
   * Step navigation
   * ------------------------------------------------------------------ */

  _goToStep(index) {
    const clamped = Math.min(STEPS.length - 1, Math.max(0, index));
    this.stepIndex = clamped;

    this.els.steps.forEach((step, i) => {
      step.classList.toggle('active', i === clamped);
      step.classList.toggle('done', i < clamped);
    });
    this.els.panes.forEach((pane) => {
      pane.classList.toggle('active', pane.id === STEPS[clamped]);
    });

    this.els.prev.disabled = clamped === 0;
    this.els.next.disabled = clamped === STEPS.length - 1;
    this._clearError();
  }

  /* ------------------------------------------------------------------ *
   * Open / close
   * ------------------------------------------------------------------ */

  /** @param {{artist?: string, title?: string}} [prefill] */
  open(prefill = {}) {
    fillDatalist(this.els.artistOptions, unique(this.getArtists()));
    if (prefill.artist) this.els.artist.value = prefill.artist;
    if (prefill.title) this.els.title.value = prefill.title;

    this.els.modal.classList.remove('hidden');
    this._goToStep(0);
    this._refreshPreview();
    this.els.artist.focus();
  }

  close() {
    this.els.modal.classList.add('hidden');
    if (this.editorPlayer) this.editorPlayer.stop({ silent: true });
    this._clearError();
  }

  _reset() {
    const { els } = this;
    [
      els.artist, els.title, els.album, els.year,
      els.presetName, els.guitarModel, els.ampModel, els.cab,
      els.rigNotes, els.pedalSearch,
    ].forEach((input) => {
      input.value = '';
    });
    this.autoFilled.clear();

    els.bpm.value = '120';
    els.capo.value = '0';
    els.difficulty.value = 'Intermediate';
    els.tuning.selectedIndex = 0;
    els.tuningPreview.textContent = (this._selectedTuning() || { pitches: [] }).pitches.join(' ');
    els.gpFile.value = '';
    this.gpFileObject = null;
    this.gpSong = null;
    els.gpFileName.textContent = 'No file chosen';
    els.gpFileName.classList.remove('has-file');
    els.quickImport.classList.remove('has-file');
    els.quickImportText.textContent = QUICK_IMPORT_TEXT;
    els.gpSummary.classList.add('hidden');
    els.gpPreview.classList.add('hidden');
    if (this.editorPlayer) this.editorPlayer.stop({ silent: true });
    if (this.editor) this.editor.song = null;
    // Drop tunings that only existed for the last imported file.
    this.catalog.tunings = this.catalog.tunings.filter((t) => !t.custom);
    [...els.tuning.options].forEach((o) => {
      if (Number(o.value) >= this.catalog.tunings.length) o.remove();
    });

    document.querySelector('input[name="score-format"][value="gp"]').checked = true;
    document.querySelectorAll('.format-pane').forEach((pane) => {
      pane.classList.toggle('active', pane.dataset.format === 'gp');
    });

    this.pedals = [];
    this._renderPedalChain();
    this.els.ampKnobs.querySelectorAll('input[type="range"]').forEach((slider) => {
      slider.value = '5';
      slider.nextElementSibling.textContent = '5';
    });
    this._refreshPreview();
  }

  /* ------------------------------------------------------------------ *
   * Collecting and saving
   * ------------------------------------------------------------------ */

  _selectedTuning() {
    const tunings = this.catalog.tunings || [];
    return tunings[Number(this.els.tuning.value)] || tunings[0] || null;
  }

  _collectRig() {
    const settings = {};
    this.els.ampKnobs.querySelectorAll('.knob-control').forEach((control) => {
      settings[control.dataset.knob] = Number(control.querySelector('input').value);
    });

    return {
      preset: this.els.presetName.value.trim(),
      guitar: this.els.guitarModel.value.trim(),
      amp: { model: this.els.ampModel.value.trim(), settings },
      cab: this.els.cab.value.trim(),
      pedals: this.pedals
        .filter((p) => p.model.trim())
        .map((p) => ({
          model: p.model.trim(),
          type: p.type,
          // Drop half-filled knob rows so the saved record stays clean.
          settings: Object.fromEntries(
            p.settings
              .filter((s) => s.knob.trim() && s.value.trim())
              .map((s) => [s.knob.trim(), s.value.trim()])
          ),
        })),
      notes: this.els.rigNotes.value.trim(),
    };
  }

  _collectMeta() {
    const tuning = this._selectedTuning();
    return {
      title: this.els.title.value.trim(),
      artist: this.els.artist.value.trim(),
      album: this.els.album.value.trim(),
      year: this.els.year.value ? Number(this.els.year.value) : null,
      bpm: Number(this.els.bpm.value) || 120,
      difficulty: this.els.difficulty.value,
      tuning: tuning ? tuning.name : 'Standard (E A D G B E)',
      tuningPitches: tuning ? tuning.pitches : undefined,
      capo: Number(this.els.capo.value) || 0,
      rig: this._collectRig(),
    };
  }

  /** Kinds of part (guitar, bass, drums…) in the score being saved, for the song tiles. */
  _kinds(format) {
    if (format === 'gp' && this.gpSong) return partKinds(this.gpSong);
    if (format === 'gplk' && this.editor && this.editor.song) return partKinds(this.editor.song);
    return undefined;
  }

  async _submit() {
    if (this.isSaving) return;

    const format = document.querySelector('input[name="score-format"]:checked').value;
    const meta = { ...this._collectMeta(), kinds: this._kinds(format) };
    // The server publishes it as approved only if the admin token checks out.
    if (adminToken()) meta.status = 'approved';

    if (!meta.artist || !meta.title) {
      this._goToStep(0);
      return this._showError('Artist and song title are both required.');
    }

    let request;

    if (format === 'gp') {
      if (!this.gpFileObject) {
        this._goToStep(2);
        return this._showError('Choose a Guitar Pro file, or switch to "Rig only" to save the gear on its own.');
      }
      const body = new FormData();
      body.append('score', this.gpFileObject);
      body.append('meta', JSON.stringify(meta));
      request = { method: 'POST', body, headers: adminHeaders() };
    } else {
      const payload = { ...meta, source: { format } };
      if (format === 'gplk') {
        if (!this.editor || !this.editor.song || this.editor.noteCount === 0) {
          this._goToStep(2);
          return this._showError('The editor has no notes yet — tap the tab and type a fret number.');
        }
        const song = this.editor.song;
        song.title = meta.title;
        song.artist = meta.artist;
        song.tempo = meta.bpm;
        payload.source.data = serializeSong(song);
      }
      request = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...adminHeaders() },
        body: JSON.stringify(payload),
      };
    }

    this._setSaving(true);
    try {
      const response = await fetch('/api/songs', request);
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        return this._showError(body.error || `Save failed (${response.status})`);
      }
      this._reset();
      this.close();
      await this.onSaved(body);
    } catch (error) {
      this._showError(`Save failed: ${error.message}`);
    } finally {
      this._setSaving(false);
    }
  }

  _setSaving(saving) {
    this.isSaving = saving;
    this.els.submit.disabled = saving;
    this.els.submit.textContent = saving ? 'Saving…' : 'Save song';
  }

  _showError(message) {
    this.els.error.textContent = message;
    this.els.error.classList.remove('hidden');
  }

  _clearError() {
    this.els.error.classList.add('hidden');
  }
}

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

/** "2 guitars, bass, drums" */
function partsSummary(song) {
  const counts = new Map();
  for (const track of song.tracks) {
    const { kind } = instrumentOf(track);
    const name = kind === 'electric' || kind === 'acoustic' ? 'guitar' : { drums: 'drums', bass: 'bass', keys: 'keys', voice: 'vocals' }[kind] || kind;
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  return [...counts]
    .map(([name, n]) => (n === 1 ? name : { guitar: `${n} guitars`, bass: `${n} basses` }[name] || `${n}× ${name}`))
    .join(', ');
}

function fillDatalist(datalist, values) {
  if (!datalist) return;
  datalist.innerHTML = values.map((v) => `<option value="${escapeHtml(v)}">`).join('');
}

function unique(values) {
  return [...new Set(values.filter(Boolean))].sort();
}

/** Makes a string safe for use in an id/for attribute. */
function slug(text) {
  return String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

function escapeHtml(text) {
  return String(text ?? '').replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]
  );
}
