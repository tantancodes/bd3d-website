'use client';
import { useState } from 'react';
import { Check, Download, Ruler, Shapes, Undo2, X } from 'lucide-react';
import { formatArea, formatLength } from '@/lib/scene/surface';
import type { SurfaceEditor } from './useSurfaceEditor';

/** Editor tools and live readouts, floating over the stage while editor mode is on. */
export default function EditorBar({ editor }: { editor: SurfaceEditor }) {
  const { tool, measurement: m, calibration, finished, layer } = editor;
  const [scaleInput, setScaleInput] = useState('');
  const len = (u: number) => formatLength(u, calibration);
  const region = tool === 'region';
  const minimum = region ? 3 : 2;
  const drafts = layer.areas.length;

  return (
    <section className="editor-bar" aria-labelledby="editor-title">
      <header className="editor-bar__header">
        <h2 id="editor-title">Editor</h2>
        <div className="segmented" role="group" aria-label="Editor tool">
          <button aria-pressed={region} onClick={() => editor.setTool('region')}>
            <Shapes size={13} aria-hidden="true" /> Region
          </button>
          <button aria-pressed={!region} onClick={() => editor.setTool('measure')}>
            <Ruler size={13} aria-hidden="true" /> Measure
          </button>
        </div>
      </header>

      <dl className="readout" aria-live="polite">
        <div>
          <dt>Points</dt>
          <dd>{m.points}</dd>
        </div>
        <div>
          <dt>{region && finished ? 'Perimeter' : 'Along surface'}</dt>
          <dd>{m.points > 1 ? len(m.length) : '—'}</dd>
        </div>
        {region ? (
          <div>
            <dt>Area</dt>
            <dd title="Projected onto the region's best-fit plane">
              {finished ? formatArea(m.area, calibration) : '—'}
            </dd>
          </div>
        ) : (
          <div>
            <dt>Straight line</dt>
            <dd>{m.points > 1 ? len(m.chord) : '—'}</dd>
          </div>
        )}
      </dl>

      <div className="editor-bar__actions">
        <button
          className="button button--small"
          onClick={editor.undo}
          disabled={!m.points}
          title="Undo last point (⌫)"
        >
          <Undo2 size={13} aria-hidden="true" /> Undo
        </button>
        <button
          className="button button--small button--primary"
          onClick={editor.close}
          disabled={finished || m.points < minimum}
          title={region ? 'Close the region (Enter)' : 'Finish the measurement (Enter)'}
        >
          <Check size={13} aria-hidden="true" /> {region ? 'Close region' : 'Finish'}
        </button>
        <button
          className="button button--small button--ghost"
          onClick={editor.discard}
          disabled={!m.points}
          title="Clear (Esc)"
        >
          <X size={13} aria-hidden="true" /> Clear
        </button>
      </div>

      {!region && finished && m.length > 0 && (
        <form
          className="editor-bar__scale"
          onSubmit={(event) => {
            event.preventDefault();
            const cm = Number(scaleInput);
            if (cm > 0) editor.calibrate(cm);
            setScaleInput('');
          }}
        >
          <label className="field">
            <span className="field__label">This measurement is</span>
            <span className="unit-input">
              <input
                inputMode="decimal"
                value={scaleInput}
                onChange={(event) => setScaleInput(event.target.value)}
                placeholder="e.g. 42"
                aria-label="Real length in centimetres"
              />
              <span>cm</span>
            </span>
          </label>
          <button
            className="button button--small"
            type="submit"
            disabled={!(Number(scaleInput) > 0)}
          >
            Set scale
          </button>
        </form>
      )}

      <p className="editor-bar__note">
        {calibration ? (
          <>
            Scale set from a reference measurement.{' '}
            <button className="text-button" onClick={() => editor.calibrate(null)}>
              Reset
            </button>
          </>
        ) : (
          'Display units (u) are not physical. Measure a known length to set the scale.'
        )}
      </p>

      <footer className="editor-bar__footer">
        <span className="mono">
          {drafts} draft region{drafts === 1 ? '' : 's'} · saved in this browser
        </span>
        <button
          className="button button--small button--ghost"
          onClick={editor.download}
          disabled={!drafts}
          title="Download drafts as JSON in the edition schema"
        >
          <Download size={13} aria-hidden="true" /> Export
        </button>
      </footer>
    </section>
  );
}
