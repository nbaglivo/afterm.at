import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Button } from './bits.tsx';

afterEach(cleanup);

describe('button', () => {
  it('keeps its label and name while busy, and adds a spinner over it', () => {
    render(<Button className="btn" busy>Save</Button>);
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.hasAttribute('disabled')).toBe(true);
    expect(button.querySelector('.btn-face')?.textContent).toBe('Save');
    expect(button.querySelector('.btn-loader .spinner')).not.toBeNull();
  });

  it('is a plain button when not busy', () => {
    render(<Button className="btn">Save</Button>);
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button.getAttribute('aria-busy')).toBeNull();
    expect(button.hasAttribute('disabled')).toBe(false);
  });
});
