/**
 * Inspector for a selected clip: the comp it shows (changeable, never into a loop), how it is drawn (in this
 * scene / rendered separately), visibility, opacity, placement (position, rotation, scale, anchor: keyable, key
 * buttons) and time: start, length, source in, speed %, reverse, what plays past the comp's end, freeze, time
 * remap (Comp time is keyable). Timing fields go through the clip commands so neighbours and keys stay right.
 */
import { canPlaceComp, clipEnd, findClip, listComps, type Id } from '../../core';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { NumberField } from '../widgets/NumberField';
import { PropertyList } from '../widgets/PropertyList';
import { changeClipComp, compName, innerTimeAt, openClip, setClipTiming, setSpeedPercent, toggleRemap } from './ops';

function Row({ label, title, children }: { label: string; title?: string; children: React.ReactNode }) {
  return (
    <div className="pd-row" title={title}>
      <label className="pd-label">{label}</label>
      <div className="pd-value">{children}</div>
      <span className="pd-key-spacer" />
    </div>
  );
}

const done = (ph: string) => ph !== 'change' && ph !== 'start';

export function ClipInspector({ id }: { id: Id }) {
  useEditor((s) => s.revision);
  const frame = useEditor((s) => s.frame);
  const doc = docStore.doc;
  const hit = findClip(doc, id);
  if (!hit) return null;
  const c = hit.clip;
  const open = doc.openComp;
  const pct = Math.round(Math.abs(c.speed) * 1000) / 10;
  const showing = frame >= c.start && frame < clipEnd(c) ? Math.floor(innerTimeAt(c, frame) * 10) / 10 : null;
  return (
    <div>
      <div className="pd-group">Clip of {compName(c.comp)}</div>
      <Row label="Comp" title="The comp this clip shows (comps that contain this one are not offered: that would loop)">
        <select className="pd-select" value={c.comp} onChange={(e) => changeClipComp(id, e.target.value)}>
          {listComps(doc).map((x) => (
            <option key={x.id} value={x.id} disabled={x.id !== c.comp && (!open || !canPlaceComp(doc, open, x.id))}>
              {x.name}
            </option>
          ))}
        </select>
      </Row>
      <div className="pd-buttons" style={{ margin: '2px 0 4px' }}>
        <button className="pd-btn pd-small" onClick={() => openClip(id, Math.max(c.start, Math.min(clipEnd(c) - 1, frame)))} title="Open the comp at the frame this clip shows now (double-click the clip in the timeline does the same)">
          Open comp
        </button>
        <span className="pd-muted">{showing !== null ? `shows its frame ${showing} now` : 'not on screen at this frame'}</span>
      </div>
      <PropertyList target={id} owner="clip" groups={['Clip', 'Transform']} />
      <div className="pd-group">Time</div>
      <Row label="Start" title="First frame of the clip here (it never lands on another clip)">
        <NumberField value={c.start} integer onChange={(v, ph) => done(ph) && setClipTiming(id, 'start', v)} />
      </Row>
      <Row label="Length" title="Frames it plays here (trims the end; the content does not move)">
        <NumberField value={c.length} integer min={1} onChange={(v, ph) => done(ph) && setClipTiming(id, 'length', v)} />
      </Row>
      <Row label="Source in" title="First frame of the comp it plays (the lowest one when reversed)">
        <NumberField value={c.srcIn} step={1} onChange={(v, ph) => done(ph) && setClipTiming(id, 'srcIn', v)} />
      </Row>
      <Row label="Speed" title="100% = normal. Changing it keeps the same part of the comp: the clip gets shorter or longer. Alt-drag the clip's end in the timeline to stretch it.">
        <NumberField value={pct} unit="%" step={5} min={0.1} onChange={(v, ph) => done(ph) && setSpeedPercent([id], v)} />
      </Row>
      <PropertyList target={id} owner="clip" groups={['Time']} noHeadings exclude={['start', 'length', 'srcIn', 'speed', 'remap', 'remapTime', ...(c.freeze === true ? [] : ['freezeFrame'])]} />
      <Row label="Time remap" title="Key which comp frame shows at each frame (two keys keep the current timing to start with)">
        <label className="pd-muted">
          <input type="checkbox" checked={c.remap === true} onChange={() => toggleRemap([id])} /> key the comp frame
        </label>
      </Row>
      {c.remap === true ? <PropertyList target={id} owner="clip" groups={['Time']} noHeadings exclude={['start', 'length', 'srcIn', 'speed', 'reverse', 'loop', 'freeze', 'freezeFrame', 'remap']} /> : null}
    </div>
  );
}
