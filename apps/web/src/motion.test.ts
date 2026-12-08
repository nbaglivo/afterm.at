import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { animationsOn, setAnimations } from './motion.ts';
import { memoryStorage } from './test-util.ts';

beforeEach(() => memoryStorage());
afterEach(() => vi.unstubAllGlobals());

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

  it('mark the page so styles can hold still', () => {
    reduce(false);
    setAnimations(false);
    expect(document.documentElement.dataset.motion).toBe('off');
    setAnimations(true);
    expect(document.documentElement.dataset.motion).toBe('on');
  });
});
