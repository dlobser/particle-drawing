/**
 * The key button's driver menu (spec "drivers": add driver, edit, disable, bake to keys, remove).
 * Opened by right-clicking a key button (or clicking a driven one with Alt).
 */
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { Id } from '../../core';
import { DRIVER_LABELS, DRIVER_TYPES, driverEntries } from '../../core/drivers';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { exposeProperty, isExposed, unexposeProperty } from '../forge/exposeOps';
import { addDriver, bakeRange, bakeToKeys, canDriveMembers, findEntry, removeDrivers, toggleDrivers, useDriverUi } from './ops';

export function openDriversPanel(target: Id, path: string, label?: string): void {
  useDriverUi.getState().set({ focus: { target, path, label } });
  useEditor.getState().setArea('right', { active: 'drivers', collapsed: false });
}

export function DriverMenu({ x, y, target, path, label, onClose }: { x: number; y: number; target: Id; path: string; label?: string; onClose(): void }) {
  useEffect(() => {
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
      onClose();
    };
    const t = setTimeout(() => {
      window.addEventListener('pointerdown', close);
      window.addEventListener('keydown', close);
    }, 0);
    return () => {
      clearTimeout(t);
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', close);
    };
  }, [onClose]);
  const doc = docStore.doc;
  const entry = findEntry(doc, target, path);
  const driven = !!entry?.stack.length;
  const enabled = !!entry?.stack.some((d) => d.enabled);
  const members = canDriveMembers(doc, target);
  const inherited = driverEntries(doc).some((e) => e.members && e.target === target && e.path === path);
  const run = (fn: () => void) => (e: React.PointerEvent) => {
    e.stopPropagation();
    fn();
    onClose();
  };
  const left = Math.min(x, window.innerWidth - 220), top = Math.min(y, window.innerHeight - 320);
  return createPortal(
    <div className="pd-drv-menu" style={{ left, top }} onPointerDown={(e) => e.stopPropagation()}>
      <div className="pd-drv-menu-title">{label ?? path}</div>
      <div className="pd-drv-menu-sub">Add driver</div>
      {DRIVER_TYPES.map((t) => (
        <button key={t} className="pd-drv-item" onPointerDown={run(() => { addDriver(target, path, t); openDriversPanel(target, path, label); })}>
          {DRIVER_LABELS[t]}
        </button>
      ))}
      {members ? (
        <button className="pd-drv-item" title="Drive this property on every stroke inside (Index runs across them)" onPointerDown={run(() => { addDriver(target, path, 'index', {}, { members: true }); openDriversPanel(target, path, label); })}>
          Index across members…
        </button>
      ) : null}
      <div className="pd-drv-sep" />
      <button className="pd-drv-item" disabled={!driven && !inherited} onPointerDown={run(() => openDriversPanel(target, path, label))}>Edit…</button>
      <button className="pd-drv-item" disabled={!driven} onPointerDown={run(() => toggleDrivers(target, path))}>{enabled ? 'Disable' : 'Enable'}</button>
      <button className="pd-drv-item" disabled={!driven} title="Write the driven value as keys over the in/out range (or the whole project), then remove the drivers"
        onPointerDown={run(() => { const [a, b] = bakeRange(); bakeToKeys(target, path, a, b); })}>
        Bake to keys
      </button>
      <button className="pd-drv-item" disabled={!driven} onPointerDown={run(() => removeDrivers(target, path))}>Remove</button>
      <div className="pd-drv-sep" />
      {isExposed(target, path) ? (
        <button className="pd-drv-item" title="Remove this property's number pin from the Forge node" onPointerDown={run(() => unexposeProperty(target, path))}>Unexpose from Forge</button>
      ) : (
        <button className="pd-drv-item" title="Give the Forge node a number pin that sets this property (Forge panel lists them)" onPointerDown={run(() => exposeProperty(target, path, label))}>Expose to Forge…</button>
      )}
    </div>,
    document.body,
  );
}
