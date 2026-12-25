// Signing in with ChatGPT, in the panel.
import { NAME } from '../name.mjs'; import { el } from './canvas.mjs'; import { USAGE } from '../models/plan.mjs';

// The ChatGPT logo as OpenAI gives it out for its sign-in button (developers.openai.com/siwc/website): black on white or white on black, and not changed in any other way.
const D = 'M11.8102 19.1625C11.2327 19.1625 10.6841 19.0528 10.1643 18.8334C9.64459 18.6139 9.18259 18.3078 8.77834 17.9151C8.33944 18.0653 7.88322 18.1404 7.40967 18.1404C6.63582 18.1404 5.91972 17.9498 5.26137 17.5686C4.60302 17.1875 4.07172 16.6677 3.66747 16.0094C3.27477 15.351 3.07842 14.6176 3.07842 13.8091C3.07842 13.4742 3.12462 13.1103 3.21702 12.7176C2.75502 12.2903 2.39697 11.7994 2.14287 11.245C1.88877 10.679 1.76172 10.09 1.76172 9.47785C1.76172 8.85415 1.89454 8.25355 2.16019 7.67605C2.42584 7.09855 2.79544 6.6019 3.26899 6.1861C3.75409 5.75875 4.31427 5.46422 4.94952 5.30252C5.07657 4.64417 5.34222 4.05512 5.74647 3.53537C6.16227 3.00407 6.67047 2.58827 7.27107 2.28797C7.87167 1.98767 8.51269 1.83752 9.19414 1.83752C9.77164 1.83752 10.3203 1.94725 10.84 2.1667C11.3598 2.38615 11.8218 2.69222 12.226 3.08492C12.6649 2.93477 13.1211 2.8597 13.5947 2.8597C14.3685 2.8597 15.0846 3.05027 15.743 3.43142C16.4013 3.81257 16.9269 4.33232 17.3196 4.99067C17.7238 5.64902 17.9259 6.38245 17.9259 7.19095C17.9259 7.5259 17.8797 7.88973 17.7873 8.28242C18.2493 8.70977 18.6074 9.20643 18.8615 9.77238C19.1156 10.3268 19.2426 10.91 19.2426 11.5222C19.2426 12.1459 19.1098 12.7465 18.8442 13.324C18.5785 13.9015 18.2031 14.4039 17.718 14.8313C17.2445 15.2471 16.6901 15.5358 16.0548 15.6975C15.9278 16.3559 15.6564 16.9449 15.2406 17.4647C14.8363 17.996 14.3339 18.4118 13.7333 18.7121C13.1327 19.0124 12.4917 19.1625 11.8102 19.1625ZM7.53094 16.9969C8.10844 16.9969 8.61087 16.8756 9.03822 16.6331L12.2953 14.762C12.4108 14.6811 12.4686 14.5714 12.4686 14.4328V12.9429L8.27592 15.351C8.02182 15.5012 7.76772 15.5012 7.51362 15.351L4.23919 13.4626C4.23919 13.4973 4.23342 13.5377 4.22187 13.5839C4.22187 13.6301 4.22187 13.6994 4.22187 13.7918C4.22187 14.3808 4.36047 14.9237 4.63767 15.4203C4.92642 15.9054 5.32489 16.2866 5.83309 16.5638C6.34129 16.8525 6.90724 16.9969 7.53094 16.9969ZM7.70419 14.1729C7.77349 14.2076 7.83702 14.2249 7.89477 14.2249C7.95252 14.2249 8.01027 14.2076 8.06802 14.1729L9.36739 13.4279L5.19207 11.0024C4.93797 10.8523 4.81092 10.6271 4.81092 10.3268V6.56725C4.23342 6.82135 3.77142 7.21405 3.42492 7.74535C3.07842 8.2651 2.90517 8.8426 2.90517 9.47785C2.90517 10.0438 3.04954 10.5866 3.33829 11.1064C3.62704 11.6261 4.00242 12.0189 4.46442 12.2845L7.70419 14.1729ZM11.8102 18.0191C12.4224 18.0191 12.9768 17.8805 13.4734 17.6033C13.9701 17.3261 14.3628 16.9449 14.6515 16.4598C14.9403 15.9747 15.0846 15.4319 15.0846 14.8313V11.0891C15.0846 10.9505 15.0269 10.8465 14.9114 10.7772L13.5947 10.0149V14.8486C13.5947 15.1489 13.4676 15.3741 13.2135 15.5243L9.93912 17.4127C10.5051 17.817 11.1288 18.0191 11.8102 18.0191ZM12.4686 11.6781V9.32192L10.5108 8.21312L8.53579 9.32192V11.6781L10.5108 12.7869L12.4686 11.6781ZM7.40967 6.15145C7.40967 5.85115 7.53672 5.62592 7.79082 5.47577L11.0652 3.58735C10.4993 3.1831 9.87559 2.98097 9.19414 2.98097C8.58199 2.98097 8.02759 3.11957 7.53094 3.39677C7.03429 3.67397 6.64159 4.05512 6.35284 4.54022C6.07564 5.02532 5.93704 5.56817 5.93704 6.16878V9.89365C5.93704 10.0323 5.99479 10.142 6.11029 10.2228L7.40967 10.9851V6.15145ZM16.2108 14.4328C16.7883 14.1787 17.2445 13.786 17.5794 13.2547C17.9259 12.7234 18.0992 12.1459 18.0992 11.5222C18.0992 10.9562 17.9548 10.4134 17.6661 9.89365C17.3773 9.3739 17.0019 8.9812 16.5399 8.71555L13.3002 6.84445C13.2309 6.79825 13.1673 6.78092 13.1096 6.79248C13.0518 6.79248 12.9941 6.8098 12.9363 6.84445L11.637 7.5721L15.8296 10.0149C15.9567 10.0842 16.0491 10.1766 16.1068 10.2921C16.1761 10.3961 16.2108 10.5231 16.2108 10.6733V14.4328ZM12.7284 5.6317C12.9825 5.47 13.2366 5.47 13.4907 5.6317L16.7825 7.55477C16.7825 7.47393 16.7825 7.36997 16.7825 7.24292C16.7825 6.68852 16.6439 6.163 16.3667 5.66635C16.101 5.15815 15.7141 4.7539 15.2059 4.4536C14.7093 4.1533 14.1318 4.00315 13.4734 4.00315C12.8959 4.00315 12.3935 4.12442 11.9661 4.36697L8.70904 6.23808C8.59354 6.31892 8.53579 6.42865 8.53579 6.56725V8.0572L12.7284 5.6317Z';
export function logo() {
  const at = 'http://www.w3.org/2000/svg', svg = document.createElementNS(at, 'svg'), path = document.createElementNS(at, 'path'); svg.setAttribute('viewBox', '0 0 21 21'); svg.setAttribute('class', 'gpt'); svg.setAttribute('aria-hidden', 'true'); path.setAttribute('d', D); svg.append(path); return svg;
}

const isPlan = (r) => !!r?.is?.startsWith('chatgpt|'), WAYS = { limit: 'Manage usage', ended: 'Sign in again' }; // the bar has the same words
/** What was begun in this tab, which goes to OpenAI and comes back by itself: no other tab has anything to do with it. With a value it is written down; without one it is given back, once. */
const away = (v) => { try { if (v) return void sessionStorage.setItem('planning', JSON.stringify(v)); const was = JSON.parse(sessionStorage.getItem('planning')); sessionStorage.removeItem('planning'); return was; } catch { return null; } };
/** Signing in with ChatGPT, as a person sees it: one button, what to do in the other tab, who is signed in, and where to see what was used. `plans` knows how it stands. */
export class ChatGPT {
  constructor(sheet) { Object.assign(this, { sheet, began: null, told: null }); sheet.plans.on(() => this.came()); sheet.canvas.onRefused = (e) => this.refused(e); const { models, plans } = sheet; sheet.canvas.planEnded = models.planEnded = () => !models.localOnly && plans.all.some((x) => x.how?.ended); }
  button(text, run, cls = '') { const b = this.sheet.button(text, run, cls); b.prepend(logo()); return b; }
  /** What stands among the ways to get a model. `first`: nothing else has the black button. */
  ways(first) {
    const { plans } = this.sheet, x = plans.in; if (x) return []; const known = plans.all.find((y) => y.how?.known), again = known?.how.ended ? 'Sign in again' : 'Continue with ChatGPT';
    return [this.button(again, () => this.go(), first && plans.all.length ? 'primary' : ''), known ? this.sheet.button('Another account', () => this.go(true)) : null];
  }
  /** Who is signed in, once somebody is. */
  view() {
    const { sheet } = this, { plans, models } = sheet, x = plans.in ?? plans.all.find((y) => y.how?.ended); if (!x) return null; const { on, account } = x.how;
    const whose = [account, x.name && `on ${x.name}`].filter(Boolean).join(', '), title = el('b', { textContent: !on ? 'Your ChatGPT sign-in has ended' : isPlan(models.first) ? 'Using ChatGPT plan' : 'Signed in with ChatGPT' }), who = el('small', { textContent: whose, title: whose });
    return el('div', { className: 'plan' }, logo(), title, on && el('a', { href: USAGE, target: '_blank', rel: 'noreferrer', textContent: 'Manage usage' }), who, on && sheet.button('Sign out', (b) => { b.disabled = true; this.out(x); }, 'link'));
  }

  async go(other = false) {
    const { sheet } = this, { plans, canvas, beside, choice } = sheet, own = (y) => !!beside && y.by.startsWith(beside.id), x = plans.all.find(own) ?? plans.all.find((y) => y.how?.known) ?? plans.all[0]; choice.show(null);
    if (plans.own) return plans.own.signIn(other).then(() => { this.began = { by: 'here' }; return this.came(); }, (e) => { if (!e) return; choice.say(e.message); canvas.panel('model'); }); // the extension does all of it by itself; whoever closed that tab again knows why nothing happened
    if (!x) return choice.show(this.elsewhere());
    const same = own(x) && location.protocol.startsWith('http'), tab = same ? null : window.open('', '_blank'); if (tab) tab.opener = null; // on the very computer that runs the program, the browser comes back to this page by itself
    try {
      const { url, back } = await plans.ask(x.sid, 'begin', { other, ...(same && { back: `${location.origin}${location.pathname}${location.hash}` }) }); if (back) { canvas.goes(); await canvas.saveNow(); away({ on: sheet.address, by: x.by, at: Date.now() }); location.href = url; return; }
      this.began = { by: x.by }; tab?.location.replace(url); choice.show(this.waits(x, url));
    } catch (e) { tab?.close(); choice.say(e.message); }
  }
  /** Meanwhile. A machine in another place cannot be reached by what OpenAI sends the browser to: then that address is carried there by hand. */
  waits(x, url) {
    const { sheet } = this, { plans, choice } = sheet; return el('div', {}, el('p', { className: 'small', textContent: 'Sign in at OpenAI in the other tab. This goes on by itself as soon as you are done.' }), sheet.row(el('a', { href: url, target: '_blank', rel: 'noreferrer', textContent: 'Open that page again' }), sheet.button('Never mind', () => { this.began = null; choice.show(null); })),
      el('p', { className: 'small', textContent: `Does it end at a page that cannot be opened? That happens when ${x.name} is another computer than this one. Copy the address of that page and paste it here:` }), sheet.field('http://127.0.0.1:…', 'Go on', (v) => plans.ask(x.sid, 'finish', { address: v })));
  }
  /** On a page from the web, with no machine: OpenAI signs nobody in there. */
  elsewhere() {
    const { sheet } = this; return el('div', {}, el('p', { className: 'small', textContent: `ChatGPT signs you in through a program on a computer of your own, and not through a page on the web. Open ${NAME} on this computer and connect it: then ChatGPT answers on this page too, for you alone.` }), sheet.thisComputer('chatgpt'), sheet.row(sheet.button('It is on another computer', () => { sheet.choice.show(null); sheet.addMachine(); }, 'link'), sheet.button('Never mind', () => sheet.choice.show(null), 'link')));
  }
  /** The program has just been connected because they wanted to sign in: on with that, as soon as it says that it can. */
  soon() { this.wants = Date.now(); this.came(); }

  /** Back from there in the same tab, and in the same canvas. */
  back() { const went = away(); if (went?.on === this.sheet.address && Date.now() - went.at < 900_000) this.began = { by: went.by, back: true }; this.came(); }
  /** A machine has told how it stands. If a sign-in began here, that may be the end of it. */
  async came() {
    if (this.wants && this.sheet.plans.all.some((y) => y.how)) { const late = Date.now() - this.wants > 60_000; this.wants = null; if (!late && !this.sheet.plans.in) return this.go(); }
    const { sheet, began: b } = this, { plans, models, canvas, choice } = sheet, x = b && plans.all.find((y) => y.by === b.by && y.how); if (!x) return; const { on, wrong, seen, models: list } = x.how;
    if (!on || wrong) { if (!wrong && !b.back) return; this.began = null; if (wrong) { choice.show(null); choice.say(wrong); canvas.panel('model'); } return; } // whoever only pressed Back finds everything as it was
    this.began = null; await models.look(); await models.settings();
    if (models.localOnly) { choice.show(null); return canvas.note('Signed in. This device only is on, so ChatGPT cannot answer.', 'Model settings', () => canvas.panel('model')); }
    const id = `${x.sid ? `machine:${x.by}|` : ''}${list[0]?.id}`, r = models.all.find((m) => m.id === id || m.also.includes(id)) ?? models.all.find(isPlan); if (r) await models.choose(r.id); choice.show(null); if (!r) return; if (!seen) return this.welcome(x, r);
    canvas.note(`You are signed in. “${r.name}” answers now.`, 'Choose another', () => canvas.panel('model')).prepend(logo());
  }
  /** Once, the first time: whose plan this uses from now on, and where one sees that. */
  welcome(x, r) {
    const { sheet } = this, d = sheet.dialog('You’re using your ChatGPT plan', el('p', { textContent: `“${r.name}” answers now, and what you ask for here counts towards your ChatGPT plan. It answers nobody else on this canvas. What you have used, and how much ${NAME} may use, is in ChatGPT’s settings.` }), sheet.row(el('a', { href: USAGE, target: '_blank', rel: 'noreferrer', textContent: 'Manage usage' }), el('span', { className: 'grow' }), sheet.button('Got it', () => d.remove(), 'primary')));
    d.querySelector('header').prepend(logo()); sheet.plans.ask(x.sid, 'seen').catch(() => {});
  }
  /** What helps when it would not answer. The bar says so itself, beside what was asked for; when it was a tool that asked, there is a note. */
  way() { if (this.sheet.canvas.planEnded()) return this.go(); window.open(USAGE, '_blank', 'noopener,noreferrer'); }
  refused({ why, message }) { const act = WAYS[why]; if (!act) return; this.told?.remove(); this.told = this.sheet.canvas.note(message, act, () => this.way(), 60_000); this.told.prepend(logo()); }
  async out(x) { const { plans, choice } = this.sheet; try { const { sure } = await plans.ask(x.sid, 'out', {}, 90_000); choice.say(sure === false ? `You are signed out here. OpenAI did not confirm it: to be sure, disconnect ${NAME} in ChatGPT’s settings.` : ''); } catch (e) { choice.say(e.message); } }
}
