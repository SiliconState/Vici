// Studio, through the glass of two different browsers. No model or computer outside the test is needed.
import assert from 'node:assert/strict';
import { check, done } from './check.mjs'; import { until, sleep } from './chrome.mjs'; import { here, visit } from './visit.mjs';
const Z = 'Studio', size = [1280, 940], a = await visit('studio', { size });
await a.p.run((l) => app.sheet.pair(l), a.home.line);
const link = await a.p.run(async () => { await app.sheet.invite(); return [...document.querySelectorAll('#sheet input')].find((i) => i.value.includes('~')).value; });
await a.p.run(() => app.space.set({ '_piece:board': { $gone: true } }));
await until('kept at home', () => a.p.run(() => [...app.net.homes.values()].some((h) => h.saved)));
await a.p.run(() => { app.sheet.toggle(true); [...document.querySelectorAll('#sheet [data-part=ready] button')].find(b => b.textContent === 'Studio').click(); });
await until(Z, () => a.piece(Z));
const b = await visit('studio-bo', { url: here(link,a.home), who: 'Bo', size }), both = [a,b];
const inside = (x, ...args) => x.p.inside(Z, ...args), click = async (x, sel) => x.p.click(...await x.p.find(Z, sel));
const wait = (what, test, ...args) => until(what, async () => (await Promise.all(both.map(x => inside(x, test, ...args)))).every(Boolean));
const rest = x => until('the photograph is ready', () => inside(x, () => !job && !keep.disabled), 18000);
await Promise.all(both.map(async x => { const piece = await until(Z, () => x.piece(Z)); await x.p.run(id => { app.sheet.toggle(false); app.canvas.together.helps(true); app.canvas.fit(false, id); }, piece.id); await x.still(); }));
let id;
await check('the seven solids are visible, not saved, and put on the table just once when both begin', async () => {
  await wait('all seven in the picture', () => solids.length === 7 && new Set(image?.ids.map(v => v & 63)).size === 8);
  await rest(a); await a.shot('studio');
  for (const x of both) assert.deepEqual(await x.p.run(() => [app.space.state.list('solid').length,app.space.state.get('studio:light')]), [0,null]);
  await Promise.all(both.map((x,i) => inside(x, i => { choose('solid:start0'); $(i ? '#steps button[title=Higher]' : '#paints [title=fern]').click(); }, i)));
  await wait('both edits on the one arrangement', () => space.list('solid').length === 7 && space.get('studio:light') && START.every(s => space.get(s.id)) && find('solid:start0').y === .1 && find('solid:start0').colour === 'fern');
});
// Choose a point inside the new solid, not on its bounding box or the toolbar.
async function centre(x, id) {
  const at = await inside(x, id => {
    const {W,H,ids} = image, target = solids.findIndex(o => o.id === id)+1; let a=0,b=0,n=0;
    for (let i=0;i<ids.length;i++) if (ids[i] === target) { a+=i%W; b+=Math.floor(i/W); n++; }
    return [(a/n+.5)/W,(b/n+.5)/H];
  }, id);
  return x.p.run(([u,v]) => { const r=[...app.canvas.frames.values()].find(f=>f.name==='Studio').el.getBoundingClientRect(); return [r.left+r.width*u,r.top+r.height*v]; }, at);
}
await check('Ana slides a new ball with the mouse; Bo sees it before she lets go', async () => {
  await click(a, '[title="Add ball"]'); id = await inside(a, () => selected);
  await wait('the new ball', id => space.get(id)?.shape === 'ball' && image.ids.includes(8), id);
  const [x,y] = await centre(a,id), mouse = (type,dx) => a.p.send('Input.dispatchMouseEvent', { type, x:x+dx, y, button:'left', buttons:type==='mouseReleased'?0:1, clickCount:1 });
  const before = await inside(a, id => find(id).x,id);
  await a.p.move(x,y); await mouse('mousePressed',0);
  try {
    await mouse('mouseMoved',-25); await mouse('mouseMoved',-58);
    await wait('moving but not saved', (id,before) => find(id).x < before-.2 && space.get(id).x === before, id,before);
  } finally { await mouse('mouseReleased',-58); }
  const after=await inside(a,id=>find(id).x,id); assert.notEqual(before,after);
  await wait('at rest and saved together', (id,x) => find(id).x === x && space.get(id).x === x && !previews.size, id,after);
});
await check('size and colour change together, without taking each other back', async () => {
  await b.p.click(...await centre(b,id)); assert.equal(await inside(b, () => selected),id);
  const old=await inside(a,()=>chosen().width);
  await Promise.all([click(a,'#paints [title=plum]'),click(b,'[title=Bigger]')]);
  await wait('bigger and plum for both', (id,w) => space.get(id)?.width>w && space.get(id)?.colour==='plum',id,old);
  await a.shot('studio-edit');
});
await check('a bad answer or no model leaves the table alone; a good description adds two solids', async () => {
  const good = {shape:'capsule',material:'glaze',colour:'blue',x:2,y:0,z:-1.3,width:.55,height:1.4,depth:.55,turn:0};
  const scene=()=>inside(a,()=>space.list('solid').map(clean)), before=await scene();
  await click(a,'#describe'); await a.p.type('Two glazed capsules');
  const answer = async reply => {
    await a.p.run(reply=>{app.canvas.askFor=async (f,text,options)=>{ if (!reply || !options.json || !text.includes('Two glazed capsules')) throw Error('No answer'); return reply; };}, reply);
    await inside(a,()=>{ $('#notice').hidden=true; ask.requestSubmit(); }); await until('answered',()=>inside(a,()=>!words.disabled));
  };
  for (const reply of [null, JSON.stringify([good,{...good,width:1e300}]),JSON.stringify([{...good,turn:'30'}]),'[{}]']) {
    await answer(reply); assert(await inside(a,()=>!$('#notice').hidden && !!$('#notice').textContent)); assert.deepEqual(await scene(),before);
  }
  await answer(JSON.stringify([good,{...good,x:-2.35,height:.82}])); await wait('two more',()=>solids.length===10 && space.list('solid').length===10);
  await inside(a,()=>{ $('#notice').hidden=true; });
});
await check('a real tile delivered late cannot touch a new picture, and the view is private', async () => {
  await inside(a,()=>{
    const run=space.spread; globalThis.late=null;
    space.spread=function(items,work,options) {
      const put=options.onPart; space.spread=run;
      return run.call(this,items,work,{...options,onPart(...args){ put(...args); globalThis.late=()=>put(...args); }});
    };
    changed();
  });
  await until('a tile arrived',()=>inside(a,()=>!!late && !!job));
  const yaw=await inside(b,()=>view.yaw);
  assert(await inside(a,async()=>{
    const old=job; camera(view.yaw+.14,view.tilt,view.far); await new Promise(requestAnimationFrame);
    const hash=()=>{ let h=0; for (const x of new Uint32Array(ctx.getImageData(0,0,picture.width,picture.height).data.buffer)) h=Math.imul(31,h)+x|0; return h; };
    const was=hash(); late(); return old!==job && was===hash();
  }));
  assert.equal(await inside(b,()=>view.yaw),yaw);
});
await check('a finished ten-solid photograph, the same pixels in different tiles, saved as a file', async () => {
  const t=Date.now(); await rest(a); const ms=Date.now()-t; await a.shot('studio-ten');
  const quality=await inside(a,()=>{
    const {W,H,raw,ids}=image,d=ctx.getImageData(0,0,W,H).data;
    let lo=255,hi=0,n=0; for(let i=0;i<d.length;i+=4){lo=Math.min(lo,d[i]);hi=Math.max(hi,d[i]);if(d[i]+d[i+1]+d[i+2]>80)n++;}
    return [raw.every(Number.isFinite),raw.some(v=>v>0),new Set(ids.map(v => v & 63)).size,hi-lo,n/(W*H),W,H];
  });
  assert(quality[0] && quality[1] && quality[2]>=7 && quality[3]>100 && quality[4]>.6, String(quality)); assert.deepEqual(quality.slice(-2),[820,600]);
  assert(await inside(a,()=>{
    const t={x:355,y:265,w:29,h:39,start:4,count:12}, data=room(solids,light,view,820,600), first=render(t,data), again=render(t,JSON.parse(JSON.stringify(data))), wide=render({...t,x:350,y:262,w:50,h:50},data);
    return first.some(v=>v>50) && first.every((v,i)=>v===again[i] && v===wide[(Math.floor(i/116)+3)*200+20+i%116]);
  }));
  const photo = await inside(a,()=>view);
  const tile = x => inside(x, view=>Array.from(render({x:244,y:171,w:32,h:32,start:4,count:12},room(solids,light,view,820,600))),photo);
  assert.deepEqual(await tile(a),await tile(b));
  await click(a,'#keep'); await until('saved',()=>b.p.run(()=>app.space.state.list('file').some(f=>f.name==='Studio.png' && f.size>10000 && f.type==='image/png')));
  const help = await inside(a,()=>$('#helpers').textContent);
  return `820 × 600, ${ms} ms after the turn${help ? ', '+help : ''}`;
},22000);
await check('Bo can lift, stretch and copy a solid, delete the copy with a key and turn the light', async () => {
  const old=await inside(b,()=>chosen().x); await b.p.key('ArrowRight'); await wait('key moved it', (id,x)=>find(id).x>x,id,old);
  const pos = await b.p.find(Z,'#lift'); await b.p.drag(pos,[pos[0],pos[1]-32]);
  await wait('lifted',id=>find(id).y>.1,id);
  await click(b,'#longer'); await click(b,'[title="Increase depth"]');
  await wait('only the depth grew',id=>find(id).depth>find(id).width,id);
  await click(b,'#copy'); await wait('copied',()=>solids.length===11); await b.p.key('Delete'); await wait('removed',()=>solids.length===10);
  const at = await b.p.find(Z,'#dial'); await b.p.drag(at,[at[0]+34,at[1]-22]);
  await wait('sun turned and raised',()=>space.get('studio:light').angle>-40 && light.high>50);
});
await check('a two-finger pinch changes only the view at Ana’s', async () => {
  const [x,y]=await a.p.find(Z,'#picture'), before=await inside(a,()=>view.far);
  const pinch=(type,span)=>a.p.send('Input.dispatchTouchEvent',{type,touchPoints:span?[{x:x-span,y,id:1},{x:x+span,y,id:2}]:[]});
  await a.p.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
  await pinch('touchStart',85); await pinch('touchMove',112); await pinch('touchEnd');
  await until('closer',()=>inside(a,w=>view.far<w && piece.kept.far===view.far,before));
  assert.equal(await inside(b,()=>view.far),before); await a.p.send('Emulation.setTouchEmulationEnabled',{enabled:false});
});
await check('bad fields and a thousand records are bounded, including in a narrow frame', async () => {
  const piece=await a.piece(Z);
  await a.p.run(id=>app.space.set({[id]:{w:320},'studio:light':{angle:-1e300,high:'up',sky:'constructor'},'solid:start0':{x:1e300,width:'big',shape:'toString',material:[],colour:'__proto__'}, ...Object.fromEntries(Array.from({length:1000},(_,i)=>['solid:odd'+i,{y:1e300,turn:'north'}]))}),piece.id);
  await wait('limited in both frames',()=>solids.length===60 && picture.width===320 && light.high===45 && find('solid:start0').x===6);
  assert(await inside(a,()=>{ const bad=clean({width:NaN,z:Infinity}); choose('solid:start0'); return bad.width===1 && bad.z===0 && solids.every(s=>Object.keys(LIMITS).every(k=>Number.isFinite(s[k]))) && [...document.querySelectorAll('button,select')].every(e=>!e.offsetWidth || e.getBoundingClientRect().right<=innerWidth); }));
  await inside(a,()=>{ $('#notice').hidden=true; choose('solid:start3'); }); await sleep(150); await a.shot('studio-small');
});
await check('neither frame reported a problem',async()=>{ for (const x of both) assert.deepEqual(await x.p.run(()=>[...app.canvas.frames.values()].flatMap(f=>f.problems.map(p=>f.name+': '+p.text))),[]); });
await b.end(); await a.end(); done();
