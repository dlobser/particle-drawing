/** Help > About: version, WebGPU adapter in use and how to force the discrete GPU. */
import { getEngine } from '../state/session';
import { registerActions } from './registry';

registerActions([
  {
    id: 'help.about',
    label: 'About Particle Drawing',
    menu: 'Help',
    order: 90,
    run() {
      const e = getEngine();
      const gpu = e ? e.adapterName ?? 'unknown GPU' : 'WebGPU not available';
      alert(
        `Particle Drawing\n\nGraphics adapter: ${gpu}\n\n` +
          'The app asks the browser for the high-performance GPU. Chrome on Windows can ignore that: open Windows Settings > ' +
          'System > Display > Graphics, add or pick your browser, choose Options > High performance, then restart the browser.',
      );
    },
  },
]);
