import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Avatar, Button, HostName } from './bits.tsx';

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

describe('avatar', () => {
  const people = { 'did:plc:a': 'alice.test' };

  it('shows the picture when given a src', () => {
    const { container } = render(<Avatar did="did:plc:a" people={people} index={0} src="https://cdn.test/a.jpg" />);
    const img = container.querySelector('.avatar img')!;
    expect(img.getAttribute('src')).toBe('https://cdn.test/a.jpg');
    expect(img.getAttribute('alt')).toBe('');
    expect(container.querySelector('.avatar')!.textContent).toBe('');
  });

  it('falls back to initials when the image fails', () => {
    const { container } = render(<Avatar did="did:plc:a" people={people} index={0} src="https://cdn.test/a.jpg" />);
    fireEvent.error(container.querySelector('.avatar img')!);
    expect(container.querySelector('.avatar img')).toBeNull();
    expect(container.querySelector('.avatar')!.textContent).toBe('AL');
  });

  it('shows initials without a src', () => {
    const { container } = render(<Avatar did="did:plc:a" people={people} index={0} />);
    expect(container.querySelector('.avatar img')).toBeNull();
    expect(container.querySelector('.avatar')!.textContent).toBe('AL');
  });
});

describe('a host name', () => {
  it('wraps only after its dots, and reads as it is written', () => {
    const { container } = render(<span>{<HostName text="on groups.example.com" host="groups.example.com" />}</span>);
    expect(container.textContent).toBe('on groups.example.com');
    expect(container.innerHTML).toBe('<span>on groups.<wbr>example.<wbr>com</span>');
  });

  it('shows the text as it is when the host isn’t in it', () => {
    const { container } = render(<span>{<HostName text="elsewhere" host="a.test" />}</span>);
    expect(container.innerHTML).toBe('<span>elsewhere</span>');
  });
});
