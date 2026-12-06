import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { animationsOn, emojiFor, setAnimations } from './motion.ts';
import { memoryStorage } from './test-util.ts';

beforeEach(() => memoryStorage());
afterEach(() => vi.unstubAllGlobals());

describe('emojiFor', () => {
  it('guesses from the title, case aside, with a receipt when nothing matches', () => {
    expect(emojiFor('Pizza night')).toBe('🍕');
    expect(emojiFor('TAXI to the airport')).toBe('🚕');
    expect(emojiFor('Electricity bill')).toBe('💡');
    expect(emojiFor('Lift passes snack')).toBe('🎿');
    expect(emojiFor('Vermu')).toBe('🍷');
    expect(emojiFor('Mystery')).toBe('🧾');
  });
});

describe('animations', () => {
  const reduce = (matches: boolean) => vi.stubGlobal('matchMedia', () => ({ matches }));

  it('follow the system until a choice is made, then the choice', () => {
    reduce(true);
    expect(animationsOn()).toBe(false);
    setAnimations(true);
    expect(animationsOn()).toBe(true);
    reduce(false);
    setAnimations(false);
    expect(animationsOn()).toBe(false);
    expect(localStorage.getItem('afterm.animations')).toBe('off');
  });
});
