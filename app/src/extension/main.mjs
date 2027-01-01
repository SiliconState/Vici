// The canvas in a tab of the extension: pieces sealed by our service worker, models and keys through Wasm Spindle's engine, Linux
// beside it, and a hidden page that keeps the canvas connected when this tab is closed.
import { THIS_COMPUTER, keepOriginRule, startEngine } from 'spindle/shared.mjs';
import { boot } from '../canvas/app.mjs';
import { spindle } from '../models/spindle.mjs'; import { plan } from './plan.mjs';
import { linux } from './linux.mjs';
const engine = spindle(), up = startEngine().catch((e) => console.warn('The hidden page did not start:', e));
/** The web, for a piece the person allowed: as any page would, and where a site does not let pages in, with Chrome's own leave for that one site. */
async function web(url, o, tool = null) {
  try { return await fetch(url, o); } catch (e) {
    if (tool) await tool.check();
    const u = new URL(url), origins = [`${u.protocol}//${u.hostname}/*`]; if (!(await chrome.permissions.contains({ origins })) && !(await chrome.permissions.request({ origins }).catch(() => false))) throw Error(`Chrome was not allowed to reach ${u.hostname}.`);
    await letIn(u.hostname);
    // Chrome access can help later, but the first send may have arrived.
    // Only retry a plain read, and check again after Chrome's own prompt.
    if (tool) {
      if (!tool.read) throw e;
      await tool.check();
    }
    return fetch(url, o);
  }
}
/** Spindle keeps its agents off the home network. This tab, asked by the person, may reach the one device they named; the agents still may not. */
async function letIn(host) { if (!/^[\d.]+$|\.(local|lan|internal)$|^[^.]+$/.test(host) || !chrome.declarativeNetRequest) return; const { id: tab } = await chrome.tabs.getCurrent(), rules = await chrome.declarativeNetRequest.getSessionRules(), id = 900_000 + rules.filter((r) => r.id >= 900_000).length; await chrome.declarativeNetRequest.updateSessionRules({ addRules: [{ id, priority: 10, action: { type: 'allow' }, condition: { tabIds: [tab], requestDomains: [host], resourceTypes: ['xmlhttprequest'] } }] }).catch(() => {}); }
/** Model servers on this computer refuse pages they do not know, so Chrome is asked once for leave to reach them. */
async function findHere() { if (await chrome.permissions.request({ origins: THIS_COMPUTER })) { await keepOriginRule(); await engine.ask('lookForModels', { local: true, force: true }).catch(() => {}); } }
await up; await boot({ frameUrl: 'frame.html', network: false, sources: () => [engine], web, linux: linux(), extras: { plan: plan(engine), models: [{ text: 'Find models on this computer', run: findHere }, { text: 'Keys and sign-ins', run: () => chrome.tabs.create({ url: chrome.runtime.getURL('panel.html') }) }] } });
