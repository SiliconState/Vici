// After Wasm Spindle's own background script. The button opens the canvas; Spindle's panel stays one click away, in the canvas's settings.
import { startEngine } from 'spindle/shared.mjs';
chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
chrome.action.onClicked.addListener(async () => {
  const url = chrome.runtime.getURL('canvas.html'), [open] = (await chrome.runtime.getContexts({ contextTypes: ['TAB'] })).filter((c) => c.documentUrl?.startsWith(url));
  if (open) { await chrome.tabs.update(open.tabId, { active: true }); await chrome.windows.update(open.windowId, { focused: true }); } else await chrome.tabs.create({ url });
});
// The hidden page keeps canvases connected while no tab shows them, from the moment Chrome starts.
for (const e of [chrome.runtime.onStartup, chrome.runtime.onInstalled]) e.addListener(() => { startEngine().catch(() => {}); });
chrome.runtime.onInstalled.addListener(({ reason }) => { if (reason === 'install') chrome.tabs.create({ url: chrome.runtime.getURL('canvas.html') }); });
