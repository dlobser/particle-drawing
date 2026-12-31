import { describe, expect, it } from 'vitest';
import { setOverride } from '../app/keymap';
import { tip } from './tip';
import { commandInfo, describeTip, keyCaps, splitHotkey } from './tooltips';

describe('tooltip hotkeys', () => {
  it('a key typed at the end of a title is split off; other brackets stay text', () => {
    expect(splitHotkey('Split at the playhead (S)')).toEqual({ text: 'Split at the playhead', keys: 'S' });
    expect(splitHotkey('Paste at playhead (Ctrl+V)')).toEqual({ text: 'Paste at playhead', keys: 'Ctrl+V' });
    expect(splitHotkey('Hold shorter (Alt+Shift+Left)')).toEqual({ text: 'Hold shorter', keys: 'Alt+Shift+Left' });
    expect(splitHotkey('Layer opacity (drag)').keys).toBe('');
    expect(splitHotkey('Import audio (WAV, MP3, OGG)').keys).toBe('');
    expect(splitHotkey('Opacity % (empty = from the falloff curve)').keys).toBe('');
  });

  it('key caps: arrows as arrows, the + key survives', () => {
    expect(keyCaps('Alt+Shift+ArrowLeft')).toEqual(['Alt', 'Shift', '←']);
    expect(keyCaps('Ctrl++')).toEqual(['Ctrl', '+']);
    expect(keyCaps('+')).toEqual(['+']);
    expect(keyCaps('')).toEqual([]);
  });

  it('a command shows the key of the current workspace keymap', () => {
    // the flip: up / down in Draw (painter), Alt+arrows elsewhere (Maya)
    expect(commandInfo('action:frames.prevDrawing', 'draw')?.keys).toBe('ArrowUp');
    expect(commandInfo('action:frames.prevDrawing', 'animate')?.keys).toBe('Alt+ArrowLeft');
    expect(commandInfo('tool:brush', 'draw')).toEqual({ label: 'Brush', keys: 'B' });
    expect(commandInfo('action:no.such', 'draw')).toBeNull();
  });

  it('a command gives no key where it is not available', () => {
    expect(commandInfo('action:shapeKeys.key', 'animate')?.keys).toBe('Alt+S');
    expect(commandInfo('action:shapeKeys.key', 'draw')?.keys).toBe('');
  });

  it('tip() ties a title to a command, and the key follows the user keymap', () => {
    const title = tip('Play / pause', 'action:view.play');
    expect(describeTip(title, 'draw')).toEqual({ text: 'Play / pause', keys: 'Space' });
    setOverride('painter', 'action:view.play', 'Ctrl+Enter');
    try {
      expect(describeTip(title, 'draw').keys).toBe('Ctrl+Enter');
      expect(describeTip(title, 'animate').keys).toBe('Space');
    } finally {
      setOverride('painter', 'action:view.play', undefined);
    }
  });

  it('a title that is exactly a command label finds its key; other titles have none', () => {
    expect(describeTip('Toggle onion skin', 'draw')).toEqual({ text: 'Toggle onion skin', keys: 'O' });
    expect(describeTip('Morph to', 'draw').keys).toBe('Ctrl+Alt+M'); // the label ends in an ellipsis
    expect(describeTip('Frame rate', 'draw')).toEqual({ text: 'Frame rate', keys: '' });
  });
});
