/**
 * Colour panel (spec "brush" > ink colour): A/B colours with swap (X), hue wheel with triangle, HSV and
 * RGB sliders, hex entry, project swatches (document data, undoable) and recent colours (prefs).
 */
import { useEffect, useState } from 'react';
import type { RGBA } from '../../core';
import { hsvToRgb, parseHex, rgbToHsv, sameColor, toHex, type HSV } from '../drawing/color';
import { addRecent, addSwatch, projectSwatches, removeSwatch, setInk, swapColors } from '../drawing/colorOps';
import { useDrawing } from '../drawing/drawingState';
import { HueTriangle } from '../drawing/HueTriangle';
import { Row } from '../drawing/ui';
import { applyInkToSelection, pickInkFromSelection } from '../actions/strokeColour.actions';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { NumberField } from '../widgets/NumberField';
import { registerPanel } from './registry';
import { tip } from '../shell/tip';

const css = (c: readonly number[]) => `rgba(${c.slice(0, 3).map((v) => Math.round(v * 255)).join(',')},${c[3] ?? 1})`;

function Chip(p: { color: readonly number[]; title?: string; size?: number; selected?: boolean; onClick?(e: React.MouseEvent): void; onContextMenu?(e: React.MouseEvent): void }) {
  const s = p.size ?? 18;
  return (
    <button
      className="pd-swatch"
      title={p.title ?? toHex(p.color)}
      onClick={p.onClick}
      onContextMenu={p.onContextMenu}
      style={{
        width: s, height: s, padding: 0, margin: 1, borderRadius: 3, cursor: 'pointer',
        background: css(p.color), border: p.selected ? '2px solid var(--pd-accent, #4af)' : '1px solid rgba(128,128,128,0.6)',
      }}
    />
  );
}

function ColourPanel() {
  const ink = useEditor((s) => s.brush.color);
  const colorB = useDrawing((s) => s.colorB);
  const recent = useDrawing((s) => s.recentColors);
  useEditor((s) => s.revision); // swatches are document data
  const selection = useEditor((s) => s.selection);
  const selectedStrokes = selection.filter((id) => docStore.doc.strokes.some((s) => s.id === id)).length;
  const swatches = projectSwatches();

  // keep our own HSV so hue survives grey / black
  const [hsv, setHsv] = useState<HSV>(() => rgbToHsv(ink[0], ink[1], ink[2]));
  useEffect(() => {
    const cur = hsvToRgb(hsv[0], hsv[1], hsv[2]);
    if (!sameColor([...cur, ink[3]], ink)) setHsv(rgbToHsv(ink[0], ink[1], ink[2]));
  }, [ink]); // eslint-disable-line react-hooks/exhaustive-deps
  const [hex, setHex] = useState(toHex(ink));
  useEffect(() => setHex(toHex(ink)), [ink]);

  const fromHsv = (n: HSV, final: boolean) => {
    setHsv(n);
    const rgb = hsvToRgb(n[0], n[1], n[2]);
    setInk([rgb[0], rgb[1], rgb[2], ink[3]], final);
  };
  const setChannel = (i: number, v: number, final: boolean) => {
    const c = [...ink] as RGBA;
    c[i] = v;
    setInk(c, final);
  };
  const phaseFinal = (ph: string) => ph === 'end' || ph === 'commit';

  return (
    <div className="pd-props">
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 6px' }}>
        <Chip color={ink} size={30} title="Colour A (ink)" selected />
        <Chip color={colorB} size={22} title={tip('Colour B: click to swap', 'action:color.swap')} onClick={swapColors} />
        <button className="pd-btn" title={tip('Swap colours A/B', 'action:color.swap')} onClick={swapColors}>
          ⇄
        </button>
        <input
          className="pd-input"
          style={{ width: 80 }}
          value={hex}
          onChange={(e) => setHex(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            const c = parseHex(hex, ink[3]);
            if (c) setInk(c);
          }}
          onBlur={() => {
            const c = parseHex(hex, ink[3]);
            if (c && !sameColor(c, ink)) setInk(c);
            else setHex(toHex(ink));
          }}
          title="Hex (#rrggbb)"
        />
      </div>
      <div style={{ display: 'flex', gap: 6, padding: '2px 6px 6px' }}>
        <button
          className="pd-btn"
          disabled={selectedStrokes === 0}
          title="Set the ink colour on every selected stroke (one undo step). Ctrl+Alt+C"
          onClick={() => applyInkToSelection()}
        >
          Apply to selected strokes{selectedStrokes > 1 ? ` (${selectedStrokes})` : ''}
        </button>
        <button className="pd-btn" disabled={selectedStrokes === 0} title="Make the selected stroke's colour the ink colour" onClick={() => pickInkFromSelection()}>
          Pick from selection
        </button>
      </div>
      <HueTriangle hsv={hsv} onChange={fromHsv} />
      <div className="pd-group">HSV</div>
      <Row label="Hue">
        <NumberField value={hsv[0]} min={0} max={360} step={1} unit="°" onChange={(v, ph) => fromHsv([v, hsv[1], hsv[2]], phaseFinal(ph))} />
      </Row>
      <Row label="Saturation">
        <NumberField value={hsv[1]} min={0} max={1} step={0.01} onChange={(v, ph) => fromHsv([hsv[0], v, hsv[2]], phaseFinal(ph))} />
      </Row>
      <Row label="Value">
        <NumberField value={hsv[2]} min={0} max={1} step={0.01} onChange={(v, ph) => fromHsv([hsv[0], hsv[1], v], phaseFinal(ph))} />
      </Row>
      <div className="pd-group">RGB</div>
      {(['Red', 'Green', 'Blue', 'Alpha'] as const).map((l, i) => (
        <Row key={l} label={l}>
          <NumberField value={ink[i]} min={0} max={1} step={0.01} onChange={(v, ph) => setChannel(i, v, phaseFinal(ph))} />
        </Row>
      ))}
      <div className="pd-group">Swatches (saved in the project)</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', padding: '2px 6px' }}>
        {swatches.map((c, i) => (
          <Chip
            key={i}
            color={c}
            title={`${toHex(c)}: click to use, right-click or Shift+click to remove`}
            onClick={(e) => (e.shiftKey ? removeSwatch(i) : setInk([...c] as RGBA))}
            onContextMenu={(e) => {
              e.preventDefault();
              removeSwatch(i);
            }}
          />
        ))}
        <button className="pd-btn" title="Add the ink colour to the project swatches" onClick={() => addSwatch(ink)}>
          +
        </button>
      </div>
      <div className="pd-group">Recent</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', padding: '2px 6px' }}>
        {recent.length ? recent.map((c, i) => <Chip key={i} color={c} onClick={() => setInk([...c] as RGBA)} />) : <span className="pd-muted">None yet</span>}
      </div>
      <Row label="">
        <button className="pd-btn" onClick={() => addRecent(ink)}>
          Remember ink colour
        </button>
      </Row>
    </div>
  );
}

registerPanel({ id: 'colour', title: 'Colour', area: 'right', order: 11, component: ColourPanel, workspaces: ['draw', 'edit'] });
