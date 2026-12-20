import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { staticFiles, staticMarkup, withStatic } from './prerender.tsx';
import { hydrateStatic } from './StaticPage.tsx';
import { memoryStorage, mockApi } from './test-util.ts';

const reload = vi.fn();
let unmount = () => {};

beforeEach(() => {
  memoryStorage();
  memoryStorage('sessionStorage');
  vi.stubGlobal('location', { ...window.location, origin: window.location.origin, reload, pathname: '/assistants' });
  window.history.replaceState(null, '', '/assistants');
});
afterEach(() => {
  act(() => unmount());
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  reload.mockReset();
});

/** The page as the web server sends it, then taken over by its script. */
const open = () => {
  document.body.innerHTML = `<div id="root" data-page="assistants" data-language="en">${staticMarkup('assistants', 'en')}</div>`;
  act(() => {
    unmount = hydrateStatic(document.getElementById('root')!);
  });
};

describe('static pages', () => {
  it('are written whole, in each language, without the app frame', () => {
    expect(staticFiles().map((f) => f.file)).toEqual([
      'privacy.en.html', 'privacy.es.html', 'support.en.html', 'support.es.html', 'assistants.en.html', 'assistants.es.html'
    ]);
    const html = withStatic('<html lang="en"><div id="root"><!--page--></div>', 'assistants', 'es');
    expect(html).toContain('<html lang="es">');
    expect(html).toContain('Usá Afterm.at desde tu asistente de IA');
    expect(html).toContain('https://afterm.at/mcp');
    expect(html).not.toContain('aria-busy');
  });

  it('hydrate cleanly and never ask who is signed in', () => {
    const errors = vi.spyOn(console, 'error');
    const calls = mockApi({});
    open();
    expect(screen.getByText(`${window.location.origin}/mcp`).tagName).toBe('CODE');
    fireEvent.click(screen.getByRole('button', { name: 'Español' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Usá Afterm.at desde tu asistente de IA' })).toBeTruthy();
    expect(calls).toEqual([]);
    expect(errors).not.toHaveBeenCalled();
  });

  it('switch to the language this browser prefers', () => {
    vi.stubGlobal('navigator', { ...navigator, languages: ['es-AR'], language: 'es-AR' });
    open();
    expect(screen.getByRole('heading', { level: 1, name: 'Usá Afterm.at desde tu asistente de IA' })).toBeTruthy();
  });

  it('leave with a page load, as there is no app to navigate', () => {
    open();
    const push = vi.spyOn(window.history, 'pushState');
    const link = screen.getByRole('link', { name: /Connected assistants/ });
    let prevented: boolean | undefined;
    document.addEventListener('click', (e) => { prevented = e.defaultPrevented; e.preventDefault(); }, { once: true });
    fireEvent.click(link);
    expect(prevented).toBe(false);
    expect(push).not.toHaveBeenCalled();
  });

  it('load the app when going back to one of its entries', () => {
    open();
    act(() => void window.dispatchEvent(new PopStateEvent('popstate')));
    expect(reload).not.toHaveBeenCalled();
    vi.stubGlobal('location', { ...location, pathname: '/settings', reload });
    act(() => void window.dispatchEvent(new PopStateEvent('popstate')));
    expect(reload).toHaveBeenCalled();
  });
});
