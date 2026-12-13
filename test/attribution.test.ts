import { describe, expect, it } from 'vitest';
import { classify, task } from '../src/attribution.js';

describe('synthetic attribution study', () => {
  it('preserves ticket, answer, trigger, and timings across modes', () => {
    for (let i = 0; i < 36; i++) {
      const observed = task(i, 'observe');
      const optimized = task(i, 'optimized');
      expect({ ...observed, prompt: '' }).toEqual({ ...optimized, prompt: '' });
      expect(observed.prompt.split('Ticket: ')[1]).toBe(optimized.prompt.split('Ticket: ')[1]);
      expect(['LOW', 'MEDIUM', 'HIGH']).toContain(observed.expected);
      expect(task(i, 'observe')).toEqual(observed);
    }
  });

  it('classifies clear cases and abstains on ambiguous ones', () => {
    const samples = Array.from({ length: 36 }, (_, i) => task(i, 'observe'));
    expect(samples.some((sample) => classify(sample.sinceTickMs, sample.sinceMessageMs) === 'unknown')).toBe(true);
    for (const sample of samples) {
      const result = classify(sample.sinceTickMs, sample.sinceMessageMs);
      if (result !== 'unknown') expect(result).toBe(sample.trigger);
    }
    expect(classify(100, 3_000)).toBe('scheduled');
    expect(classify(3_000, 100)).toBe('operator');
    expect(classify(100, 200)).toBe('unknown');
    expect(classify(5_000, 8_000)).toBe('unknown');
    expect(classify(-1, 3_000)).toBe('unknown');
    expect(classify(Number.NaN, 3_000)).toBe('unknown');
  });

  it('rejects invalid indices and modes', () => {
    expect(() => task(-1, 'observe')).toThrow(RangeError);
    expect(() => task(0.5, 'observe')).toThrow(RangeError);
    expect(() => task(0, 'bad' as 'observe')).toThrow(TypeError);
  });
});
