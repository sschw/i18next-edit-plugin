import { wrap as m, START, SEP, END, encodeId } from '../src/core/markers';
import { createScanner, type Scanner } from '../src/editor/scanner';

const ATTRS = ['title', 'placeholder', 'alt', 'aria-label', 'value'];
const $ = (sel: string) => document.querySelector(sel) as Element;
const flush = () => new Promise((r) => setTimeout(r, 0));
const ZW = /[\u200B-\u200D\u2060\uFEFF]/;

let s: Scanner | undefined;
afterEach(() => {
  s?.disconnect();
  s = undefined;
  document.body.innerHTML = '';
  document.head.innerHTML = '';
});
const scan = (ignore: (n: Node) => boolean = () => false) =>
  (s = createScanner(document, ATTRS, ignore));

test('strips text markers and binds parent', () => {
  document.body.innerHTML = `<p id="p">${m(1, 'Hallo')}</p>`;
  const sc = scan();
  expect(document.body.innerHTML).toBe('<p id="p">Hallo</p>');
  const [b] = sc.bindingsFor($('#p'));
  expect(b).toMatchObject({ id: 1, kind: 'text' });
  expect(b!.textNode).toBe($('#p').firstChild);
});

test('textNode is only set when the value fills the whole text node', () => {
  document.body.innerHTML = `<p id="p">Hi ${m(1, 'there')}!</p>`;
  const sc = scan();
  expect($('#p').textContent).toBe('Hi there!');
  expect(sc.bindingsFor($('#p'))[0]!.textNode).toBeUndefined();
});

test('value spanning nodes binds common ancestor without textNode', () => {
  document.body.innerHTML = `<p id="p">${START}${encodeId(2)}${SEP}Hi <b>you</b> there${END}</p>`;
  const sc = scan();
  expect(ZW.test(document.body.innerHTML)).toBe(false);
  expect($('#p').textContent).toBe('Hi you there');
  expect(sc.bindingsFor($('#p'))).toMatchObject([{ id: 2, kind: 'text' }]);
  expect(sc.bindingsFor($('#p'))[0]!.textNode).toBeUndefined();
  expect(sc.bindingsFor($('b'))).toEqual([]);
});

test('handles nested markers', () => {
  document.body.innerHTML = `<p id="p">${m(1, `x ${m(2, 'y')} z`)}</p>`;
  const sc = scan();
  expect($('#p').textContent).toBe('x y z');
  expect(
    sc
      .bindingsFor($('#p'))
      .map((b) => b.id)
      .sort(),
  ).toEqual([1, 2]);
  expect(ZW.test(document.body.innerHTML)).toBe(false);
});

test('several translations in one element', () => {
  document.body.innerHTML = `<p id="p">${m(1, 'a')} ${m(2, 'b')}</p>`;
  expect(
    scan()
      .bindingsFor($('#p'))
      .map((b) => b.id),
  ).toEqual([1, 2]);
});

test('attributes stripped and bound', () => {
  document.body.innerHTML = `<input id="i" placeholder="${m(3, 'Suche')}" title="${m(4, 'Tip')}">`;
  const sc = scan();
  expect($('#i').getAttribute('placeholder')).toBe('Suche');
  expect(sc.bindingsFor($('#i'))).toEqual([
    { id: 3, element: $('#i'), kind: 'attribute', attribute: 'placeholder' },
    { id: 4, element: $('#i'), kind: 'attribute', attribute: 'title' },
  ]);
});

test('attributes outside the list are left alone', () => {
  document.body.innerHTML = `<div id="d" data-x="${m(5, 'x')}"></div>`;
  const sc = scan();
  expect(sc.bindingsFor($('#d'))).toEqual([]);
});

test('document.title stripped (not bound)', () => {
  document.title = m(4, 'Titel');
  const sc = scan();
  expect(document.title).toBe('Titel');
  expect(sc.allBindings()).toEqual([]);
});

test('observes later insertions and text changes', async () => {
  const sc = scan();
  const p = document.createElement('p');
  p.textContent = m(7, 'Neu');
  document.body.append(p);
  await flush();
  expect(p.textContent).toBe('Neu');
  expect(sc.bindingsFor(p)[0]).toMatchObject({ id: 7 });
  p.firstChild!.nodeValue = m(8, 'Neuer');
  await flush();
  expect(p.textContent).toBe('Neuer');
  expect(sc.bindingsFor(p).map((b) => b.id)).toEqual([8]);
});

test('observes attribute changes', async () => {
  document.body.innerHTML = '<input id="i">';
  const sc = scan();
  $('#i').setAttribute('placeholder', m(9, 'Suche'));
  await flush();
  expect($('#i').getAttribute('placeholder')).toBe('Suche');
  expect(sc.bindingsFor($('#i'))).toMatchObject([{ id: 9, attribute: 'placeholder' }]);
});

test('spanning value inserted later is paired across nodes', async () => {
  const sc = scan();
  document.body.insertAdjacentHTML(
    'beforeend',
    `<p id="p">${START}${encodeId(3)}${SEP}Lies <b>das</b>${END}</p>`,
  );
  await flush();
  expect(sc.bindingsFor($('#p'))).toMatchObject([{ id: 3 }]);
  expect(ZW.test(document.body.innerHTML)).toBe(false);
});

test('does not re-process its own writes', async () => {
  document.body.innerHTML = `<p id="p">${m(1, 'a')}</p>`;
  const sc = scan();
  const fn = vi.fn();
  sc.subscribe(fn);
  $('#p').firstChild!.nodeValue = m(5, 'neu');
  await flush();
  await flush();
  await flush();
  expect(fn).toHaveBeenCalledTimes(1);
});

test('mutations without markers do not notify', async () => {
  document.body.innerHTML = '<p id="p">x</p>';
  const sc = scan();
  const fn = vi.fn();
  sc.subscribe(fn);
  $('#p').textContent = 'plain';
  await flush();
  expect(fn).not.toHaveBeenCalled();
});

test('ignores nodes matched by ignore()', async () => {
  document.body.innerHTML = `<div id="host"><p>${m(1, 'x')}</p></div><p id="p">${m(2, 'y')}</p>`;
  const host = $('#host');
  const sc = scan((n) => host.contains(n));
  expect(host.textContent).toContain('x');
  expect(ZW.test(host.innerHTML)).toBe(true);
  expect(sc.allBindings().map((b) => b.id)).toEqual([2]);
});

test('hasBindingWithin finds descendant bindings', () => {
  document.body.innerHTML = `<a id="a" href="#"><svg></svg><span>${m(6, 'Go')}</span></a><a id="b" href="#">x</a>`;
  const sc = scan();
  expect(sc.hasBindingWithin($('#a'))).toBe(true);
  expect(sc.hasBindingWithin($('#b'))).toBe(false);
});

test('closestBound walks up to the bound ancestor', () => {
  document.body.innerHTML = `<p id="p">${START}${encodeId(1)}${SEP}a <b id="b">b</b>${END}</p>`;
  const sc = scan();
  expect(sc.closestBound($('#b'))).toBe($('#p'));
  expect(sc.closestBound(document.body)).toBeNull();
});

test('removed elements drop out of allBindings', async () => {
  document.body.innerHTML = `<p id="p">${m(1, 'a')}</p><p id="q">${m(2, 'b')}</p>`;
  const sc = scan();
  $('#p').remove();
  await flush();
  expect(sc.allBindings().map((b) => b.id)).toEqual([2]);
});

test('removed bound elements are released; later removals stay cheap', async () => {
  document.body.innerHTML = '<div id="app"></div><p id="plain">x</p>';
  const sc = scan();
  const app = $('#app');
  for (let n = 0; n < 100; n++) {
    const p = document.createElement('p');
    p.textContent = m(n, `tick ${n}`);
    app.replaceChildren(p);
    await flush();
  }
  const contains = vi.spyOn(Node.prototype, 'contains');
  $('#plain').remove();
  await flush();
  expect(contains.mock.calls.length).toBeLessThan(10);
  contains.mockRestore();
  expect(sc.allBindings()).toHaveLength(1);
});

test('an element detached and re-attached keeps its attribute bindings', async () => {
  document.body.innerHTML = `<div id="panel"><a id="a" href="#"><img alt="${m(4, 'Logo')}"></a></div>`;
  const sc = scan();
  const link = $('#a');
  const panel = $('#panel');
  link.remove();
  await flush();
  panel.append(link);
  await flush();
  expect(sc.hasBindingWithin(link)).toBe(true);
});

describe('current value of form fields', () => {
  test('an input whose value property was set directly (as React does) is stripped', async () => {
    const sc = scan();
    const input = document.createElement('input');
    input.value = m(1, 'Vorgabe');
    input.setAttribute('value', m(1, 'Vorgabe'));
    document.body.append(input);
    await flush();
    expect(input.value).toBe('Vorgabe');
    expect(sc.bindingsFor(input)).toMatchObject([{ id: 1, attribute: 'value' }]);
  });

  test('an updated input is stripped again', async () => {
    document.body.innerHTML = '<input id="i" value="x">';
    scan();
    const input = $('#i') as HTMLInputElement;
    input.value = m(2, 'Neu');
    input.setAttribute('value', m(2, 'Neu'));
    await flush();
    expect(input.value).toBe('Neu');
  });

  test('a textarea is stripped', async () => {
    scan();
    const textarea = document.createElement('textarea');
    textarea.textContent = m(3, 'Text');
    textarea.value = m(3, 'Text');
    document.body.append(textarea);
    await flush();
    expect(textarea.value).toBe('Text');
  });

  test.each(['submit', 'button', 'reset'])('a translated %s input is bound', (type) => {
    document.body.innerHTML = `<input id="i" type="${type}" value="${m(5, 'Senden')}">`;
    const sc = scan();
    expect(sc.bindingsFor($('#i')).map((b) => b.id)).toEqual([5]);
    expect(($('#i') as HTMLInputElement).value).toBe('Senden');
  });

  test('an untouched input keeps following its value attribute', () => {
    document.body.innerHTML = `<input id="i" value="${m(6, 'Alt')}">`;
    scan();
    $('#i').setAttribute('value', 'Neu');
    expect(($('#i') as HTMLInputElement).value).toBe('Neu');
  });

  test('text typed by the user is left alone', async () => {
    document.body.innerHTML = `<input id="i" value="${m(4, 'Alt')}">`;
    scan();
    const input = $('#i') as HTMLInputElement;
    input.value = 'getippt';
    input.setAttribute('value', m(4, 'Alt'));
    await flush();
    expect(input.value).toBe('getippt');
  });
});

test('addAttributes scans further attributes, now and later', async () => {
  document.body.innerHTML = `<p id="p" data-tip="${m(1, 'Tipp')}"></p>`;
  const sc = scan();
  sc.addAttributes(['data-tip']);
  expect($('#p').getAttribute('data-tip')).toBe('Tipp');
  $('#p').setAttribute('data-tip', m(2, 'Neu'));
  $('#p').setAttribute('title', m(3, 'Titel'));
  await flush();
  expect(sc.bindingsFor($('#p')).map((b) => b.id)).toEqual([2, 3]);
});

test('addAttributes keeps the translations found before', () => {
  document.body.innerHTML = `<p id="p" title="${m(1, 'Titel')}">${m(2, 'Text')}</p>`;
  const sc = scan();
  const ids = () => sc.bindingsFor($('#p')).map((b) => b.id);
  const before = ids();
  sc.addAttributes(['data-tip']);
  expect(ids()).toEqual(before);
  expect(before).toHaveLength(2);
});

describe('a sentence with a link, when a framework updates only some of its text nodes', () => {
  const setup = () => {
    document.body.innerHTML = `<p id="p">${m(1, 'Bitte <a id="l">AGB</a> lesen')}</p>`;
    const sc = scan();
    const nodes = $('#p').childNodes;
    const [start, end] = [nodes[0] as Text, nodes[2] as Text];
    const [markedStart, markedEnd] = m(1, '|').split('|') as [string, string];
    const state = () => ({
      ids: sc.bindingsFor($('#p')).map((b) => b.id),
      link: sc.isInsideTranslation($('#l')),
    });
    return { start, end, markedStart, markedEnd, state };
  };
  const bound = { ids: [1], link: true };

  test('the first one', async () => {
    const { start, markedStart, state } = setup();
    expect(state()).toEqual(bound);
    start.nodeValue = `${markedStart}Nun `;
    await flush();
    expect(state()).toEqual(bound);
  });
  test('the last one', async () => {
    const { end, markedEnd, state } = setup();
    end.nodeValue = ` beachten${markedEnd}`;
    await flush();
    expect(state()).toEqual(bound);
    expect(end.nodeValue).toBe(' beachten');
  });
  test('one after the other, then both', async () => {
    const { start, end, markedStart, markedEnd, state } = setup();
    for (const update of [
      () => (end.nodeValue = ` a${markedEnd}`),
      () => (start.nodeValue = `${markedStart}b `),
      () => (end.nodeValue = ` c${markedEnd}`),
      () => {
        start.nodeValue = `${markedStart}d `;
        end.nodeValue = ` d${markedEnd}`;
      },
    ]) {
      update();
      await flush();
      expect(state()).toEqual(bound);
    }
  });
  test('the first one with unmarked text: the sentence is gone', async () => {
    const { start, state } = setup();
    start.nodeValue = 'fest ';
    await flush();
    expect(state()).toEqual({ ids: [], link: false });
  });
});
