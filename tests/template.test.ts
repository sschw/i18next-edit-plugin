import { diffTemplateTokens } from '../src/editor/template';

test('detects removed/added placeholders, nesting and tags', () => {
  expect(diffTemplateTokens('Hi {{name}}, <1>see</1> $t(a.b)', 'Hallo <1>sieh</1>')).toEqual({
    missing: ['{{name}}', '$t(a.b)'],
    added: [],
  });
  expect(diffTemplateTokens('{{count}} items', '{{count}} Dinge {{x}}')).toEqual({
    missing: [],
    added: ['{{x}}'],
  });
});

test('custom interpolation prefix/suffix', () => {
  expect(diffTemplateTokens('a %{n}', 'b %{n}', { prefix: '%{', suffix: '}' })).toEqual({
    missing: [],
    added: [],
  });
  expect(diffTemplateTokens('a %{n}', 'b', { prefix: '%{', suffix: '}' })).toEqual({
    missing: ['%{n}'],
    added: [],
  });
});

test('whitespace inside placeholders is ignored; counts matter', () => {
  expect(diffTemplateTokens('{{ name }}', '{{name}}')).toEqual({ missing: [], added: [] });
  expect(diffTemplateTokens('{{a}} {{a}}', '{{a}}')).toEqual({ missing: ['{{a}}'], added: [] });
});

test('reordering is fine; html tags are checked', () => {
  expect(diffTemplateTokens('<b>{{a}}</b> {{b}}', '{{b}} <b>{{a}}</b>')).toEqual({
    missing: [],
    added: [],
  });
  expect(diffTemplateTokens('a<br/>b', 'a b')).toEqual({ missing: ['<br/>'], added: [] });
});
