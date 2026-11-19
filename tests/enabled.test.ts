import { isEnabled } from '../src/core/enabled';
import { fakeStorage, throwingStorage } from './helpers/storage';

const env = (search: string, session: Record<string, string> | Storage) => ({
  search,
  session:
    'getItem' in session ? (session as Storage) : fakeStorage(session as Record<string, string>),
});

test('explicit boolean wins', () => {
  expect(isEnabled(true, 'i18n-edit', env('', {}))).toBe(true);
  expect(isEnabled(false, 'i18n-edit', env('?i18n-edit', {}))).toBe(false);
});

test('function is called', () => {
  expect(isEnabled(() => true, 'i18n-edit', env('', {}))).toBe(true);
  expect(isEnabled(() => false, 'i18n-edit', env('?i18n-edit', {}))).toBe(false);
});

test.each(['?i18n-edit', '?i18n-edit=1', '?i18n-edit=true', '?x=1&i18n-edit'])(
  '%s enables and remembers',
  (q) => {
    const s = fakeStorage();
    expect(isEnabled(undefined, 'i18n-edit', env(q, s))).toBe(true);
    expect(s.getItem('i18next-edit:enabled')).toBe('1');
  },
);

test('custom query param', () => {
  expect(isEnabled(undefined, 'edit', env('?edit', fakeStorage()))).toBe(true);
  expect(isEnabled(undefined, 'edit', env('?i18n-edit', fakeStorage()))).toBe(false);
});

test('remembered flag keeps it on', () => {
  expect(isEnabled(undefined, 'i18n-edit', env('', { 'i18next-edit:enabled': '1' }))).toBe(true);
});

test.each(['?i18n-edit=0', '?i18n-edit=false'])('%s disables and clears', (q) => {
  const s = fakeStorage({ 'i18next-edit:enabled': '1' });
  expect(isEnabled(undefined, 'i18n-edit', env(q, s))).toBe(false);
  expect(s.getItem('i18next-edit:enabled')).toBeNull();
});

test('absent param, no flag → off and storage untouched', () => {
  const s = fakeStorage();
  expect(isEnabled(undefined, 'i18n-edit', env('', s))).toBe(false);
  expect(s.setItem).not.toHaveBeenCalled();
});

test('sessionStorage throwing → URL still works', () => {
  expect(isEnabled(undefined, 'i18n-edit', env('?i18n-edit', throwingStorage()))).toBe(true);
  expect(isEnabled(undefined, 'i18n-edit', env('', throwingStorage()))).toBe(false);
});

test('no session storage at all', () => {
  expect(isEnabled(undefined, 'i18n-edit', { search: '?i18n-edit', session: undefined })).toBe(
    true,
  );
});
