// Exercise the rebuilt standalone page with real Chromium input using its
// DevTools protocol. No automation package or synthetic DOM events required.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve, join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';

test('Standalone Chrome: mouse selection, Backspace and Enter never outline the preview pane', {timeout:45000}, async t=>{
  const chrome = ['google-chrome','chromium'].find(bin=>spawnSync(bin,['--version']).status===0);
  if (!chrome && !process.env.GITHUB_ACTIONS) return t.skip('Chrome unavailable');
  assert.ok(chrome,'Chrome required in CI');
  const dir = mkdtempSync(join(tmpdir(),'preview-focus-'));
  const child = spawn(chrome,['--headless','--no-sandbox','--disable-gpu',
    '--remote-debugging-pipe','--user-data-dir='+dir,'about:blank'],
    {stdio:['ignore','ignore','ignore','pipe','pipe']});
  let nextId=0, buffer='';
  const pending=new Map();
  child.stdio[4].setEncoding('utf8');
  child.stdio[4].on('data',chunk=>{
    buffer+=chunk;
    let end;
    while ((end=buffer.indexOf('\0'))!==-1) {
      const message=JSON.parse(buffer.slice(0,end));
      buffer=buffer.slice(end+1);
      const request=pending.get(message.id);
      if (!request) continue;
      pending.delete(message.id);
      clearTimeout(request.timer);
      if(message.error) request.reject(new Error(JSON.stringify(message.error)));
      else request.resolve(message.result);
    }
  });
  let sessionId;
  function send(method,params={},browser=false) {
    const id=++nextId;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{
        pending.delete(id);
        reject(new Error('DevTools timeout: '+method));
      },12000);
      pending.set(id,{resolve,reject,timer});
      const message={id,method,params};
      if (!browser && sessionId) message.sessionId=sessionId;
      child.stdio[3].write(JSON.stringify(message)+'\0');
    });
  }
  async function evaluate(expression) {
    const response=await send('Runtime.evaluate',{expression,returnByValue:true});
    assert.ok(!response.exceptionDetails,JSON.stringify(response.exceptionDetails));
    return response.result.value;
  }
  const source='Preview text for native selection.\n\n| A | B |\n| --- | --- |\n| 1 | 2 |';
  async function mouse(type,point,extras={}) {
    await send('Input.dispatchMouseEvent',{type,...point,...extras});
  }
  async function click(point,count=1) {
    await mouse('mousePressed',point,{button:'left',buttons:1,clickCount:count});
    await mouse('mouseReleased',point,{button:'left',buttons:0,clickCount:count});
  }
  async function drag(a,b) {
    await mouse('mousePressed',a,{button:'left',buttons:1,clickCount:1});
    await mouse('mouseMoved',b,{button:'left',buttons:1});
    await mouse('mouseReleased',b,{button:'left',buttons:0,clickCount:1});
  }
  async function key(key,code,windowsVirtualKeyCode) {
    const event={key,code,windowsVirtualKeyCode};
    await send('Input.dispatchKeyEvent',{type:'rawKeyDown',...event});
    await send('Input.dispatchKeyEvent',{type:'keyUp',...event});
  }
  const center=selector=>evaluate('(()=>{const r=document.querySelector('+JSON.stringify(selector)+
    ').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()');
  async function noOutline(label) {
    assert.equal(await evaluate("getComputedStyle(document.querySelector('#preview')).outlineStyle"),'none',label);
  }
  async function border() {
    return evaluate("(()=>{const s=getComputedStyle(document.querySelector('#preview table'));return {colors:['Top','Right','Bottom','Left'].map(k=>s['border'+k+'Color']),widths:['Top','Right','Bottom','Left'].map(k=>s['border'+k+'Width']),radii:['TopLeft','TopRight','BottomLeft','BottomRight'].map(k=>s['border'+k+'Radius'])}})()");
  }
  try {
    const {targetId}=await send('Target.createTarget',{url:'about:blank'},true);
    ({sessionId}=await send('Target.attachToTarget',{targetId,flatten:true},true));
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride',{width:1400,height:900,deviceScaleFactor:1,mobile:false});
    await send('Page.addScriptToEvaluateOnNewDocument',{source:
      "localStorage.setItem('md_editor_help_shown','true');localStorage.setItem('md_editor_content',"+JSON.stringify(source)+");"});
    await send('Page.navigate',{url:pathToFileURL(resolve('dist/markdown-editor.html')).href});
    let ready=false;
    for(let i=0;i<120;i++){
      ready=await evaluate("!!document.querySelector('#preview table td') && document.readyState==='complete'");
      if(ready) break;
      await delay(100);
    }
    assert.ok(ready,'Standalone page did not render the test table');
    await evaluate("window.testKeys=[];document.addEventListener('keydown',e=>window.testKeys.push([e.key,e.isTrusted]),true);true");

    for(const theme of ['light','dark']) {
      await evaluate("document.body.setAttribute('data-theme',"+JSON.stringify(theme)+");true");
      await noOutline(theme+' initial');
      const gray=await border();
      assert.deepEqual(gray.widths,Array(4).fill('1px'));
      assert.deepEqual(gray.radii,Array(4).fill('6px'));
      assert.deepEqual(gray.colors,Array(4).fill(gray.colors[0]));

      await drag(await center('#preview th:first-child'),await center('#preview tr:last-child td:last-child'));
      assert.equal(await evaluate("document.querySelectorAll('#preview [data-selection-edges]').length"),4);
      assert.equal(await evaluate("document.activeElement.id"),'preview');
      await noOutline(theme+' selected table');
      const selected=await border();
      assert.notEqual(selected.colors[0],gray.colors[0]);
      assert.deepEqual(selected.colors,Array(4).fill(selected.colors[0]));
      assert.deepEqual(selected.radii,gray.radii);
      assert.deepEqual(selected.widths,gray.widths);

      const blank=await evaluate("(()=>{const r=document.querySelector('#preview').getBoundingClientRect();return {x:r.left+12,y:r.bottom-30}})()");
      await click(blank);
      assert.equal(await evaluate("document.querySelectorAll('#preview [data-selection-edges]').length"),0);
      assert.deepEqual(await border(),gray);
      await noOutline(theme+' cleared table');

      const word=await evaluate("(()=>{const text=document.querySelector('#preview p').firstChild;const range=document.createRange();range.setStart(text,1);range.setEnd(text,6);const r=range.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()");
      for(const [name,vk] of [['Backspace',8],['Enter',13]]) {
        await click(word,1);
        await click(word,2);
        assert.ok(await evaluate("window.getSelection().toString().length>0"),'Native text selection required');
        await key(name,name,vk);
        assert.deepEqual(await evaluate('window.testKeys.at(-1)'),[name,true]);
        await noOutline(theme+' '+name);
        assert.equal(await evaluate("document.querySelector('#editor').value"),source);
        assert.deepEqual(await border(),gray);
      }
    }
  } finally {
    for(const {timer} of pending.values()) clearTimeout(timer);
    child.kill('SIGKILL');
    if(child.exitCode===null && child.signalCode===null) await once(child,'exit');
    rmSync(dir,{recursive:true,force:true});
  }
});
