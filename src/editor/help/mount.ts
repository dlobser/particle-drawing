/** Mounts the Help window into its own React root (so the app shell does not need to know about it). */
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { HelpWindow } from './HelpWindow';

export function mountHelpWindow() {
  if (document.getElementById('pd-help-root')) return;
  const host = document.createElement('div');
  host.id = 'pd-help-root';
  document.body.appendChild(host);
  createRoot(host).render(createElement(HelpWindow));
}
