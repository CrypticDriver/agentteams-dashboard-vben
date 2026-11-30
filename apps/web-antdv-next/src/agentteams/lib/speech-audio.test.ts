import { describe, expect, it } from 'vitest';

import {
  encodeSpeechWav,
  MAX_SPEECH_SECONDS,
  SPEECH_SAMPLE_RATE,
  validateSpeechWav,
} from './speech-audio';

describe('speech audio', () => {
  it('encodes 16 kHz mono PCM with a duration the server can verify', () => {
    const wav = encodeSpeechWav(new Float32Array(SPEECH_SAMPLE_RATE));
    expect(validateSpeechWav(wav)).toBe(1);
    expect(new DataView(wav).getUint32(24, true)).toBe(16_000);
  });

  it('rejects empty, truncated, oversized and incorrectly labelled audio', () => {
    expect(() => validateSpeechWav(new ArrayBuffer(0))).toThrow(Error);
    const wav = encodeSpeechWav(new Float32Array(160));
    expect(() => validateSpeechWav(wav.slice(0, -1))).toThrow(Error);
    new DataView(wav).setUint32(24, 48_000, true);
    expect(() => validateSpeechWav(wav)).toThrow(Error);
    expect(() =>
      validateSpeechWav(
        encodeSpeechWav(new Float32Array(16_000 * (MAX_SPEECH_SECONDS + 1))),
      ),
    ).toThrow(Error);
  });
});
