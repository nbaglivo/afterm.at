import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ApiError } from '../api.ts';
import { en } from './en.ts';
import { es } from './es.ts';
import { I18nProvider, detectLanguage, errorText, useI18n } from './index.tsx';
import { plural } from './plural.ts';

afterEach(cleanup);

describe('detectLanguage', () => {
  it('takes the first supported language the browser lists', () => {
    expect(detectLanguage(['es-AR', 'en'])).toBe('es');
    expect(detectLanguage(['fr', 'en-GB', 'es'])).toBe('en');
    expect(detectLanguage(['fr', 'ES'])).toBe('es');
  });

  it('falls back to English', () => {
    expect(detectLanguage(['fr'])).toBe('en');
    expect(detectLanguage([])).toBe('en');
  });
});

describe('plural', () => {
  it('picks the form for the count', () => {
    const forms = { one: '{n} person', other: '{n} people' };
    expect(plural('en', 1, forms)).toBe('1 person');
    expect(plural('en', 0, forms)).toBe('0 people');
    expect(plural('es', 3, { one: '{n} persona', other: '{n} personas' })).toBe('3 personas');
  });
});

describe('errorText', () => {
  it('translates an API error by its code', () => {
    expect(errorText(es, new ApiError(400, { error: 'InvalidName', message: 'Give the group a name' }))).toBe(
      es.errors.InvalidName
    );
  });

  it('falls back to the server message for a code it does not know', () => {
    expect(errorText(es, new ApiError(400, { error: 'SomethingNew', message: 'Something new' }))).toBe('Something new');
  });

  it('translates field errors, filling in their params', () => {
    const err = new ApiError(400, {
      errors: [{ field: 'title', code: 'TitleTooLong', message: 'At most 100 characters', params: { max: 100 } }]
    });
    expect(errorText(es, err)).toBe('Como máximo 100 caracteres');
    expect(errorText(en, { field: 'title', code: 'Unknown', message: 'Fallback' })).toBe('Fallback');
  });

  it('says something went wrong, in the language, for errors with no code', () => {
    expect(errorText(es, new TypeError('Failed to fetch'))).toBe(es.errors.Error);
  });
});

function Probe() {
  const { t, language, locale } = useI18n();
  return <p>{`${language} ${locale} ${t.language.label}`}</p>;
}

describe('I18nProvider', () => {
  it('serves the dictionary of its language and marks the document', () => {
    render(
      <I18nProvider initial="es">
        <Probe />
      </I18nProvider>
    );
    expect(screen.getByText('es es-AR Idioma')).toBeTruthy();
    expect(document.documentElement.lang).toBe('es-AR');
  });

  it('defaults to English without a provider', () => {
    render(<Probe />);
    expect(screen.getByText('en en Language')).toBeTruthy();
  });
});
