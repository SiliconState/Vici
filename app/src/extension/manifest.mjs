// Ours, made from Wasm Spindle's own, so that a later Spindle brings what it needs with it.
export function manifestFrom(spindle, { name, version }) {
  const { sandbox, homepage_url: _, commands: __, ...rest } = spindle, policy = spindle.content_security_policy;
  if (!policy.sandbox.startsWith('sandbox allow-scripts allow-modals;')) throw Error('Wasm Spindle’s sandbox policy has changed: look at it, and at how frames are sealed, before building on it.');
  return { ...rest, name, short_name: name, version, minimum_chrome_version: '152',
    description: 'A shared canvas that becomes the tools you ask for. It lives on your computers, not on someone else’s.',
    action: { default_title: `Open ${name}` }, commands: { _execute_action: { suggested_key: { default: 'Alt+Shift+F', mac: 'MacCtrl+Shift+F' }, description: `Open ${name}` } },
    background: { service_worker: 'space-worker.js', type: 'module' }, sandbox: { pages: [...sandbox.pages, 'frame.html'] },
    content_security_policy: { ...policy, sandbox: policy.sandbox.replace('sandbox allow-scripts allow-modals;', 'sandbox allow-scripts allow-modals allow-forms;') } };
}
