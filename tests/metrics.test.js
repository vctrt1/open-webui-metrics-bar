const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {metrics,plugin,snapshot,matchingRow,route} = require('../metrics-bar.js');
const text = '⬆︎ 1,281 · ⬇︎ 428 · Σ 1,709 · 🧠 193 · 📐 1.7k/65.5k (3%) · ⏱ 7.2s · ⚡ 59.5 t/s';

test('OpenAI-style usage, reasoning already included',()=>{
  const m=metrics({usage:{prompt_tokens:1281,completion_tokens:428,completion_tokens_details:{reasoning_tokens:193}}});
  assert.equal(m.total,1709);
  assert.equal(m.reason,193);
  assert.equal(m.pct,undefined);
});
test('llama.cpp cached prompt and timings',()=>{
  const m=metrics({timings:{cache_n:50,prompt_n:150,predicted_n:100,prompt_ms:100,predicted_ms:2000,n_ctx:1000}});
  assert.equal(m.pct,30);
  assert.equal(m.speed,50);
  assert.equal(m.time,2.1);
});
test('Ollama nanoseconds',()=>{
  const m=metrics({info:{prompt_eval_count:5,eval_count:20,eval_duration:5e8,total_duration:1e9}});
  assert.equal(m.total,25);
  assert.equal(m.speed,40);
  assert.equal(m.time,1);
});
test('model override takes precedence and explicit zero counts survive',()=>{
  const m=metrics({model:'tiny',usage:{input_tokens:15,output_tokens:0,num_ctx:30}},
    {contextByModel:{tiny:60},defaultContext:120});
  assert.equal(m.pct,25);
  assert.equal(m.output,0);
});
test('invalid rates and negative counts are omitted',()=>{
  const m=metrics({usage:{input_tokens:-3,predicted_n:50,predicted_ms:0,tokens_per_second:Infinity}});
  assert.equal(m.speed,undefined);
  assert.equal(m.total,undefined);
});
test('status recognition',()=>{
  assert.equal(plugin({description:text+' (debug)'}),text);
  assert.equal(plugin({description:text,done:false}),'');
  assert.equal(plugin({description:'Searching 3 sources'}),'');
});
test('duplicate match is exact after normalizing glyphs',()=>{
  const row={closest:()=>null,textContent:text};
  assert.equal(matchingRow(row,text.replace('⬆︎','↑').replace('⬇︎','↓')),row);
  assert.equal(matchingRow(row,text+' extra'),null);
  assert.equal(matchingRow({...row,closest:()=>true},text),null);
});
test('stream snapshots include reasoning',()=>{
  assert.equal(snapshot({output:[{type:'reasoning',summary:[{text:'123'}]},{type:'message',content:'ab'}]}),5);
  assert.equal(snapshot({content:'Hi!'}),3);
});
test('only saved chat routes',()=>{
  assert.deepEqual(route('/sub/c/a-b'),{id:'a-b',base:'/sub'});
  assert.equal(route('/'),null);
  assert.equal(route('//host/c/a'),null);
});

function fixture(demo=false,storage=null,replyId="x"){
  let sample, tick, timer, time=0, input=true, status, fetched;
  const listeners={};
  class Node {
    constructor(){
      this.children=[];
      this.style={setProperty(k,v){this[k]=v},getPropertyValue(k){return this[k]||''},getPropertyPriority(){return ''}};
    }
    get textContent(){return this.children.length ? this.children.map(e=>e.textContent).join('') : this.value||''}
    set textContent(v){this.value=v}
    replaceChildren(...els){this.children=els}
    append(...els){this.children.push(...els)}
    setAttribute(){}
    attachShadow(){return this.shadowRoot=new Node()}
    getClientRects(){return [1]}
    remove(){this.isConnected=false}
    closest(){return null}
    after(el){this.nextElementSibling=el;el.isConnected=true}
  }
  const form=new Node(),row=new Node(),wrap=new Node();
  row.textContent=text;
  wrap.textContent=text;
  wrap.querySelector=()=>true;
  row.parentElement={parentElement:wrap};
  form.parentElement=new Node();
  const document={
    createElement:()=>new Node(),
    addEventListener:(k,f)=>listeners[k]=f,
    querySelector:()=>null,querySelectorAll:()=>[row],
    getElementById:id=>input&&id==='chat-input'?{closest:()=>form}:null
  };
  class Socket {
    constructor(url){this.url=url}
    addEventListener(k,f){this.receive=f}
  }
  const window={WebSocket:Socket};
  window.top=window;
  const location={origin:'https://example.invalid',host:'example.invalid',pathname:'/c/one'};
  const context={window,document,location,URL,AbortController,localStorage:{getItem:()=>null,setItem:()=>{},removeItem:()=>{}},
    setInterval:(f,ms)=>{if(ms===100)sample=f;else tick=f},setTimeout:f=>{timer=f;return f},clearTimeout:()=>{},
    getComputedStyle:()=>({display:'block'}),performance:{now:()=>time},
    fetch:async url=>{fetched=url.href;return {ok:true,json:async()=>({chat:{history:{currentId:'x',
      messages:{x:{role:'assistant',usage:{total_tokens:888}}}}}})}}};
  if(storage){
    window.indexedDB=storage.indexedDB;
    window.confirm=()=>true;
    context.localStorage=storage.localStorage;
    context.fetch=async()=>({ok:true,json:async()=>({chat:{history:{currentId:replyId,
      messages:{[replyId]:{role:'assistant',model:'mock',usage:storage.usage||{prompt_tokens:128,completion_tokens:32,total_tokens:160}}}}}})});
  }
  if(demo){
    const buttons={'#play':{},'#mirror':{},'#example':{}};
    document.querySelector=key=>buttons[key]||null;
    let stream;
    Object.assign(context,{row,answer:new Node(),sample:'Demo answer',statusText:text,
      clearInterval:()=>{},setInterval:(fn,ms)=>{if(ms===350)tick=fn;else stream=fn}});
    vm.runInNewContext(fs.readFileSync(require.resolve('../docs/demo-runtime.js'),'utf8'),context);
    return {buttons,panel:()=>form.nextElementSibling.shadowRoot.children[3].textContent,run(){stream();stream();tick()},line:()=>form.nextElementSibling.shadowRoot.children[1].textContent};
  }
  vm.runInNewContext(fs.readFileSync(require.resolve('../metrics-bar.js'),'utf8'),context);
  tick();
  const bar=form.nextElementSibling;
  const socket=new window.WebSocket('wss://example.invalid/ws/socket.io/');
  const answer={innerText:'',getClientRects:()=>[1],closest:()=>null};
  const original=document.querySelectorAll;
  document.querySelectorAll=s=>s.includes('.markdown-prose')?[answer]:original(s);
  return {controls:bar.shadowRoot.children[3].children[5],render(s){time+=100;answer.innerText=s;sample();tick()},
    wait(ms){time+=ms;tick()},
    details(){const btn=bar.shadowRoot.children[2];btn.onclick();return bar.shadowRoot.children[3].textContent},
    tick,location,wrap,bar,refresh:()=>timer(),url:()=>fetched,
    line:()=>bar.shadowRoot.children[1].textContent,
    detach:()=>{input=false;tick()},
    send:()=>listeners.click({target:{closest:()=>true}}),
    event(type,data,chat_id='one'){
      time+=1000;
      socket.receive({data:'42'+JSON.stringify(['events',{chat_id,message_id:'x',data:{type,data}}])});
      tick();
    }};
}
test('stream, first text, final native usage and chat isolation',()=>{
  const f=fixture();
  f.send();
  f.event('chat:completion',{content:'hello'});
  assert.match(f.line(),/Generating.*TTFT 1.0 s/);
  f.event('chat:completion',{done:true,usage:{total_tokens:55}});
  assert.match(f.line(),/Σ 55/);
  f.event('status',{description:text},'other');
  assert.match(f.line(),/Σ 55/);
  f.location.pathname='/c/two';f.tick();
  assert.equal(f.line(),'');
});
test('plugin arriving after completion hides and restores the dedicated toggle',()=>{
  const f=fixture();
  f.event('chat:completion',{done:true});
  f.event('status',{description:text});
  assert.equal(f.line(),text);
  assert.equal(f.wrap.style.display,'none');
  f.detach();
  assert.equal(f.wrap.style.display,'');
});
test('same-origin saved chat fallback',async()=>{
  const f=fixture();
  await f.refresh();
  assert.equal(f.url(),'https://example.invalid/api/v1/chats/one');
  assert.match(f.line(),/Σ 888/);
});
test('offline demo completes, mirrors and replays',()=>{
  const f=fixture(true);
  f.run();
  assert.match(f.line(),/Σ 1,502/);
  f.buttons['#mirror'].onclick();
  assert.equal(f.line(),text);
  f.buttons['#play'].onclick();
  f.run();
  assert.match(f.line(),/14.9 tok\/s/);
});
const {clock,collect,summarize,questionOpen}=require('../metrics-bar.js');
const series=[[11527,158,96,280.4,2760.6],[11707,316,83,223.4,4651.7],[12132,687,605,653.6,9487]]
 .map(([prompt_tokens,completion_tokens,reasoning_tokens,prompt_ms,predicted_ms],i)=>({call_id:String(i),prompt_tokens,completion_tokens,reasoning_tokens,prompt_ms,predicted_ms}));
test('three calls include all prompts but never add reasoning twice',()=>{
 const calls=new Map();
 for(let n=1;n<=3;n++) collect(calls,{usage:{owui_calls:series.slice(0,n)}});
 collect(calls,{usage:{owui_calls:series}});
 const sum=summarize([...calls.values()]);
 assert.equal(calls.size,3);assert.equal(sum.total,36527);assert.equal(sum.reason,784);
 assert.equal(sum.input,35366);assert.equal(sum.output,1161);
 assert.equal(sum.time.toFixed(4),'18.0567');
});
test('split events merge only with a matching ID',()=>{
 const c=new Map();
 collect(c,{id:'chatcmpl-1',timings:{predicted_ms:1000,prompt_ms:200}});
 collect(c,{id:'chatcmpl-1',usage:{prompt_tokens:7,completion_tokens:8}});
 collect(c,{usage:{total_tokens:999}});
 assert.equal(c.size,1);assert.equal(c.get('chatcmpl-1').time,1.2);assert.equal(c.get('chatcmpl-1').total,15);
});
test('partial metrics do not silently sum as zero',()=>{
 assert.equal(summarize([{input:3},{output:5}]).input,undefined);
});
test('pause is idempotent across repeated samples and supports multiple questions',()=>{
 const t={start:0,wait:0,pause:null};
 clock(t,true,1000);clock(t,true,5000);clock(t,false,6000);clock(t,true,8000);
 assert.deepEqual(clock(t,false,11000),{elapsed:11,wait:8,active:3});
});
test('question controls detect an active wizard',()=>{
 const next={textContent:'Next',getClientRects:()=>[1],parentElement:{
  querySelector:()=>null,closest:()=>null,querySelectorAll:()=>[{textContent:'Previous'},{textContent:'Cancel'}]}};
 assert(questionOpen({querySelector:()=>null,querySelectorAll:()=>[next]}));
});
test('main bar is last call while panel gives aggregate and context override input',()=>{
 const f=fixture();f.send();
 f.event('chat:completion',{done:true,model:'example',usage:{...series[2],owui_calls:series,num_ctx:65536}});
 assert.match(f.line(),/Σ 12,819.*19.6%/);
 assert.match(f.details(),/36,527/);
});
test('pause, resume, elapsed and tool state',()=>{
 const f=fixture();f.send();f.event('chat:completion',{choices:[{delta:{tool_calls:[{}]}}]});
 assert.match(f.line(),/Using tools/);
 f.event('ask_user',{});f.wait(8000);assert.match(f.line(),/Waiting for input/);
 f.event('chat:completion',{content:'text'});
 f.event('chat:completion',{done:true,usage:{total_tokens:32}});
 assert.match(f.details(),/Waiting for input 9.00 s/);
});
test('render fallback requires growth',()=>{
 const f=fixture();f.send();f.event('chat:completion',{metadata:1});
 f.render('abc');f.render('abc');assert.doesNotMatch(f.line(),/Visible/);
 f.render('abcd');assert.match(f.line(),/Visible/);
});
test('final-only snapshot never gives TTFT',()=>{
 const f=fixture();f.send();f.event('chat:completion',{done:true,content:'complete',usage:{total_tokens:8}});
 assert.doesNotMatch(f.line(),/TTFT/);
});
test('partial deltas count once per event',()=>{
 const f=fixture();f.send();
 for(const content of ['abcd','efgh']) f.event('chat:completion',{choices:[{delta:{content}}]});
 assert.match(f.line(),/↓ ≈2/);
});
test('offline example opens linked-call details',()=>{
 const f=fixture(true);f.buttons['#example'].onclick();
 assert.match(f.panel(),/36,527/);assert.match(f.panel(),/18.06 s/);
});
test('same numeric totals with distinct request IDs are distinct',()=>{
 const c=new Map();
 for(const id of ['x','x','y'])collect(c,{inference_id:id,usage:{total_tokens:321}});
 assert.equal(summarize([...c.values()]).total,642);
});

test('manual context change and automatic reset',()=>{
 const f=fixture(); f.send();
 f.event('chat:completion',{done:true,model:'demo',usage:{total_tokens:160,num_ctx:2048}});
 f.details();
 const settings=f.bar.shadowRoot.children[3].children[4];
 const input=settings.children[0].children[0];
 input.value='320'; settings.children[1].onclick();
 assert.match(f.line(),/50.0% of 320/);
 input.value=''; settings.children[1].onclick();
 assert.match(f.line(),/7.8% of 2,048/);
});
const makeStorage=require('./storage-fixture.js');
const {timingDB,timingRecord,unpackTiming}=require('../metrics-bar.js');
const settle=async()=>{for(let i=0;i<4;i++)await new Promise(done=>setImmediate(done))};
const DAY=86400000;
async function standalone(storage) {
  const f=fixture(false,storage);
  f.send(); f.event('chat:completion',{content:'private mock text'});
  f.event('ask_user',{}); f.wait(15000);
  f.event('chat:completion',{content:'private mock response'});
  f.event('chat:completion',{done:true,model:'private model',usage:{prompt_tokens:128,completion_tokens:32,total_tokens:160}});
  await settle();
  return f;
}
test('standalone without relay restores exact time after a fresh instance',async()=>{
  const storage=makeStorage(),before=await standalone(storage);
  assert.equal(before.controls.children[2].textContent,'Saved locally');
  assert.deepEqual([...storage.entries.keys()],['["","one","x"]']);
  const row=[...storage.entries.values()][0];
  assert.deepEqual(Object.keys(row).sort(),['elapsed','expires','first','saved','visible','wait']);
  assert(Object.values(row).every(Number.isFinite));
  assert.equal(row.expires-row.saved,7*DAY);
  const after=fixture(false,storage);
  await after.refresh();
  assert.equal(after.controls.children[2].textContent,'Restored locally');
  assert.match(after.details(),/Elapsed 19.00 s.*Waiting for input 16.00 s.*Active 3.00 s/);
  assert.match(after.line(),/Σ 160.*TTFT 1.0 s/);
  assert.equal(storage.entries.size,1);
});
test('missing history is hidden and another message cannot inherit timing',async()=>{
  const s=makeStorage();await standalone(s);
  const f=fixture(false,s,'y'); await f.refresh();
  assert.doesNotMatch(f.details(),/Elapsed|Browser timing unavailable|First streamed/);
  assert.doesNotMatch(f.line(),/TTFT/);
});
test('a different chat cannot inherit timing for the same message ID',async()=>{
  const s=makeStorage();await standalone(s);
  const f=fixture(false,s); f.location.pathname='/c/other';f.tick();await f.refresh();
  assert.doesNotMatch(f.details(),/Elapsed/);
});
test('off prevents saving and restoring even in a new instance',async()=>{
  const s=makeStorage();const f=fixture(false,s);
  const select=f.controls.children[0].children[0];
  select.value='0';await select.onchange();
  const a=await standalone(s);assert.match(a.line(),/TTFT/);
  const b=fixture(false,s);await b.refresh();
  assert.equal(s.entries.size,0);assert.equal(s.opens(),0);
  assert.doesNotMatch(b.line(),/TTFT/);
});
test('clearing removes stored timing immediately and keeps engine counters',async()=>{
  const s=makeStorage();await standalone(s);
  const f=fixture(false,s);await f.refresh();
  await f.controls.children[1].onclick();
  assert.equal(s.entries.size,0);
  assert.match(f.line(),/Σ 160/);assert.doesNotMatch(f.line(),/TTFT/);
  const g=fixture(false,s);await g.refresh();assert.doesNotMatch(g.details(),/Elapsed/);
});
test('retention shortening expires old replies, later changes do not resurrect them',async()=>{
  const s=makeStorage(),db=timingDB(s.indexedDB),now=Date.now();
  const rec=stamp=>timingRecord({elapsed:4,wait:2},{first:0.5},90,stamp);
  await db.write(['base','chat','a'],rec(now-3*DAY));
  await db.write(['base','chat','b'],rec(now));
  await db.shorten(1);await db.shorten(90);
  assert.equal(s.entries.size,1);
  assert.equal([...s.entries.values()][0].expires,now+DAY);
  assert.equal(unpackTiming(rec(now),90,now+90*DAY),null);
});
test('malformed records and unrelated content are never restored',()=>{
  assert.equal(timingRecord({elapsed:1,wait:2},{},7,3),null);
  assert.equal(unpackTiming({elapsed:5,wait:NaN,saved:3,expires:10},7,4),null);
  assert.equal(unpackTiming({elapsed:5,wait:1,saved:9,expires:10},7,4),null);
});
test('writes queued before clear cannot undo clear',async()=>{
  const s=makeStorage(),db=timingDB(s.indexedDB);
  await Promise.all([db.write(['a'],timingRecord({elapsed:2,wait:0},{},7,Date.now())),db.clear()]);
  assert.equal(s.entries.size,0);
});
test('blocked database falls back to live metrics',async()=>{
  const s=makeStorage();s.indexedDB.open=()=>{throw Error('disabled')};
  const f=await standalone(s);
  assert.match(f.line(),/Σ 160/);assert.match(f.details(),/session only/);
});
test('stored visible-text estimates keep their label on reload',async()=>{
  const s=makeStorage(),f=fixture(false,s);
  f.send();f.event('chat:completion',{meta:1});f.render('one');f.render('one two');
  f.event('chat:completion',{done:true,usage:{total_tokens:160}});await settle();
  const g=fixture(false,s);await g.refresh();assert.match(g.line(),/Visible ≈1.1 s/);
});

async function chain(storage,send=true){
  const f=fixture(false,storage);
  if(send)f.send();
  let i=0;
  for(const [input,output,think] of [[10810,544,171],[11380,374,23],[11849,2187,1038]]){
    const usage=storage.usage={prompt_tokens:input,completion_tokens:output,total_tokens:input+output,
      reasoning_tokens:think,context_length:65536,prompt_ms:750,predicted_ms:33160};
    const event={id:'chatcmpl-secret-'+(++i),model:'mock',usage,content:'private'};
    f.event('chat:completion',event);
    f.event('chat:completion',event);
  }
  f.event('chat:completion',{done:true,model:'mock',usage:storage.usage});
  await settle();
  return f;
}
test('three native calls restore after reload with last-call context and clear together',async()=>{
  const s=makeStorage(),a=await chain(s);
  assert.match(a.details(),/37,144/);
  const record=[...s.entries.values()][0];
  assert.equal(record.calls.length,3);
  assert.doesNotMatch(JSON.stringify(record),/secret|mock|private/);
  const b=fixture(false,s);await b.refresh();
  assert.match(b.details(),/34,039.*3,105.*1,232.*37,144/);
  assert.match(b.line(),/14,036.*21.4% of 65,536/);
  await b.controls.children[1].onclick();
  assert.equal(s.entries.size,0);
  const c=fixture(false,s);await c.refresh();
  assert.doesNotMatch(c.details(),/37,144|Elapsed/);
  assert.match(c.line(),/14,036/);
});
test('changed final usage suppresses a stale chain',async()=>{
  const s=makeStorage();await chain(s);
  s.usage={total_tokens:42};const b=fixture(false,s);await b.refresh();
  assert.doesNotMatch(b.details(),/37,144|Elapsed/);
});
test('calls survive without a browser send timestamp',async()=>{
  const s=makeStorage();await chain(s,false);
  const b=fixture(false,s);await b.refresh();
  assert.match(b.details(),/37,144/);assert.doesNotMatch(b.details(),/Elapsed/);
});
test('Off disables restored calls and prevents new writes',async()=>{
  const s=makeStorage();await chain(s);
  const b=fixture(false,s);await b.refresh();
  const select=b.controls.children[0].children[0];select.value='0';await select.onchange();
  assert.doesNotMatch(b.details(),/37,144/);
  s.entries.clear();await chain(s);assert.equal(s.entries.size,0);
});
test('retention removes old rows and malformed rows cannot supply arbitrary fields',async()=>{
  const s=makeStorage();await chain(s);
  const row=[...s.entries.values()][0];
  row.calls[0].content='private';
  assert(!JSON.stringify(unpackTiming(row,7,Date.now())).includes('private'));
  row.calls[0].input=-1;assert.equal(unpackTiming(row,7,Date.now()).calls,undefined);
  row.saved-=3*DAY;await timingDB(s.indexedDB).shorten(1);assert.equal(s.entries.size,0);
});
