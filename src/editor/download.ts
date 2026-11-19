import { zip, type ZipFile } from './zip';

function triggerDownload(fileName: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function downloadText(fileName: string, content: string): void {
  triggerDownload(fileName, new Blob([content], { type: 'application/json;charset=utf-8' }));
}

export function downloadZip(zipName: string, files: ZipFile[]): void {
  triggerDownload(zipName, new Blob([zip(files)], { type: 'application/zip' }));
}
