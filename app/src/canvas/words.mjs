// What a tool can call, for somebody who writes one by hand: the editor offers these. What a model is told stands in guide.mjs, and the long version in docs/tools.md.
/** [name, what is put in (with places to fill in), how it reads, what it does] */
export const SPACE = [
  ['watch', "watch('${kind}', (${rows}) => {\n\t${}\n})", "('task', tasks => …)", 'Runs now, and again after every change by anyone. Draw from here.'],
  ['watchChanges', "watchChanges('${kind}', (${ids}) => {\n\t${}\n})", "('task', ids => …)", 'All record IDs once, then only the changed IDs. Use space.get(id); null means removed.'],
  ['add', "add('${kind}', { ${} })", "('task', { title })", 'Makes a record that everyone has, and gives back its id.'],
  ['set', 'set(${id}, { ${} })', '(id, { done: true })', 'Changes only the fields given.'],
  ['remove', 'remove(${id})', '(id)', 'Takes a record away. Undo brings it back.'],
  ['list', "list('${kind}')", "('task')", 'All records of a kind, oldest first.'],
  ['get', 'get(${id})', '(id)', 'One record, or null: { id, …fields, $by, $at }.'],
  ['me', 'me', '.name  .color', 'Who is using the tool here.'],
  ['people', 'people((${list}) => {\n\t${}\n})', '(list => …)', 'Who is in the canvas, now and after every change: [{ name, color, me, here, role }].'],
  ['say', "say('${topic}', ${data})", "('ping', data)", 'Reaches everyone at once and is not kept: pointers, games.'],
  ['hear', "hear('${topic}', (${data}, ${from}) => {\n\t${}\n})", "('ping', (data, from) => …)", 'Hears what others say.'],
  ['ask', 'ask(${text})', "('Summarise: ' + text)", 'Asks this person’s own model. With { json: true } it gives back a value.'],
  ['fetch', "fetch('https://${}')", "('https://…')", 'The web, like fetch(). Reading and sending need separate permission.'],
  ['spread', 'spread(${items}, (${item}) => {\n\treturn ${}\n})', '(items, (item, data) => answer)', 'Helpers may get inputs. For private work pass { localOnly: true }. Use timeout in ms, job.stop() and job.partial().'],
  ['addFile', 'addFile(${file})', '(file)', 'Keeps a file in the canvas, and gives back its id.'],
  ['openFile', 'openFile(${id})', '(id)', 'A file that is in the canvas, to read.'],
  ['saveFile', 'saveFile(${id})', '(id)', 'Offers the person a file to save.'],
  ['run', "run('${}')", "('python3 …')", 'A Linux command, where there is one. Gives { ok, output }.'],
  ['hand', "hand('${agent}', ${text})", "('Scout', text)", 'Gives an agent a job. Asks the person first.'],
  ['thinking', 'thinking((${list}) => {\n\t${}\n})', '(list => …)', 'How this person’s own requests are being worked out, live: [{ id, text, on, state, steps }].'],
  ['open', "open('https://${}')", "('https://…')", 'Opens a page in a new tab.'],
  ['build', "build('${}')", "('a timer')", 'Has the person’s model make or change a tool.'],
];
export const PIECE = [
  ['keep', 'keep({ ${} })', "({ filter: 'mine' })", 'Remembers something for this person only.'],
  ['kept', 'kept', '.filter', 'What keep() has remembered.'],
  ['change', "change('${}')", "('add a due date')", 'Has the person’s model change this tool.'],
  ['size', 'size(${width}, ${height})', '(460, 560)', 'Makes this tool larger or smaller, for everyone.'],
  ['rename', "rename('${}')", "('Board')", 'Gives this tool another name.'],
  ['name', 'name', '', 'What this tool is called.'],
];
/** The colours and shapes of the canvas, for var(--…). */
export const LOOK = ['card', 'ink', 'muted', 'line', 'wash', 'accent', 'on-accent', 'good', 'warn', 'bad', 'font', 'mono', 'round'];
