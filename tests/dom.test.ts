import { button, el } from '../src/editor/ui/dom';

test('el sets part, text and class and skips falsy children', () => {
  const child = document.createElement('i');
  const node = el('p', { part: 'note', text: 'hi', className: 'x' }, child, null, false, undefined);
  expect(node.tagName).toBe('P');
  expect(node.dataset.part).toBe('note');
  expect(node.className).toBe('x');
  expect(node.textContent).toBe('hi');
  expect([...node.children]).toEqual([child]);
});

test('button never submits forms and wires onClick', () => {
  const onClick = vi.fn();
  const b = button('Save', 'save', { className: 'primary', onClick });
  expect(b.type).toBe('button');
  expect(b.dataset.part).toBe('save');
  expect(b.className).toBe('primary');
  b.click();
  expect(onClick).toHaveBeenCalledOnce();
});
