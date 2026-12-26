// TURN is a setting of this browser, never an address or credential from a
// shared canvas. Other tabs (and the extension's keeper) hear only a notice.
const KEY = 'turnRelay';
export function relayServer(url, username, credential, only) {
  if (!/^turns?:(?:[a-z0-9.-]+|\[[0-9a-f:]+\])(?::\d{1,5})?(?:\?transport=(udp|tcp))?$/i.test(url) || !username || !credential)
    throw Error('Enter a TURN address, username and password.');
  const server = { urls: url, username, credential };
  // Let the browser check the actual ICE configuration before saving it.
  try { new RTCPeerConnection({ iceServers: [server] }).close(); }
  catch { throw Error('This browser cannot use that TURN address.'); }
  return { server, only };
}
export async function relays(kv) {
  const channel = new BroadcastChannel(KEY);
  let current, version = 0;
  const refresh = async () => {
    const reading = ++version;
    // A new relay-only policy may be pending. Never fall back to direct on a
    // failed read, or let a slow read overwrite a more recent save.
    current = { only: true };
    try {
      const value = await kv.get(KEY);
      if (reading === version) current = value;
    } catch { /* leave new calls blocked until the setting can be read */ }
  };
  channel.onmessage = refresh;
  await refresh();
  return {
    server: () => current,
    async save(value) {
      await kv.set(KEY, value);
      version++; current = value;
      channel.postMessage('changed');
    },
    close: () => channel.close(),
  };
}
