/**
 * Contents of the help (paths relative to docs/help). Used by the Help panel and the one-file build
 * (scripts/help-build.mjs). Tutorials come first after the introduction, as the owner asked.
 */
export interface TocSection {
  title: string;
  pages: string[];
}

export const HELP_TOC: TocSection[] = [
  { title: 'Start here', pages: ['index.md', 'getting-started.md', 'ask-an-ai.md'] },
  {
    title: 'Tutorials',
    pages: [
      'tutorials/index.md',
      'tutorials/animate-a-line-on.md',
      'tutorials/frame-by-frame-onion-skin.md',
      'tutorials/simple-mode.md',
      'tutorials/tweening.md',
      'tutorials/shape-keys.md',
      'tutorials/pressure-and-width.md',
      'tutorials/resample-and-smooth.md',
      'tutorials/select-move-transform.md',
      'tutorials/erasing.md',
      'tutorials/symmetry.md',
      'tutorials/fills.md',
      'tutorials/looks.md',
      'tutorials/brush-library.md',
      'tutorials/smear-and-wet-brush.md',
      'tutorials/echoes-and-dashes.md',
      'tutorials/expression-ripple.md',
      'tutorials/audio-driven.md',
      'tutorials/stroke-sound.md',
      'tutorials/depth-planes-and-blur.md',
      'tutorials/cameras.md',
      'tutorials/look-through-cameras.md',
      'tutorials/forces-noise.md',
      'tutorials/wave-and-cymatics.md',
      'tutorials/fluid.md',
      'tutorials/comps.md',
      'tutorials/accumulation-rendering.md',
      'tutorials/baking-and-cache.md',
      'tutorials/render-sequence-and-video.md',
    ],
  },
  { title: 'Problems', pages: ['troubleshooting.md', 'known-limitations.md'] },
  {
    title: 'Reference',
    pages: [
      'reference/menus.md',
      'reference/tools.md',
      'reference/shortcuts.md',
      'reference/panels.md',
      'reference/properties.md',
      'reference/expressions.md',
      'reference/render-settings.md',
      'reference/file-formats.md',
      'reference/glossary.md',
    ],
  },
];

export const HELP_PAGES: string[] = HELP_TOC.flatMap((s) => s.pages);

/** Download name of the one-file export. */
export const HELP_BUNDLE_NAME = 'particle-drawing-help.md';
