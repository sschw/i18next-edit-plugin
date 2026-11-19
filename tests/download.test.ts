import { unzipSync, strFromU8 } from 'fflate';
import { downloadText, downloadZip } from '../src/editor/download';

let blobs: Blob[];
let clicked: { download: string; href: string }[];

beforeEach(() => {
  blobs = [];
  clicked = [];
  vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
    blobs.push(b as Blob);
    return `blob:${blobs.length}`;
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicked.push({ download: this.download, href: this.href });
  });
});

afterEach(() => vi.restoreAllMocks());

test('downloadText clicks an anchor with download name and revokes url', async () => {
  downloadText('de-common.json', '{"a":"ä"}\n');
  expect(clicked).toEqual([{ download: 'de-common.json', href: 'blob:1' }]);
  expect(await blobs[0]!.text()).toBe('{"a":"ä"}\n');
  expect(blobs[0]!.type).toContain('application/json');
  await vi.waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:1'));
  expect(document.querySelector('a[download]')).toBeNull();
});

test('downloadZip contains files at their paths', async () => {
  downloadZip('translations.zip', [
    { path: 'de/common.json', content: '{"a":"ä"}\n' },
    { path: 'en/cart.json', content: '{}\n' },
  ]);
  expect(clicked[0]!.download).toBe('translations.zip');
  const entries = unzipSync(new Uint8Array(await blobs[0]!.arrayBuffer()));
  expect(Object.keys(entries).sort()).toEqual(['de/common.json', 'en/cart.json']);
  expect(strFromU8(entries['de/common.json']!)).toBe('{"a":"ä"}\n');
  expect(blobs[0]!.type).toBe('application/zip');
});
