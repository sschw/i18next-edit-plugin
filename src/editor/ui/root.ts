export const STYLES = `
:host {
  all: initial;
  position: fixed;
  inset: auto 0 0 auto;
  z-index: 2147483646;
  font: 13px/1.4 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  color: #1f2328;
}
/*
 * Page rules (e.g. \`div { color: red }\`, \`* { font-family: … }\`) beat :host on the host
 * element itself, so inherited properties are reset explicitly on the top-level elements.
 */
.toolbar, dialog, .outline {
  font: 13px/1.4 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  font-style: normal;
  font-weight: 400;
  color: #1f2328;
  letter-spacing: normal;
  word-spacing: normal;
  text-align: left;
  text-indent: 0;
  text-transform: none;
  text-shadow: none;
  white-space: normal;
  direction: ltr;
  visibility: visible;
  cursor: auto;
  /* The UI is light only: don't take dark form controls from the page's color scheme. */
  color-scheme: light;
}
*, *::before, *::after { box-sizing: border-box; }
[hidden] { display: none !important; }
button, select, textarea {
  font: inherit;
  color: inherit;
  margin: 0;
}
button {
  cursor: pointer;
  border: 1px solid #d0d7de;
  background: #f6f8fa;
  border-radius: 6px;
  padding: 5px 10px;
  line-height: 1.4;
}
button:hover { background: #eef1f4; }
button:focus-visible, select:focus-visible, textarea:focus-visible {
  outline: 2px solid #0969da;
  outline-offset: 1px;
}
button.primary { background: #1f6feb; border-color: #1f6feb; color: #fff; }
button.primary:hover { background: #1a60d0; }
button.danger { color: #cf222e; }

.toolbar {
  position: fixed;
  /* Default place; ui/drag.ts sets the actual position inline. */
  right: 16px;
  bottom: 16px;
  /* Above the hover outline, which may cover page content right behind the toolbar. */
  z-index: 1;
  display: flex;
  gap: 6px;
  align-items: center;
  padding: 6px;
  background: #fff;
  border: 1px solid #d0d7de;
  border-radius: 10px;
  box-shadow: 0 8px 24px rgba(31, 35, 40, 0.18);
}
.toolbar[data-dragging] { user-select: none; }
.handle {
  padding: 5px 3px;
  border-color: transparent;
  background: transparent;
  color: #656d76;
  letter-spacing: -2px;
  cursor: grab;
  touch-action: none;
}
.handle:hover { background: #f6f8fa; }
.toolbar[data-dragging] .handle { cursor: grabbing; }
.toolbar select {
  border: 1px solid #d0d7de;
  border-radius: 6px;
  padding: 5px 6px;
  background: #fff;
}
.badge {
  display: inline-block;
  min-width: 18px;
  margin-left: 6px;
  padding: 0 5px;
  border-radius: 9px;
  background: #1f6feb;
  color: #fff;
  font-size: 11px;
  line-height: 18px;
  text-align: center;
}
.menu {
  position: absolute;
  right: 0;
  bottom: calc(100% + 8px);
  width: 340px;
  max-height: 60vh;
  overflow: auto;
  padding: 8px;
  background: #fff;
  border: 1px solid #d0d7de;
  border-radius: 10px;
  box-shadow: 0 8px 24px rgba(31, 35, 40, 0.18);
}
/* Open the menu towards the middle of the screen, wherever the toolbar was moved to. */
.toolbar[data-horizontal='left'] .menu { left: 0; right: auto; }
.toolbar[data-vertical='top'] .menu { top: calc(100% + 8px); bottom: auto; }
.menu p { margin: 4px 4px 8px; }
.row {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 2px 8px;
  align-items: center;
  padding: 6px 4px;
  border-bottom: 1px solid #eaeef2;
}
.row .note { grid-column: 1 / -1; font-size: 12px; color: #9a6700; }
.menu .actions { display: flex; gap: 6px; justify-content: space-between; margin-top: 8px; }
.warning { color: #9a6700; }
.muted { color: #656d76; }

.outline {
  position: fixed;
  z-index: 0;
  pointer-events: none;
  border: 2px solid #1f6feb;
  border-radius: 3px;
  background: rgba(31, 111, 235, 0.08);
}

dialog {
  width: min(560px, calc(100vw - 32px));
  padding: 16px;
  border: 1px solid #d0d7de;
  border-radius: 12px;
  box-shadow: 0 16px 48px rgba(31, 35, 40, 0.3);
  color: #1f2328;
  background: #fff;
}
dialog::backdrop { background: rgba(31, 35, 40, 0.35); }
dialog h2 { margin: 0 0 8px; font-size: 15px; }
dialog dl { display: grid; grid-template-columns: auto 1fr; gap: 2px 12px; margin: 0 0 12px; }
dialog dt { color: #656d76; }
dialog dd { margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; word-break: break-all; }
dialog label { display: block; margin: 10px 0 4px; font-weight: 600; }
dialog .original {
  white-space: pre-wrap;
  padding: 6px 8px;
  border-radius: 6px;
  background: #f6f8fa;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
dialog textarea {
  width: 100%;
  min-height: 96px;
  padding: 8px;
  background: #fff;
  border: 1px solid #d0d7de;
  border-radius: 6px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  resize: vertical;
}
dialog .notice { margin: 8px 0; padding: 6px 8px; border-radius: 6px; background: #fff8c5; }
dialog .picker { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
dialog .picker button[aria-pressed='true'] { background: #ddf4ff; border-color: #54aeff; }
dialog .buttons, dialog .question { display: flex; gap: 8px; justify-content: flex-end; align-items: center; margin-top: 14px; }
dialog .spacer { flex: 1; }
`;

export interface EditorRoot {
  host: HTMLElement;
  root: ShadowRoot;
  /** Puts the editor back into the page if the page has removed it. */
  attach(): void;
}

export function createShadowRoot(doc: Document): EditorRoot {
  const host = doc.createElement('div');
  host.setAttribute('data-i18next-edit-root', '');
  const root = host.attachShadow({ mode: 'open' });
  const style = doc.createElement('style');
  style.textContent = STYLES;
  root.append(style);
  // Typing in the editor must not trigger the app's keyboard shortcuts.
  for (const type of ['keydown', 'keyup', 'keypress']) {
    root.addEventListener(type, (e) => e.stopPropagation());
  }

  const attach = () => {
    if (!host.isConnected) doc.body?.append(host);
  };
  attach();
  // Libraries like Turbo navigate by replacing the body, and the editor with it.
  const observer = new MutationObserver(() => {
    attach();
    watchBody();
  });
  const watchBody = () => {
    for (const parent of [doc, doc.documentElement]) {
      if (parent) observer.observe(parent, { childList: true });
    }
  };
  watchBody();
  return { host, root, attach };
}
