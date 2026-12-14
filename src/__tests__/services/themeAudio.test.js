import { describe, it, expect, beforeEach, vi } from 'vitest';
import { playThemeMusic, stopThemeMusic, cacheCustomThemeAudio, getAudioState } from '../../services/themeAudio';
import * as customTheme from '../../services/customTheme';

describe('themeAudio custom theme switching', () => {
  let mockAudioInstance;

  beforeEach(() => {
    localStorage.clear();
    stopThemeMusic();
    mockAudioInstance = {
      loop: false,
      crossOrigin: '',
      volume: 0.3,
      muted: false,
      paused: true,
      src: '',
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(),
    };
    global.Audio = function MockAudio() {
      return mockAudioInstance;
    };
  });

  it('reloads audio when switching from one custom theme to another', () => {
    const spy = vi.spyOn(customTheme, 'getCustomTheme');

    spy.mockReturnValue({ id: 'custom_a' });
    localStorage.setItem('tridorian_custom_theme_audio_custom_a', 'data:audio/mpeg;base64,AAAA');
    playThemeMusic('custom');

    expect(getAudioState().currentLoopId).toBe('custom:custom_a');
    expect(mockAudioInstance.src).toBe('data:audio/mpeg;base64,AAAA');

    spy.mockReturnValue({ id: 'custom_b' });
    cacheCustomThemeAudio('custom_b', 'data:audio/mpeg;base64,BBBB');
    playThemeMusic('custom');

    expect(getAudioState().currentLoopId).toBe('custom:custom_b');
    expect(mockAudioInstance.src).toBe('data:audio/mpeg;base64,BBBB');
    expect(mockAudioInstance.play).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });
});
