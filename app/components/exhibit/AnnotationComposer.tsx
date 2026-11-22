'use client';
import { useId, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { Annotation, AnnotationKind, Fragment } from '@/lib/data/schema';
import { ANNOTATION_KINDS, KIND_LABELS, displayTitle } from '@/lib/annotations';
import { formatArea, formatLength } from '@/lib/scene/surface';
import { mdcToUnicode } from '@/lib/editor/mdc';
import Hieroglyphs from './Hieroglyphs';
import type { SurfaceEditor } from './useSurfaceEditor';

type Script = 'mdc' | 'unicode';
type FragmentDraft = {
  script: Script;
  glyphs: string;
  transliteration: string;
  translation: string;
};

const blankFragment = (): FragmentDraft => ({
  script: 'mdc',
  glyphs: '',
  transliteration: '',
  translation: '',
});

/** Hieroglyphs are stored as Unicode; MdC input is converted, with unknown codes reported. */
function glyphsOf(f: FragmentDraft) {
  return f.script === 'mdc' ? mdcToUnicode(f.glyphs) : { unicode: f.glyphs.trim(), unknown: [] };
}

const toFragment = (f: FragmentDraft): Fragment => ({
  hieroglyphs: '',
  hieroglyphUnicode: glyphsOf(f).unicode,
  transliteration: f.transliteration.trim(),
  translation: f.translation.trim(),
});

const KIND_HELP: Record<AnnotationKind, string> = {
  inscription: 'A passage of text on the surface, read in interlinear layers.',
  interpretation: 'A note or story about what the region shows.',
  vocabulary: 'A single word, with its transliteration as the title.',
};

/**
 * Writes an annotation for a newly closed region: either a new entry with interlinear
 * fragments (hieroglyphs, transliteration, translation), or another location of an
 * entry that already exists. The hieroglyphs preview uses the same renderer as reading.
 */
export default function AnnotationComposer({
  editor,
  entries,
  rendererReady,
  rendererFailed,
}: {
  editor: SurfaceEditor;
  entries: Annotation[];
  rendererReady: boolean;
  rendererFailed: boolean;
}) {
  const id = useId();
  const [mode, setMode] = useState<'new' | 'existing'>('new');
  const [kind, setKind] = useState<AnnotationKind>('inscription');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [fragments, setFragments] = useState<FragmentDraft[]>([blankFragment()]);
  const [existing, setExisting] = useState(entries[0]?.id ?? '');
  const m = editor.measurement;

  const update = (i: number, patch: Partial<FragmentDraft>) =>
    setFragments((all) => all.map((f, j) => (j === i ? { ...f, ...patch } : f)));

  const filled = fragments
    .map(toFragment)
    .filter((f) => f.hieroglyphs || f.hieroglyphUnicode || f.transliteration || f.translation);
  const canSave = mode === 'existing' ? !!existing : title.trim().length > 0;

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSave) return;
    if (mode === 'existing') return editor.saveToEntry(existing);
    editor.saveAsEntry({
      kind,
      title: title.trim(),
      description: description.trim(),
      fragments: filled,
    });
  };

  return (
    <aside className="reading-panel composer" aria-labelledby={`${id}-title`}>
      <header className="object-label">
        <p className="object-label__accession">New region</p>
        <h1 id={`${id}-title`}>Annotate this region</h1>
        <dl>
          <div>
            <dt>Perimeter</dt>
            <dd>{formatLength(m.length, editor.calibration)}</dd>
          </div>
          <div>
            <dt>Area</dt>
            <dd>{formatArea(m.area, editor.calibration)}</dd>
          </div>
          <div>
            <dt>Vertices</dt>
            <dd>
              {m.points} picked · {editor.path.length - 1} on surface
            </dd>
          </div>
        </dl>
      </header>

      <form className="composer__form" onSubmit={save}>
        <div className="segmented" role="group" aria-label="Attach region to">
          <button type="button" aria-pressed={mode === 'new'} onClick={() => setMode('new')}>
            New entry
          </button>
          <button
            type="button"
            aria-pressed={mode === 'existing'}
            onClick={() => setMode('existing')}
            disabled={!entries.length}
          >
            Add location to entry
          </button>
        </div>

        {mode === 'existing' ? (
          <label className="field">
            <span className="field__label">Entry</span>
            <select value={existing} onChange={(e) => setExisting(e.target.value)}>
              {ANNOTATION_KINDS.map((k) => (
                <optgroup key={k} label={KIND_LABELS[k]}>
                  {entries
                    .filter((e) => e.kind === k)
                    .map((e) => (
                      <option key={e.id} value={e.id}>
                        {displayTitle(e) || e.id} ({e.areaIds.length} location
                        {e.areaIds.length === 1 ? '' : 's'})
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </label>
        ) : (
          <>
            <fieldset className="field">
              <legend className="field__label">Type</legend>
              <div className="chips">
                {ANNOTATION_KINDS.map((k) => (
                  <button
                    type="button"
                    key={k}
                    aria-pressed={kind === k}
                    onClick={() => setKind(k)}
                  >
                    {KIND_LABELS[k]}
                  </button>
                ))}
              </div>
              <p className="composer__help">{KIND_HELP[kind]}</p>
            </fieldset>

            <label className="field">
              <span className="field__label">
                {kind === 'vocabulary' ? 'Word (transliteration)' : 'Title'}
              </span>
              <input
                className={`text-input${kind === 'vocabulary' ? ' translit' : ''}`}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={kind === 'vocabulary' ? 'e.g. ḥtp' : 'e.g. Lid, left column'}
                required
                autoFocus
              />
            </label>

            <label className="field">
              <span className="field__label">
                {kind === 'vocabulary' ? 'Gloss and notes' : 'Note'}
              </span>
              <textarea
                className="text-input"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Commentary, parallels, condition, references"
              />
            </label>

            {fragments.map((f, i) => {
              const fragment = toFragment(f);
              const { unknown } = glyphsOf(f);
              return (
                <fieldset className="composer__fragment" key={i}>
                  <legend className="field__label">
                    Fragment {String(i + 1).padStart(2, '0')}
                    {fragments.length > 1 && (
                      <button
                        type="button"
                        className="icon-button icon-button--small"
                        onClick={() => setFragments((all) => all.filter((_, j) => j !== i))}
                        aria-label={`Remove fragment ${i + 1}`}
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </legend>
                  <label className="field">
                    <span className="field__row">
                      <span className="field__label">Hieroglyphs</span>
                      <select
                        className="select select--inline"
                        aria-label="Hieroglyph encoding"
                        value={f.script}
                        onChange={(e) => update(i, { script: e.target.value as Script })}
                      >
                        <option value="mdc">Manuel de Codage</option>
                        <option value="unicode">Unicode</option>
                      </select>
                    </span>
                    <input
                      className={`text-input${f.script === 'mdc' ? ' mono' : ''}`}
                      value={f.glyphs}
                      onChange={(e) => update(i, { glyphs: e.target.value })}
                      placeholder={f.script === 'mdc' ? 'e.g. R4:t*p-di-sw-t' : '𓊵𓏏𓊪'}
                      spellCheck={false}
                      aria-describedby={`${id}-glyphs-${i}`}
                    />
                    <span className="composer__help" id={`${id}-glyphs-${i}`}>
                      {f.script === 'mdc' ? (
                        unknown.length ? (
                          <span className="composer__error">
                            Unknown sign{unknown.length > 1 ? 's' : ''}: {unknown.join(', ')}
                          </span>
                        ) : (
                          <>
                            Gardiner codes or phonetic values. <kbd>-</kbd> next group, <kbd>:</kbd>{' '}
                            stack, <kbd>*</kbd> side by side, <kbd>( )</kbd> group.
                          </>
                        )
                      ) : (
                        'Paste Unicode hieroglyphs, with format controls if needed.'
                      )}
                    </span>
                  </label>
                  <label className="field">
                    <span className="field__label">Transliteration</span>
                    <input
                      className="text-input translit"
                      value={f.transliteration}
                      onChange={(e) => update(i, { transliteration: e.target.value })}
                      placeholder="ḥtp dj nswt"
                      spellCheck={false}
                    />
                  </label>
                  <label className="field">
                    <span className="field__label">Translation</span>
                    <textarea
                      className="text-input"
                      rows={2}
                      value={f.translation}
                      onChange={(e) => update(i, { translation: e.target.value })}
                      placeholder="An offering which the king gives"
                    />
                  </label>
                  {(fragment.hieroglyphs ||
                    fragment.hieroglyphUnicode ||
                    fragment.transliteration) && (
                    <div className="composer__preview fragment" aria-label="Preview">
                      {(fragment.hieroglyphs || fragment.hieroglyphUnicode) && (
                        <Hieroglyphs
                          value={fragment.hieroglyphs}
                          unicode={fragment.hieroglyphUnicode}
                          label={fragment.transliteration || fragment.translation}
                          ready={rendererReady}
                          unavailable={rendererFailed}
                          compose
                        />
                      )}
                      {fragment.transliteration && (
                        <p className="transliteration">{fragment.transliteration}</p>
                      )}
                      {fragment.translation && (
                        <p className="translation">{fragment.translation}</p>
                      )}
                    </div>
                  )}
                </fieldset>
              );
            })}
            <button
              type="button"
              className="text-button composer__add"
              onClick={() => setFragments((all) => [...all, blankFragment()])}
            >
              <Plus size={13} aria-hidden="true" /> Add fragment
            </button>
          </>
        )}

        <div className="composer__actions">
          <button type="button" className="button button--ghost" onClick={editor.undo}>
            Reopen shape
          </button>
          <button type="button" className="button button--ghost" onClick={editor.discard}>
            Discard
          </button>
          <button type="submit" className="button button--primary" disabled={!canSave}>
            Save region
          </button>
        </div>
      </form>
    </aside>
  );
}
