// A request is for one address only. A redirect is an answer, not permission to try another address.
import dns from 'node:dns/promises'; import http from 'node:http'; import https from 'node:https';
import { BlockList, isIP } from 'node:net'; import { networkInterfaces } from 'node:os';

const blocked = new BlockList(), world = new BlockList();
world.addSubnet('2000::', 3, 'ipv6');
for (const [ip, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3], ['168.63.129.16', 32]]) blocked.addSubnet(ip, bits);
for (const [ip, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) blocked.addSubnet(ip, bits, 'ipv6');

export function outside(ip, interfaces = networkInterfaces()) {
  const family = isIP(ip), type = family === 4 ? 'ipv4' : 'ipv6';
  if (!family || ip.includes('%') || (family === 6 && !world.check(ip, type)) || blocked.check(ip, type)) return false;
  // Even a public address may be this very machine or one of its neighbours.
  const here = new BlockList();
  for (const a of Object.values(interfaces).flat()) if (a && a.family.toLowerCase() === type) {
    if (a.cidr) here.addSubnet(a.address, Number(a.cidr.split('/')[1]), type);
    else here.addAddress(a.address, type);
  }
  return !here.check(ip, type);
}

export function requestFor(action) {
  if (typeof action.url !== 'string' || action.url.length > 4096) throw Error('Give one web address.');
  const u = new URL(action.url), host = u.hostname.replace(/^\[|\]$/g, '');
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.hash) throw Error('Use http or https without a login or #.');
  if (isIP(host) ? !outside(host) : !host.includes('.') || /(?:^|\.)(localhost|local|internal|lan|home|arpa)\.?$/i.test(host)) throw Error('That address could be on this network.');
  if (action.do === 'get') return { url: u.href };
  const { method = 'POST', headers = {}, body = '' } = action;
  if (typeof method !== 'string' || !['POST', 'PUT', 'PATCH', 'DELETE'].includes(method.toUpperCase())) throw Error('Send with POST, PUT, PATCH or DELETE.');
  if (typeof body !== 'string' || body.length > 64000 || !headers || typeof headers !== 'object' || Array.isArray(headers) || JSON.stringify(headers).length > 12000) throw Error('Use text for the body and short name: value pairs for headers.');
  const clean = Object.create(null);
  for (const [name, value] of Object.entries(headers)) {
    const k = name.toLowerCase();
    if (!/^[a-z0-9-]+$/.test(k) || /^(host|connection|transfer-encoding|content-length|expect|upgrade|te|trailer|via|forwarded|proxy-.*|x-forwarded-.*)$/.test(k) || k in clean || typeof value !== 'string' || /[^ -~]/.test(value)) throw Error('Use simple headers, without host, connection or length.');
    clean[k] = value;
  }
  return { url: u.href, method: method.toUpperCase(), headers: clean, body };
}

/** Both desktop tools and agents check every answer and connect to just one
 * checked address. Keep the original hostname for Host and TLS verification. */
export async function publicConnection(u, signal) {
  signal.throwIfAborted();
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const choices = isIP(host) ? [{ address: host, family: isIP(host) }] : await new Promise((ok, no) => {
    const stop = () => no(signal.reason);
    signal.addEventListener('abort', stop, { once: true });
    // An absolute name cannot pick up the local network's DNS search suffix.
    dns.lookup(host.endsWith('.') ? host : host + '.', { all: true }).then(ok, no).finally(() => signal.removeEventListener('abort', stop));
  });
  if (!choices.length || choices.some((x) => !outside(x.address))) throw Object.assign(Error('That address could be on this network.'), { code: 'NOT_PUBLIC' });
  signal.throwIfAborted();
  const { address, family } = choices[0];
  return { signal, family, agent: false, rejectUnauthorized: true, lookup: (_, options, give) => give(null, address, family) };
}

export async function visit(action, stop) {
  const { url, method = 'GET', headers, body } = requestFor(action), u = new URL(url);
  const connection = await publicConnection(u, AbortSignal.any([stop, AbortSignal.timeout(30000)]));
  const client = u.protocol === 'http:' ? http : https;
  return new Promise((ok, no) => {
    const r = client.request(u, { method, headers, ...connection }, (res) => {
      const parts = []; let size = 0;
      const end = () => ok({ status: res.statusCode, text: Buffer.concat(parts).toString('utf8').slice(0, 24000), ...(res.headers.location && { redirect: res.headers.location }) });
      res.on('data', (d) => { parts.push(d); if ((size += d.length) >= 96000) { end(); res.destroy(); } });
      res.on('end', end); res.on('error', no);
    });
    r.on('error', no); r.end(body);
  });
}
