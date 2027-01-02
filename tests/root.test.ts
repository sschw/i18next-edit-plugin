import { createShadowRoot } from '../src/editor/ui/root';

const replaceBody = () => document.body.replaceWith(document.createElement('body'));

test('the editor moves along when the page replaces its body', async () => {
  const { host } = createShadowRoot(document);
  replaceBody();
  await vi.waitFor(() => expect(document.body.contains(host)).toBe(true));
  replaceBody();
  await vi.waitFor(() => expect(document.body.contains(host)).toBe(true));
});

test('attach brings the editor back after the page cleared its body, once', () => {
  const { host, attach } = createShadowRoot(document);
  document.body.innerHTML = '<main></main>';
  attach();
  attach();
  expect([...document.body.children].filter((child) => child === host)).toHaveLength(1);
});
