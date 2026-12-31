/* Open WebUI Metrics Bar · 1.0.0 · MIT */
(() => {
'use strict';
// Edit these defaults before installing. Context limits are in tokens.
const options = {
  above: false,
  mirrorPlugin: true,
  hideDuplicate: true,
  fields: ['input','output','total','reason','context','first','time','speed'],
  decimals: 1,
  contextByModel: {}, // Example: { 'my-model': 32768 }
  defaultContext: null,
  historyDays: 7,
  timingControls: true,
  readSavedChat: true
};

const num = (...values) => values.find(v => Number.isFinite(v) && v >= 0);
const limit = (...values) => values.find(v => Number.isSafeInteger(v) && v > 0);
const clean = s => (s || '').replace(/[\s\u200b\u200e\u200f\ufe0e\ufe0f]/gu,'')
  .replace(/⬆/gu,'↑').replace(/⬇/gu,'↓').replace(/\(debug\)$/i,'');
function plugin(status) {
  const t = status?.description;
  if (typeof t !== 'string' || t.length > 900 || status.done === false) return '';
  const key = clean(t);
  if (!/\d/.test(key) || new Set(key.match(/[↑↓Σ⚡📐🧠⏱]/gu)).size < 2) return '';
  return t.replace(/\s*\(debug\)\s*$/i,'').trim();
}

function metrics(message, cfg = options) {
  const a = {...message.info, ...message.usage, ...message.info?.timings,
    ...message.usage?.timings, ...message.timings};
  const input = num(a.prompt_tokens, a.input_tokens, a.prompt_eval_count,
    num(a.prompt_n) != null ? a.prompt_n + (num(a.cache_n) ?? 0) : undefined);
  const output = num(a.completion_tokens, a.output_tokens, a.eval_count, a.predicted_n);
  const total = num(a.total_tokens, input != null && output != null ? input + output : undefined);
  const reason = num(a.completion_tokens_details?.reasoning_tokens,
    a.output_tokens_details?.reasoning_tokens, a.reasoning_tokens);
  const capacity = limit(cfg.contextByModel?.[message.model ?? message.selected_model_id],
    cfg.defaultContext, message.params?.num_ctx, message.params?.options?.num_ctx,
    a.num_ctx, a.n_ctx, a.context_length, message.context_length);
  const pct = capacity && total != null ? total * 100 / capacity : undefined;
  const speed = num(a.predicted_per_second, a.tokens_per_second,
    a.predicted_ms > 0 ? a.predicted_n * 1000 / a.predicted_ms : undefined,
    a.eval_duration > 0 ? a.eval_count * 1e9 / a.eval_duration : undefined);
  const time = num(a.total_duration / 1e9,
    num(a.predicted_ms) != null && num(a.prompt_ms) != null ?
      (a.predicted_ms + a.prompt_ms) / 1000 : undefined);
  const prompt=num(a.prompt_ms/1000,a.prompt_eval_duration/1e9);
  const generation=num(a.predicted_ms/1000,a.eval_duration/1e9);
  return {input, output, total, reason, capacity, pct, time, speed, prompt, generation};
}

function snapshot(d) {
  let n = 0;
  for (const part of Array.isArray(d.output) ? d.output : []) {
    if (!['message','reasoning','thinking'].includes(part?.type)) continue;
    const c = part.content?.length ? part.content : part.summary;
    if (typeof c === 'string') n += c.length;
    if (Array.isArray(c)) for (const item of c) {
      if (typeof item?.text === 'string') n += item.text.length;
    }
  }
  return n || (typeof d.content === 'string' ? d.content.length : 0);
}

// A final snapshot alone cannot establish when streaming began.
function streamText(d) {
  if (d.done || d.error) return null;
  const full = snapshot(d);
  if (full) return {size:full, mode:'snapshot'};
  const choice = d.choices?.[0];
  const delta = choice?.delta ?? d.delta;
  const piece = typeof delta === 'string' ? delta :
    delta?.content ?? delta?.reasoning_content ?? delta?.reasoning ?? choice?.text;
  const size = typeof piece === 'string' ? piece.length :
    Array.isArray(piece) ? piece.reduce((n,p)=>n+(typeof p?.text==='string'?p.text.length:0),0) : 0;
  return size ? {size,mode:'delta'} : null;
}

// Only merge reports with the same explicit inference ID in the same reply.
function combine(target, values) {
  for (const [k,v] of Object.entries(values)) if (v != null) target[k]=v;
  if (target.input!=null && target.output!=null && values.total==null)
    target.total=target.input+target.output;
  if (target.prompt!=null && target.generation!=null)
    target.time=target.prompt+target.generation;
  return target;
}
function collect(calls,d) {
  const u=d.usage || d.info || {};
  const linked=u.owui_calls ?? d.info?.owui_calls ?? d.owui_calls;
  function add(id,payload) {
    if (typeof id!=='string' || !id || id.length>160) return;
    const a=metrics(payload);
    if ([a.total,a.input,a.output,a.prompt,a.generation,a.speed].every(x=>x==null)) return;
    if (calls.size<128 || calls.has(id)) calls.set(id,combine(calls.get(id)||{},a));
  }
  if (Array.isArray(linked) && linked.length) {
    if (!Array.from(calls.keys()).some(id=>id.startsWith('trace:'))) calls.clear();
    for (const row of linked.slice(-128)) if(typeof row?.call_id==='string' && row.call_id)
      add('trace:'+row.call_id,{usage:row});
    return;
  }
  if (Array.from(calls.keys()).some(id=>id.startsWith('trace:'))) return;
  const explicit=u.inference_id ?? d.inference_id ?? d.completion_id ??
    (typeof d.id==='string' && /^chatcmpl[-_]/.test(d.id) ? d.id : null);
  add(explicit,d);
}
function summarize(rows) {
  const sum={};
  for(const k of ['input','output','reason','total','prompt','generation','time']){
    if(rows.length && rows.every(r=>Number.isFinite(r[k])))
      sum[k]=rows.reduce((n,r)=>n+r[k],0);
  }
  return sum;
}
function clock(t,paused,stamp) {
  if(paused && t.pause==null) t.pause=stamp;
  if(!paused && t.pause!=null){
    t.wait+=Math.max(0,stamp-t.pause);
    t.pause=null;
  }
  const elapsed=Math.max(0,stamp-t.start);
  const wait=t.wait+(t.pause==null?0:Math.max(0,stamp-t.pause));
  return {elapsed:elapsed/1000,wait:wait/1000,active:Math.max(0,elapsed-wait)/1000};
}
function questionOpen(doc) {
  const explicit=doc.querySelector('[data-testid="ask-user"], [data-ask-user], #ask-user, [data-testid="ask-user-form"]');
  if (explicit?.getClientRects().length) return true;
  // English multi-step question cards in builds without a stable selector.
  for (const b of doc.querySelectorAll('button')) {
    if (!/^(Next|Submit|Finish|Done|Send)$/i.test(b.textContent?.trim()) || !b.getClientRects().length) continue;
    for(let p=b.parentElement,i=0;p && i<5 && p!==doc.body;p=p.parentElement,i++){
      if(p.querySelector('#chat-input') || p.closest('pre,code,.chat-user')) break;
      const buttons=Array.from(p.querySelectorAll('button'),el=>el.textContent.trim());
      if(buttons.includes('Cancel') && (buttons.includes('Previous') || p.querySelector('input[type=radio],[role=radio],textarea'))) return true;
    }
  }
  return false;
}

function matchingRow(row, text) {
  if (!row || !text || row.closest('pre,code,textarea,[contenteditable="true"],.chat-user')
      || clean(row.textContent) !== clean(text)) return null;
  const wrap = row.parentElement?.parentElement;
  return wrap?.querySelector(':scope > button[aria-label="Toggle status history"]')
    && clean(wrap.textContent) === clean(text) ? wrap : row;
}

function route(path) {
  const m = path.match(/^(.*?)\/c\/([\w-]+)\/?$/);
  return m && !m[1].startsWith('//') ? {base:m[1], id:m[2]} : null;
}
// History values are numeric only. An out-of-line compound key identifies one reply.
const DAY=86400000;
const validDays=value=>[0,1,7,30,90].includes(value);
// Only store numeric columns, never inference IDs, provider objects or content.
function numericRows(rows) {
  if(!Array.isArray(rows) || rows.length<2 || rows.length>128)return [];
  const result=[];
  for(const source of rows){
    if(!source || typeof source!=='object')return [];
    const row={};
    for(const k of ['input','output','total','reason','prompt','generation','time','speed']){
      const value=source[k];
      if(value==null)continue;
      if(num(value)==null || (['input','output','total','reason'].includes(k) &&
        !Number.isSafeInteger(value)))return [];
      row[k]=value;
    }
    if(row.total==null && row.input==null && row.output==null)return [];
    result.push(row);
  }
  return result;
}
function sameFinal(rows,latest){
  const tail=rows.at(-1);
  if(!tail)return false;
  const keys=['input','output','total','reason'].filter(k=>tail[k]!=null && latest[k]!=null);
  return keys.some(k=>k!=='reason') && keys.every(k=>tail[k]===latest[k]);
}
function timingRecord(t,data,days,stamp,rows=[]) {
  if(!validDays(days) || !days)return null;
  const row={saved:stamp,expires:stamp+days*DAY};
  const clean=numericRows(rows);
  if(clean.length)row.calls=clean;
  if(num(t.elapsed)==null || num(t.wait)==null || t.wait>t.elapsed)
    return row.calls ? row : null;
  row.elapsed=t.elapsed;row.wait=t.wait;
  if(num(data.first)!=null && data.first<=t.elapsed) {
    row.first=data.first;
    row.visible=data.visibleFirst?1:0;
  }
  return row;
}
function unpackTiming(row,days,stamp) {
  if(!row || !validDays(days) || !days || !Number.isFinite(row.saved) ||
      !Number.isFinite(row.expires) || row.saved>stamp ||
      Math.min(row.expires,row.saved+days*DAY)<=stamp) return null;
  const rec=timingRecord(row,row,days,row.saved,row.calls);
  if(!rec) return null;
  if(rec.elapsed==null)return {calls:rec.calls};
  return {...(rec.calls?{calls:rec.calls}:{}),elapsed:rec.elapsed,wait:rec.wait,active:rec.elapsed-rec.wait,
    first:rec.first,visibleFirst:row.visible===1};
}
function timingDB(factory) {
  let queue=Promise.resolve();
  function open(){
    return new Promise((resolve,reject)=>{
      const req=factory.open('owui-metrics-browser-timing',1);
      let failed=false;
      req.onupgradeneeded=()=>{
        const store=req.result.createObjectStore('replies');
        store.createIndex('expires','expires');
      };
      req.onsuccess=()=>{ if(failed) req.result.close(); else resolve(req.result); };
      req.onerror=req.onblocked=()=>{failed=true;reject(new Error('Timing storage unavailable'))};
    });
  }
  // Serialize updates so a clear queued after a save always wins.
  function transaction(mode,work){
    async function run(){
      const db=await open();
      try {
        return await new Promise((resolve,reject)=>{
          const tx=db.transaction('replies',mode);
          let result;
          tx.oncomplete=()=>resolve(result);
          tx.onabort=()=>reject(tx.error || new Error('Timing transaction aborted'));
          try{work(tx.objectStore('replies'),v=>{result=v})}
          catch(e){tx.abort();reject(e)}
        });
      } finally {db.close()}
    }
    const next=queue.then(run);
    queue=next.catch(()=>{});
    return next;
  }
  function expire(store,stamp){
    const req=store.index('expires').openCursor();
    req.onsuccess=()=>{
      const c=req.result;
      if(!c || c.key>stamp)return;
      c.delete(); c.continue();
    };
  }
  return {
    write:(key,value)=>transaction('readwrite',s=>{s.put(value,key);expire(s,Date.now())}),
    read:(key,days)=>transaction('readwrite',(s,done)=>{
      const now=Date.now();
      const req=s.get(key);
      req.onsuccess=()=>{
        const row=unpackTiming(req.result,days,now);
        if(req.result && !row)s.delete(key);
        done(row);
      };
      expire(s,now);
    }),
    shorten:days=>transaction('readwrite',s=>{
      const req=s.openCursor();
      const now=Date.now();
      req.onsuccess=()=>{
        const c=req.result;
        if(!c)return;
        const v=c.value;
        const until=Math.min(v.expires,v.saved+days*DAY);
        if(!Number.isFinite(until)||until<=now)c.delete();
        else if(until!==v.expires)c.update({...v,expires:until});
        c.continue();
      };
    }),
    clear:()=>transaction('readwrite',s=>s.clear())
  };
}

if (typeof window === 'undefined') {
  if (typeof module !== 'undefined') module.exports = {metrics,clean,plugin,snapshot,matchingRow,route,clock,collect,summarize,questionOpen,timingDB,timingRecord,unpackTiming};
  return;
}
if (window !== window.top || window.__owuiMetricsBar || window.__vixChatMetrics) return;
window.__owuiMetricsBar = true;

const bar = document.createElement('owui-metrics-bar');
const root = bar.attachShadow({mode:'open'});
const style = document.createElement('style');
style.textContent = `
:host{display:block;width:100%;min-width:0;flex:0 0 auto;grid-column:1/-1;color:inherit}
div{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:2px 13px;
font:500 12px/18px system-ui,sans-serif;font-variant-numeric:tabular-nums;padding:5px;direction:ltr}
span{white-space:nowrap;opacity:.85}span:empty{display:none}
#plugin{white-space:normal;overflow-wrap:anywhere;text-align:center}
#speed{font-weight:650}#context:not(:empty)::before,#state:not(:empty)::before{
content:"";display:inline-block;width:7px;height:7px;border-radius:50%;
background:var(--dot,#14b897);margin:0 5px 1px 0}
:host{position:relative;display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:0 6px;font:12px/1.45 system-ui,sans-serif}
button,input,select{font:inherit;color:inherit;background:transparent;border:1px solid #8995a459;border-radius:7px;padding:3px 8px}
button{cursor:pointer;font-weight:600}button:hover{background:#14b8a623}
section{position:absolute;bottom:calc(100% + 6px);left:50%;transform:translateX(-50%);width:min(700px,96%,94vw);box-sizing:border-box;
font:13px/1.5 system-ui,sans-serif;font-variant-numeric:tabular-nums;z-index:90;border:1px solid #8696a54d;border-radius:16px;
box-shadow:0 6px 28px #0002;background:#fff;color:#17232e;max-height:52vh;overflow:auto;padding:16px;text-align:left;direction:ltr}
:host-context(.dark) section{background:#202428;color:#eef1f4}
header{font-size:14px;font-weight:650;overflow-wrap:anywhere}
article{overflow:auto}table{width:100%;border-collapse:collapse;white-space:nowrap;margin:10px 0}
td,th{text-align:right;padding:6px;border-bottom:1px solid #8995a43a}
td:first-child,th:first-child{text-align:left}th{font-size:12px}tr:last-child th{background:#12b8a51a}
p{margin:5px 0}p+p{opacity:.75;font-size:12px}
footer{margin-top:12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap}input{width:100px}
footer+footer{border-top:1px solid #8995a43a;padding-top:10px}
select{cursor:pointer}option{background:Canvas;color:CanvasText}small{opacity:.8}
p:empty{display:none}
`;
const line = document.createElement('div');
line.setAttribute('role','group');
line.setAttribute('aria-label','Generation metrics');
root.append(style,line);
const parts = {};
const labels = {plugin:'Token Usage & Cost Display by SmetDenis',state:'Response state',input:'Input tokens',
  output:'Output tokens',total:'Total tokens',reason:'Reasoning tokens',
  context:'Estimated share of context used by this call',first:'Send to first observed text',
  time:'Engine time or observed elapsed time',speed:'Output tokens per second'};
for (const [name,title] of Object.entries(labels)) {
  const el = document.createElement('span');
  el.id = name;
  el.title = title;
  line.append(el);
  parts[name] = el;
}
const button=document.createElement('button');
const panel=document.createElement('section');
button.type='button';button.id='details-toggle';
button.setAttribute('aria-controls','breakdown');
button.setAttribute('aria-expanded','false');
panel.id='breakdown';
panel.hidden=true;
panel.setAttribute('aria-label','Response details');
const heading=document.createElement('header');
const tableBox=document.createElement('article');
const timing=document.createElement('p');
const note=document.createElement('p');
const settings=document.createElement('footer');
const ctxInput=document.createElement('input');
ctxInput.type='number';ctxInput.min='1';ctxInput.step='1';
ctxInput.placeholder='Auto';
ctxInput.setAttribute('aria-label','Model context limit in tokens');
const save=document.createElement('button');
save.type='button';save.textContent='Apply';
const settingLabel=document.createElement('label');
settingLabel.textContent='Context limit ';
settingLabel.append(ctxInput);
const feedback=document.createElement('small');
feedback.setAttribute('role','status');
settings.append(settingLabel,save,feedback);
panel.append(heading,tableBox,timing,note,settings);
root.append(button,panel);
let calls=new Map(), modelId='', totals={}, current={}, customLimit;
const historyControls=document.createElement('footer');
const historyLabel=document.createElement('label');
const retention=document.createElement('select');
const erase=document.createElement('button');
const statusNote=document.createElement('small');
const daysKey='owui-metrics:timing-days';
const clearedKey='owui-metrics:last-clear';
let savedRows=[];
let historyStore,revision=0,restored=false,loadingKey='',days=options.historyDays;
try{
  const pref=localStorage.getItem(daysKey);
  if(pref!==null && validDays(Number(pref))) days=Number(pref);
  if(window.indexedDB)historyStore=timingDB(window.indexedDB);
}catch{ /* Live statistics remain available in a restricted browser. */ }
historyLabel.textContent='Save metrics ';
retention.id='timing-days';
for(const n of [0,1,7,30,90]){
  const item=document.createElement('option');
  item.value=String(n);
  item.textContent=n===0?'Off':n===1?'1 day':n+' days';
  retention.append(item);
}
retention.value=String(days);
retention.disabled=erase.disabled=!historyStore;
historyLabel.append(retention);
erase.type='button';erase.id='clear-timing';
erase.textContent='Clear metrics history';
statusNote.id='timing-status';
statusNote.setAttribute('role','status');
historyControls.append(historyLabel,erase,statusNote);
if(options.timingControls)panel.append(historyControls);
function storageStatus(text){
  statusNote.textContent=text;
  if(bar.dataset)bar.dataset.timing=text;
}
function defaultStatus(){
  storageStatus(!historyStore?'Session only':!days?'Off':restored?'Restored locally':'');
}
function dropRestored(){
  if(!restored)return;
  savedRows=[];restored=false;
  totals={};
  delete last.first;
  delete last.visibleFirst;
  if(closed && !live)showFinal();
}
function storageKey(mid){
  if(!page || !mid || typeof mid!=='string' || mid.length>256)return null;
  return [page.base,page.id,mid];
}
function saveTiming(mid){
  if(!options.timingControls || !historyStore || !days)return;
  const key=storageKey(mid);
  const rows=Array.from(calls.values());
  const record=timingRecord(totals,last,days,Date.now(),sameFinal(rows,last)?rows:[]);
  if(!record || !key)return;
  const token=++revision;
  storageStatus('Saving…');
  historyStore.write(key,record).then(()=>{
    if(token===revision)storageStatus('Saved locally');
  },()=>{if(token===revision)storageStatus('Save failed · session only')});
}
async function restoreTiming(mid){
  if(!options.timingControls || !days || !historyStore || live || totals.elapsed!=null)return;
  const key=storageKey(mid);
  if(!key || loadingKey===mid)return;
  loadingKey=mid;
  const token=++revision;
  const currentPage=page;
  try{
    const data=await historyStore.read(key,days);
    if(!data || token!==revision || page!==currentPage || live || closed!==mid ||
        route(location.pathname)?.id!==page.id || totals.elapsed!=null)return;
    if(data.calls && !sameFinal(data.calls,last))return;
    if(data.calls && calls.size<2)savedRows=data.calls;
    if(data.elapsed!=null)totals={elapsed:data.elapsed,active:data.active,wait:data.wait};
    else if(!savedRows.length)return;
    if(data.first!=null){last.first=data.first;last.visibleFirst=data.visibleFirst}
    restored=true;
    storageStatus('Restored locally');
    showFinal();
  }catch{if(token===revision)storageStatus('Session only')}
  finally{if(token===revision)loadingKey=''}
}
async function changeRetention(value,local){
  const next=Number(value);
  if(!validDays(next))return;
  const prior=days;
  const token=++revision;
  loadingKey='';
  days=next;
  retention.value=String(next);
  if(local){
    try{localStorage.setItem(daysKey,String(days))}
    catch{storageStatus('Setting applies to this tab only');if(!days)dropRestored();return}
  }
  if(!days){dropRestored();storageStatus('Off · use Clear to erase');return}
  try{
    if(local && historyStore)await historyStore.shorten(days);
    if(token!==revision)return;
    if(prior>days)dropRestored();
    storageStatus('Retention updated');
    if(closed)await restoreTiming(closed);
  }catch{storageStatus('Could not update retention')}
}
retention.onchange=()=>changeRetention(retention.value,true);
erase.onclick=async()=>{
  if(!historyStore || !window.confirm('Clear all Metrics Bar metrics history for this site in this browser? Chats and context settings will stay unchanged.'))return;
  ++revision;loadingKey='';
  try{
    await historyStore.clear();
    dropRestored();
    storageStatus('History cleared');
    try{localStorage.setItem(clearedKey,String(Date.now()))}catch{}
  }catch{storageStatus('Clear failed')}
};
if(options.timingControls)window.addEventListener?.('storage',e=>{
  if(e.key===daysKey && e.newValue!==null)changeRetention(e.newValue,false);
  if(e.key===clearedKey){++revision;loadingKey='';dropRestored();storageStatus('History cleared')}
});
defaultStatus();

function memoryKey(){return 'owui-metrics:ctx:'+modelId}
function model(name) {
  if(!name || typeof name!=='string' || modelId===name) return;
  modelId=name;
  try { customLimit=limit(Number(localStorage.getItem(memoryKey()))); }
  catch { customLimit=undefined; }
  ctxInput.value=customLimit||'';
  feedback.textContent='';
}
function resetPanel(){
  ++revision;loadingKey='';savedRows=[];restored=false;defaultStatus();
  calls=new Map();totals={};current={};modelId='';customLimit=undefined;
  ctxInput.value='';feedback.textContent='';panel.hidden=true;
  button.setAttribute('aria-expanded','false');
}
function rowsFor(data){
  if(!live && calls.size<2 && sameFinal(savedRows,data))return savedRows;
  const rows=Array.from(calls.values());
  if(!rows.length) return data.total!=null || data.input!=null || data.output!=null ? [data] : [];
  const final=rows[rows.length-1];
  if(!live && ['input','output','total'].some(k=>data[k]!=null && final[k]!=null && data[k]!==final[k]))
    return [data];
  return rows;
}
function draw(){
  const rows=rowsFor(current);
  button.textContent=(rows.length>1 ? rows.length+' calls' : rows.length && calls.size===1 ? '1 call seen' : 'Details')+(panel.hidden?' ▴':' ▾');
  if(panel.hidden) return;
  heading.textContent=(live ? current.state || 'In progress' : 'Completed')+' · '+(modelId||'Current reply');
  const table=document.createElement('table');
  function addRow(cells,tag='td'){
    const tr=document.createElement('tr');
    for(const cell of cells){
      const el=document.createElement(tag);el.textContent=cell;tr.append(el);
    }
    table.append(tr);
  }
  const seconds=v=>Number.isFinite(v)?v.toFixed(2)+' s':'—';
  const count=v=>v==null?'—':fmt(v);
  const values=(name,r)=>[name,count(r.input),count(r.output),count(r.reason),count(r.total),
    seconds(r.prompt),seconds(r.generation),seconds(r.time)];
  addRow(['Call','In','Out','Think','Tokens','Prompt','Generate','Engine'],'th');
  rows.forEach((r,i)=>addRow(values(rows.length===1 && !calls.size?'Last':String(i+1),r)));
  if(rows.length>1) addRow(values('Sum',summarize(rows)),'th');
  tableBox.replaceChildren(table);
  timing.textContent=totals.elapsed!=null?
    'Elapsed '+seconds(totals.elapsed)+'   ·   Waiting for input '+seconds(totals.wait)+'   ·   Active '+seconds(totals.active):
    '';
  note.textContent=rows.length>1?
    'Observed calls only. Totals include repeated prompts. Context uses the latest call.':
    (live?'Collecting metrics for this reply.':'Latest reported call only. Earlier calls may be unavailable.');
  if(options.fields.includes('first') && current.first!=null) note.textContent+=' '+(current.visibleFirst?'First visible text ≈':'First streamed text ')+seconds(current.first)+'.';
  if(current.capacity){
    const source=customLimit?'manual':limit(options.contextByModel?.[modelId],options.defaultContext)?'configured':'reported';
    note.textContent+=' Context limit '+fmt(current.capacity)+' tokens ('+source+').';
  }
  ctxInput.disabled=save.disabled=!modelId;
  if(!modelId) feedback.textContent='Model ID pending';
}
button.onclick=()=>{
  panel.hidden=!panel.hidden;
  button.setAttribute('aria-expanded',String(!panel.hidden));draw();
};
panel.onkeydown=e=>{if(e.key==='Escape'){button.onclick();button.focus()}};
save.onclick=()=>{
  const n=ctxInput.value===''?undefined:limit(Number(ctxInput.value));
  if(ctxInput.validity?.badInput || (ctxInput.value!=='' && !n)){feedback.textContent='Enter a positive whole number';return}
  if(!modelId) return;
  try{
    if(n) localStorage.setItem(memoryKey(),String(n)); else localStorage.removeItem(memoryKey());
    customLimit=n;feedback.textContent=n?'Saved for this model':'Automatic';
    if(closed) showFinal(); else draw();
  }catch{feedback.textContent='Browser storage unavailable'}
};

const fmt = n => n.toLocaleString('en-US');
const fixed = n => n.toFixed(Math.min(3,Math.max(0,options.decimals)));
function paint(data = {}, text = '') {
  data={...data};
  const capacity=limit(customLimit,options.contextByModel?.[modelId],options.defaultContext,data.capacity);
  if(capacity && data.total!=null){
    data.capacity=capacity;data.pct=100*data.total/capacity;
  }
  current=data;
  const values = {state:data.state, plugin:text};
  const approx = data.state ? '≈' : '';
  for (const [key,prefix] of Object.entries({input:'↑ ', output:'↓ '+approx, total:'Σ ', reason:'Think '})) {
    if (data[key] != null) values[key] = prefix + fmt(data[key]);
  }
  if (data.pct != null) {
    values.context = fixed(data.pct)+'% of '+fmt(data.capacity);
    parts.context.style.setProperty('--dot',data.pct >= 90 ? '#ef5350' : data.pct >= 80 ? '#d99c26' : '#14b897');
  }
  if (data.time != null && data.state!=='Waiting for input') values.time = fixed(data.time)+' s';

  if (data.first != null) values.first = (data.visibleFirst ? 'Visible ≈' : 'TTFT ')+fixed(data.first)+' s';
  if (data.speed != null) values.speed = approx+fixed(data.speed)+' tok/s';
  for (const [k,el] of Object.entries(parts)) {
    const value = text ? (k === 'plugin' ? text : '') :
      (k === 'state' || options.fields.includes(k) ? values[k] || '' : '');
    if (el.textContent !== value) el.textContent = value;
  }
  bar.style.display = line.textContent ? 'flex' : 'none';
  draw();
}

let hidden = null;
function dedup() {
  let target = null;
  if (options.hideDuplicate && parts.plugin.textContent && bar.isConnected &&
      parts.plugin.getClientRects().length && !live && closed) {
    const rows = document.querySelectorAll('.status-description');
    target = matchingRow(rows[rows.length-1],parts.plugin.textContent);
  }
  if (target === hidden?.el) return;
  if (hidden) hidden.el.style.setProperty('display',hidden.value,hidden.priority);
  hidden = null;
  if (target) {
    hidden = {el:target,value:target.style.getPropertyValue('display'),
      priority:target.style.getPropertyPriority('display')};
    target.style.setProperty('display','none','important');
  }
}
function dock() {
  const input = document.getElementById('chat-input') || document.getElementById('chat-input-container');
  if (!input || !page || document.querySelector('vix-chat-metrics')) {
    if (bar.isConnected) bar.remove();
    return;
  }
  let target = input.closest('form');
  for (let p=input.parentElement; !target && p && p!==document.body; p=p.parentElement) {
    if (p.querySelector('#send-message-button,#stop-response-button,button[type="submit"]')) target=p;
  }
  if (!target?.parentElement || target === document.body) return;
  const layout = getComputedStyle(target.parentElement);
  if (layout.display.includes('flex') && layout.flexDirection.startsWith('row') &&
      target.parentElement !== document.body) target = target.parentElement;
  if (options.above) {
    if (target.previousElementSibling !== bar) target.before(bar);
  } else if (target.nextElementSibling !== bar) target.after(bar);
}

let mounted = false;
let page, live, closed, report, timer, request, last = {}, stop = false;
let pending = null, attempts = 0;
const now = () => performance.now();
function schedule(delay) {
  clearTimeout(timer);
  if (options.readSavedChat && page) timer = setTimeout(refresh,delay);
}
function visit() {
  const next = route(location.pathname);
  if (page?.id === next?.id && page?.base === next?.base) return;
  request?.abort();
  resetPanel();
  const pageBefore = page;
  page = next;
  const firstPage = !pageBefore && next && pending != null && now()-pending < 15000;
  live = closed = report = null;
  if (!firstPage) pending = null;
  last = {};
  stop = false;
  attempts = 0;
  paint();
  dedup();
  schedule(800);
}
function begin(mid) {
  resetPanel();
  request?.abort();
  clearTimeout(timer);
  if (bar.dataset) {
    bar.dataset.updates = '0';
    bar.dataset.frames = '0';
    bar.dataset.source = '';
  }
  const sent = pending != null && now()-pending < 15000;
  live = {mid,start:sent ? pending : now(),sent,chars:0,first:null,wait:0,pause:null};
  closed = pending = null;
  last = {};
  attempts = 0;
  paint({state:'Waiting'});
  dedup();
}
function showFinal() {
  const text = options.mirrorPlugin && report?.mid === closed ? report.text : '';
  paint(last,text);
  dedup();
}
function finish(mid,message) {
  model(message.model || message.selected_model_id);
  collect(calls,message);
  const data = metrics(message);
  const observed=!!live;
  const measured=!!live?.sent;
  if(measured) totals=clock(live,false,now());
  if (closed !== mid) last = {};
  if (live?.first != null && live.sent) { last.first = (live.first-live.start)/1000; last.visibleFirst = live.visibleFirst; }

  for (const [key,value] of Object.entries(data)) if (value != null) last[key] = value;
  const newest=Array.from(calls.values()).at(-1);
  if(newest && (last.total==null || newest.total===last.total))
    for(const [k,v] of Object.entries(newest)) if (v!=null && last[k]==null) last[k]=v;
  if (last.capacity && last.total != null) last.pct = 100*last.total/last.capacity;
  closed = mid;
  live = null;
  showFinal();
  if(measured || (observed && calls.size>1))saveTiming(mid);
}

// Read the active saved chat only. Refuse redirects and stale responses.
async function refresh() {
  if (!page || document.hidden || !document.getElementById('chat-input') &&
      !document.getElementById('chat-input-container')) return;
  const current = page;
  request?.abort();
  const r = request = new AbortController();
  const timeout = setTimeout(() => r.abort(),10000);
  try {
    const url = new URL(current.base+'/api/v1/chats/'+current.id,location.origin);
    if (url.origin !== location.origin) return;
    let token;
    try { token=localStorage.getItem('token'); } catch { /* Try session cookies. */ }
    const response = await fetch(url,{mode:'same-origin',redirect:'error',credentials:'same-origin',
      cache:'no-store',signal:r.signal,headers:token ? {Authorization:'Bearer '+token} : {}});
    if (!response.ok) return;
    const data = await response.json();
    visit();
    if (current !== page || r.signal.aborted || r !== request) return;
    const history = data.chat?.history;
    const mid = history?.currentId;
    const m = history?.messages?.[mid];
    if (!mid || m?.role !== 'assistant' || m.error || (live?.mid && live.mid !== mid) ||
        (closed && closed !== mid)) return;
    if (live?.pause!=null) return;
    if (m.done === false || data.run_ids?.length || stop) {
      if (attempts++ < 4) schedule(2500);
      return;
    }
    const statuses = m.statusHistory || m.status_history || [];
    const text = Array.isArray(statuses) && [...statuses].reverse().map(plugin).find(Boolean);
    if (text) report = {mid,text};
    finish(mid,m);
    await restoreTiming(mid);
    if (!line.textContent && attempts++ < 2) schedule(1800);
  } catch { /* Keep available socket metrics if saved data is unavailable. */ }
  finally { clearTimeout(timeout); }
}

function observe(event) {
  visit();
  const mid = event?.message_id;
  const d = event?.data?.data;
  if (!page || page.id !== event.chat_id || !mid || !d) return;
  if(live && (!live.mid || live.mid===mid) && /^(?:chat:)?(?:ask_user|confirmation|input)$/.test(event.data.type)){
    live.ask=true;
    return;
  }
  if (['status','chat:message:status'].includes(event.data.type)) {
    if(live && (!live.mid || live.mid===mid)){
      const status=String(d.action || d.type || d.description || '');
      live.stage=d.done ? '' : /think|reason/i.test(status)?'Thinking':
        /tool|search|retriev|brows/i.test(status)?'Using tools':'';
    }
    const text = plugin(d);
    if (text) {
      report = {mid,text};
      if (closed === mid) showFinal();
      else if (!live) schedule(600);
    }
    return;
  }
  if (event.data.type !== 'chat:completion' || closed === mid) return;
  if (!live || (live.mid && live.mid !== mid)) begin(mid);
  live.mid = mid;
  const text = streamText(d);
  if(d.done || text) live.ask=false;
  model(d.model || d.selected_model_id);
  collect(calls,d);
  if (!d.done) live.stopped=null;
  const tail=Array.isArray(d.output)?d.output.at(-1):null;
  if(d.choices?.[0]?.delta?.tool_calls || ['function_call','tool_call'].includes(tail?.type)) live.stage='Using tools';
  if(d.choices?.[0]?.delta?.reasoning_content || tail?.type==='reasoning') live.stage='Thinking';
  if(d.choices?.[0]?.delta?.content || tail?.type==='message' || d.content) live.stage='';

  if (bar.dataset && !d.done) bar.dataset.frames = String(Number(bar.dataset.frames || 0)+1);
  if (text) {
    if (!live.socketText) live.chars = 0;
    live.socketText = true;
    live.chars = text.mode === 'snapshot' ? text.size : live.chars + text.size;
    if(live.first==null){live.first=now();live.waitAtFirst=live.wait;}
    if (bar.dataset) {
      bar.dataset.updates = String(Number(bar.dataset.updates || 0)+1);
      bar.dataset.source = text.mode;
    }
  }
  if (d.error) {
    live = report = null;
    paint();
  } else if (d.done) {
    finish(mid,d);
    schedule(1100);
  }
}

// Only count rendered answer text. Require growth across two samples so a
// single completed response cannot manufacture a first-text measurement.
function readAnswer() {
  if (!live || live.pause!=null || live.socketText || live.stopped != null || document.hidden ||
      page?.id !== route(location.pathname)?.id) return;
  const mid = live.mid;
  const exact = mid && (document.getElementById('message-'+mid) || document.getElementById(mid));
  const scope = exact || document;
  const candidates = scope.querySelectorAll('.markdown-prose, .chat-assistant .prose, .chat-assistant .markdown, [data-message-content]');
  let node;
  for (let i=candidates.length-1;i>=0;i--) {
    const el=candidates[i];
    if (el.closest('.chat-user,[data-message-role="user"],.status-description,pre,code,textarea,[contenteditable="true"],#chat-input-container') ||
        !el.getClientRects().length) continue;
    const container=el.closest('[id^="message-"]');
    if (!exact && mid && container && container.id!=='message-'+mid &&
        !container.id.endsWith(mid)) continue;
    node=el;
    break;
  }
  if (!node && exact) {
    const body=exact.querySelector('.prose, .markdown, [id^="message-content-"]');
    if (body && body.getClientRects().length && !body.closest('.chat-user,.status-description')) node=body;
  }
  if (!node) return;
  const n=(node.innerText || '').trim().length;
  if (!n) return;
  const prior=live.render;
  const identity=exact || node.closest('.chat-assistant,[id^="message-"]') || node;
  if (!prior || prior.identity!==identity || n<prior.n) {
    live.render={identity,n,at:now()};
    return;
  }
  if (n===prior.n) return;
  prior.n=n;
  if (live.first==null) {
    live.first=prior.at;live.waitAtFirst=live.wait;
    live.visibleFirst=true;
  }
  live.chars=n;
  live.stage='';
  if (bar.dataset) {
    bar.dataset.source='screen';
    bar.dataset.updates=String(Number(bar.dataset.updates || 0)+1);
  }
}
// Observe incoming Socket.IO snapshots. Never replace frames or send messages.
try {
  window.WebSocket = new Proxy(window.WebSocket,{
    construct(Target,args,newTarget) {
      const ws = Reflect.construct(Target,args,newTarget);
      try {
        const url = new URL(ws.url);
        if (url.host === location.host && url.pathname.includes('socket.io')) {
          ws.addEventListener('message',event => {
            const s = event.data;
            if (typeof s !== 'string' || !s.startsWith('42') ||
                !/(chat:completion|status|ask_user|confirmation|input)/.test(s.slice(0,700))) return;
            try { observe(JSON.parse(s.slice(s.indexOf('[')))[1]); } catch {}
          });
        }
      } catch {}
      return ws;
    }
  });
} catch { /* Saved chat metrics still work without page-world socket access. */ }

function tick() {
  visit();
  dock();
  if (bar.isConnected && !mounted && !live && !closed) schedule(800);
  mounted = bar.isConnected;
  dedup();
  if (!page || document.hidden) return;
  const running = !!document.getElementById('stop-response-button');
  if (running && !stop && !live && (!closed || pending != null)) begin(null);
  if(live){
    const form=questionOpen(document);
    if(form) live.ask=false;
    const waiting=form || !!live.ask;
    const was=live.pause!=null;
    const t=clock(live,waiting,now());
    if(live.sent) totals=t;
    if(waiting){
      live.stopped=null;
      stop=running;
      paint({state:'Waiting for input',time:t.active});
      return;
    }
    if(was){live.stopped=null;live.stage='';stop=running;attempts=0;schedule(1200)}
  }
  if (!running && stop) {
    schedule(700);
    if (live) live.stopped = now();
  }
  stop = running;
  if (!live) return;
  const elapsed = (now()-live.start-live.wait)/1000;
  if (elapsed > 1800 || (live.stopped != null && now()-live.stopped > 6000)) {
    live = null;
    paint();
    schedule(200);
    return;
  }
  const output = Math.ceil(live.chars/4);
  const seconds = live.first != null ? (now()-live.first-live.wait+(live.waitAtFirst||0))/1000 : 0;
  paint({state:live.stage || (output ? 'Generating' : 'Waiting'),time:elapsed,
    output:output || undefined, speed:seconds >= 1 ? output/seconds : undefined,
    visibleFirst:live.visibleFirst, first:live.sent && live.first != null ? (live.first-live.start)/1000 : undefined});
}
document.addEventListener('keydown',e => {
  if (!live && e.key==='Enter' && !e.shiftKey && !e.isComposing &&
      e.target.closest?.('#chat-input,#chat-input-container')) pending=now();
},true);
document.addEventListener('click',e => {
  if (!live && e.target.closest?.('#send-message-button')) pending=now();
},true);
document.addEventListener('visibilitychange',() => {
  if (!document.hidden) { visit(); schedule(500); }
});
paint();
setInterval(readAnswer,100);
setInterval(tick,350);
})();
