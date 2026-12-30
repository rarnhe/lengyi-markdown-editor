// Exercise the rebuilt standalone page with real Chromium input using its
// DevTools protocol. No automation package or synthetic DOM events required.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {createServer} from 'node:http';
import {mkdtempSync, rmSync, readFileSync} from 'node:fs';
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
  const pending=new Map(), nativeDialogs=[];
  child.stdio[4].setEncoding('utf8');
  child.stdio[4].on('data',chunk=>{
    buffer+=chunk;
    let end;
    while ((end=buffer.indexOf('\0'))!==-1) {
      const message=JSON.parse(buffer.slice(0,end));
      buffer=buffer.slice(end+1);
      if (message.method==='Page.javascriptDialogOpening') {
        nativeDialogs.push(message.params);
        void send('Page.handleJavaScriptDialog',{accept:true});
        continue;
      }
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
      "if(location.protocol==='file:')window.showDirectoryPicker=async opts=>{window.pickerOpts=opts;window.attempt=(window.attempt||0)+1;throw new DOMException('Blocked',window.attempt===1?'SecurityError':'AbortError')};"+
      "localStorage.setItem('md_editor_help_shown','true');if(location.protocol==='file:')localStorage.setItem('md_editor_filename','笔记.markdown');if(location.protocol==='file:')localStorage.setItem('md_editor_content',"+JSON.stringify(source)+");"});
    await send('Page.navigate',{url:pathToFileURL(resolve('dist/markdown-editor.html')).href});
    let ready=false;
    for(let i=0;i<120;i++){
      ready=await evaluate("!!document.querySelector('#preview table td') && document.readyState==='complete'");
      if(ready) break;
      await delay(100);
    }
    assert.ok(ready,'Standalone page did not render the test table');
    for(let i=0;i<80 && !await evaluate('!!window.pickerOpts');i++) await delay(50);
    assert.equal(nativeDialogs.length,0);
    const outline=()=>evaluate(`!!document.querySelector('#folder-toggle:not(.has-folder) svg[fill="none"][stroke="currentColor"] path') &&
      !document.querySelector('#folder-toggle').textContent.trim() && document.querySelector('#files-menu').hidden`);
    assert.equal(await evaluate("document.querySelector('#folder-toggle').textContent"),'笔记.markdown');
    assert.equal(await evaluate('window.attempt'),1);
    assert.equal(await evaluate("document.querySelector('#choose-folder').textContent"),'更换文件夹');
    assert.equal(await evaluate("document.querySelectorAll('#files-menu > button').length"),1);
    await click(await center('#folder-toggle'));
    assert.equal(await evaluate('window.attempt'),2);
    assert.equal(await evaluate("document.querySelector('#folder-toggle').textContent"),'笔记.markdown');
    await evaluate("window.showDirectoryPicker=async()=>({name:defaultFolderName,queryPermission:async()=>{window.denied=true;return 'denied'}});true");
    await click(await center('#folder-toggle'));
    assert.equal(await evaluate('window.denied'),true);
    assert.equal(await evaluate("document.querySelector('#folder-toggle').textContent"),'笔记.markdown');
    assert.equal(await evaluate('window.pickerOpts.mode'),'readwrite');
    assert.equal(await evaluate('window.pickerOpts.startIn'),'documents');
    assert.equal(await evaluate('editor.value'),source);
    console.log('Restored filename through picker block, cancellation and denial PASS');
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
    assert.equal(await evaluate('defaultFolderName'),'markdown-editor');
    assert.equal(await evaluate("document.querySelector('#folder-toggle').textContent"),'笔记.markdown');
    async function visualCheck() {
      const icon=new Image();
      icon.src=document.querySelector('link[rel=icon]').href;
      await icon.decode();
      if(!decodeURIComponent(icon.src).includes('#16a34a')) throw Error('Missing green M');
      const png = width=>{
        const c=document.createElement('canvas');
        c.width=width; c.height=40;
        c.getContext('2d').fillRect(0,0,width,40);
        return c.toDataURL();
      };
      const markdown='![near]('+png(36)+')\n\n'+'paragraph\n\n'.repeat(200)+'![far]('+png(52)+')';
      setMarkdown(markdown);
      updatePreview();
      preview.scrollTop=0;
      const [near,far]=preview.querySelectorAll('img');
      const wait=async img=>{
        for(let i=0;i<75 && !img.naturalWidth;i++) await new Promise(r=>setTimeout(r,30));
        return img.naturalWidth;
      };
      const values=[await wait(near),far.hasAttribute('src'),getMarkdown()===markdown];
      far.scrollIntoView();
      values.push(await wait(far));
      const pane=document.querySelector('.editor-pane');
      const button=pane.querySelector('.collapse-btn');
      const title=pane.querySelector('.pane-header > .pane-title');
      button.click();
      values.push(getComputedStyle(pane.querySelector('.editor-heading')).display,
        getComputedStyle(title).writingMode,title.textContent,button.querySelector('use').getAttribute('href'));
      button.click();
      values.push(pane.querySelector('.editor-heading .pane-title').textContent,
        getComputedStyle(title).display,pane.querySelector('.editor-heading').offsetWidth>0);
      return values;
    }
    const visual=await send('Runtime.evaluate',{expression:'('+visualCheck.toString()+')()',awaitPromise:true,returnByValue:true});
    assert.ok(!visual.exceptionDetails,JSON.stringify(visual.exceptionDetails));
    assert.deepEqual(visual.result.value,[36,false,true,52,'none','vertical-rl','编辑','#icon-chevron-right','编辑','none',true]);
    console.log('Local PNG decoding, deferred second image, expanded and collapsed headings PASS');
    await evaluate('editor.focus();editor.select();true');
    await key('Backspace','Backspace',8);
    assert.equal(await evaluate("document.querySelector('#name-dialog').open && editor.value.length>0"),true);
    await key('Escape','Escape',27);
    assert.equal(await evaluate("!document.querySelector('#name-dialog').open && editor.selectionEnd===editor.value.length"),true);
    await evaluate("editor.setSelectionRange(0,1);true");
    await key('Delete','Delete',46);
    assert.equal(await evaluate("!document.querySelector('#name-dialog').open && editor.value.startsWith('[')"),true);
    await evaluate("editor.value='abcabc';document.getElementById('find-input').value='abc';document.getElementById('replace-input').value='';replaceAll();true");
    assert.equal(await evaluate("document.querySelector('#name-dialog').open && editor.value==='abcabc'"),true);
    await key('Escape','Escape',27);
    await evaluate("editor.value='x';editor.focus();editor.setSelectionRange(1,1);true");
    await key('Backspace','Backspace',8);
    assert.equal(await evaluate("document.querySelector('#name-dialog').open && editor.value==='x'"),true);
    await key('Escape','Escape',27);
    console.log('Full deletion, cancel, partial delete, last character and replace-all guards PASS');
    const previousId=await evaluate('window.pickerOpts.id');
    await send('Page.reload');
    await delay(350);
    for(let i=0;i<120 && !await evaluate('window.pickerOpts?.id!=='+JSON.stringify(previousId)+' && !!window.pickerOpts');i++) await delay(50);
    assert.equal(nativeDialogs.length,0);
    assert.equal(await evaluate("document.querySelector('#folder-toggle').textContent"),'笔记.markdown');
    assert.equal(await evaluate('window.pickerOpts.startIn'),'documents');
    assert.notEqual(await evaluate('window.pickerOpts.id'),previousId);
    // Chrome restricts origin-private storage under file://. Keep the file://
    // interaction checks above and exercise real OPFS handles on localhost.
    const page = readFileSync('dist/markdown-editor.html');
    const server = createServer((req,res)=>{
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
      res.end(page);
    });
    t.after(()=>{server.close();server.closeAllConnections();});
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const url = 'http://127.0.0.1:'+server.address().port+'/';
    await send('Page.navigate',{url});
    for(let n=0;n<100;n++){
      if(await evaluate("location.href==="+JSON.stringify(url)+" && !!window.folderEditor && document.readyState==='complete'")) break;
      await delay(80);
    }
    assert.equal(await evaluate('location.href'),url);
    assert.equal(await outline(),true);
    async function workspaceCheck() {
      const root = await navigator.storage.getDirectory();
      const sub = await root.getDirectoryHandle('sub',{create:true});
      const documents = await root.getDirectoryHandle('Documents',{create:true});
      const name='读书.2026';
      if(await resolveDefaultDirectory(documents,name,()=>false)!==null) throw Error('Cancelled creation');
      const created=await resolveDefaultDirectory(documents,name,path=>path==='Documents/'+name);
      const existing=await resolveDefaultDirectory(documents,name,()=>{throw Error('Duplicate creation');});
      if(!await existing.isSameEntry(created)) throw Error('Default folder lookup');
      const put = async (dir,name,text)=>{
        const h = await dir.getFileHandle(name,{create:true});
        const w = await h.createWritable();
        await w.write(text);
        await w.close();
      };
      const read = async (dir,name)=>(await (await dir.getFileHandle(name)).getFile()).text();
      const image = '![picture](data:image/png;base64,'+'A'.repeat(200000)+')';
      await put(root,'a.md','alpha');
      await put(sub,'a.md','beta\n'+image);
      await put(sub,'c.md','gamma');
      await put(sub,'ignored.txt','skip');
      const longName = 'Markdown技术报告'.repeat(5)+'.markdown';
      await put(sub,longName,'long');
      await put(root,'z.md','outer');
      await put(sub,'z.md','inner');
      window.showDirectoryPicker = async()=>root;
      const click = id=>document.getElementById(id).click();
      const wait = async()=>{
        for(let n=0;n<200 && editor.readOnly;n++) await new Promise(r=>setTimeout(r,20));
        if(editor.readOnly) throw Error('file operation timed out');
      };
      const select = async path=>{
        click('folder-toggle');
        const button = [...document.querySelectorAll('#file-list button')].find(b=>b.title===path);
        if(!button) throw Error('missing '+path);
        button.click();
        await wait();
      };
      const edit = text=>{
        editor.value += text;
        editor.dispatchEvent(new InputEvent('input',{inputType:'insertText'}));
      };
      click('folder-toggle');
      await wait();
      const byId = id=>document.getElementById(id);
      const toggle = byId('folder-toggle');
      const arrow = ()=>getComputedStyle(toggle,'::after');
      const originalArrow = arrow().content;
      const menu = byId('files-menu'), filter = byId('file-filter');
      function query(value) {
        filter.value=value;
        filter.dispatchEvent(new Event('input'));
        const row=byId('file-list').querySelector('button');
        return [menu.offsetWidth,menu.offsetHeight,row.offsetTop,row.offsetHeight,
          getComputedStyle(row).paddingLeft,getComputedStyle(row).lineHeight];
      }
      click('folder-toggle');
      const all=query(''), short=query('c.md'), empty=query('not-present');
      if(all[0]<=short[0] || JSON.stringify(short)!==JSON.stringify(empty))
        throw Error('Layout mismatch '+JSON.stringify([all,short,empty]));
      query(longName);
      const result=byId('file-list').querySelector('button');
      if(result.scrollWidth>result.clientWidth+1) throw Error('Long relative path clipped');
      click('folder-toggle');
      let mode;
      window.showDirectoryPicker=async options=>{mode=options.mode;return created;};
      click('folder-toggle'); click('choose-folder'); await wait();
      if(mode!=='readwrite') throw Error('Switch did not request readwrite');
      if(!toggle.querySelector('svg') || toggle.textContent.trim() || toggle.title.includes(created.name)) throw Error('Empty folder leaked its name');
      if(menu.hidden || JSON.stringify(query(''))!==JSON.stringify(empty)) throw Error('Empty folder layout');
      window.showDirectoryPicker=async()=>root;
      click('choose-folder');
      await wait();
      if(editor.value!=='alpha') throw Error('Did not restore prior folder');
      window.showDirectoryPicker=async()=>({queryPermission:async()=>'denied'});
      click('folder-toggle');click('choose-folder');await wait();
      if(editor.value!=='alpha' || committedFilename!=='a.md') throw Error('Denied switch lost original');

      let busy = false;
      window.showDirectoryPicker = async()=>({
        queryPermission:async()=>'granted',
        async *values(){
          busy = toggle.getAttribute('aria-busy')==='true' && arrow().animationName==='folder-spin' &&
            arrow().width===arrow().height && arrow().transformOrigin==='9px 9px' && arrow().maskImage!=='none';
          await new Promise(r=>setTimeout(r,30));
          throw Error('simulated inaccessible directory');
        }
      });
      click('folder-toggle');
      click('choose-folder');
      await wait();
      if(!busy || toggle.disabled || arrow().content!==originalArrow || arrow().animationName!=='none')
        throw Error('Scan state did not recover');
      window.showDirectoryPicker = async()=>root;
      const context = path=>{
        click('folder-toggle');
        const item = [...byId('file-list').querySelectorAll('button')].find(b=>b.title===path);
        if (!item) throw Error('Missing item '+path);
        item.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2}));
        const renameBox = byId('rename-file').getBoundingClientRect();
        if(!renameBox.width || byId('delete-file').getBoundingClientRect().top<renameBox.bottom)
          throw Error('Invalid context menu layout');
      };
      const widthFor = path=>{
        context(path);
        click('rename-file');
        const field=byId('name-stem'), width=byId('name-dialog').offsetWidth;
        if(field.scrollWidth>field.clientWidth+1 || width>innerWidth || field.value!==path.split('/').pop().split('.')[0])
          throw Error('Clipped name: '+[field.scrollWidth,field.clientWidth,width]);
        field.value='W'.repeat(230);
        field.dispatchEvent(new InputEvent('input',{bubbles:true}));
        const right=field.getBoundingClientRect().right;
        if(field.scrollWidth>field.clientWidth+1 || right>byId('name-extension').getBoundingClientRect().left ||
           byId('name-dialog').scrollWidth>byId('name-dialog').clientWidth+1) throw Error('Oversized name overflow');
        click('name-cancel');
        return width;
      };
      if(widthFor('sub/'+longName)<=widthFor('sub/c.md')) throw Error('Fixed rename width');
      const remove = async (path,confirm)=>{
        context(path);
        click('delete-file');
        if(!byId('delete-dialog').open || byId('delete-path').textContent!==path) throw Error('Missing confirmation');
        for(let i=0;i<100 && byId('delete-confirm').disabled;i++) await new Promise(r=>setTimeout(r,10));
        click(confirm?'delete-confirm':'delete-cancel');
        await wait();
        if(byId('delete-dialog').open) throw Error('Confirmation did not close');
      };
      const missing = async(dir,name)=>{
        try {await dir.getFileHandle(name);} catch(e){if(e.name==='NotFoundError')return;}
        throw Error('Not removed '+name);
      };
      await remove('sub/z.md',false);
      if(await read(sub,'z.md')!=='inner') throw Error('Cancelled delete');
      await remove('sub/z.md',true);
      await missing(sub,'z.md');
      if(await read(root,'z.md')!=='outer'||editor.value!=='alpha') throw Error('Wrong file affected');
      const submitName = async name=>{
        byId('name-stem').value=name;
        click('name-submit');
        await wait();
      };
      const rename = async (path,name)=>{
        click('folder-toggle');
        const button=[...document.querySelectorAll('#file-list button')].find(b=>b.title===path);
        button.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2}));
        if(byId('rename-file').hidden) throw Error('Missing rename menu');
        click('rename-file');
        if(byId('name-stem').value!==path.split('/').pop().split('.')[0]) throw Error('Bad stem');
        await submitName(name);
      };
      const results = [editor.value,committedFilename];
      await rename('sub/c.md','other.markdown');
      if(editor.value!=='alpha'||await read(sub,'other.md')!=='gamma') throw Error('Inactive rename switched documents');
      await rename('sub/other.md','c');
      edit('!');
      await select('sub/a.md');
      results.push(await read(root,'a.md'),editor.value.includes('已折叠'),historyStack.length);
      edit('?');
      await select('a.md');
      results.push((await read(sub,'a.md'))==='beta\n'+image+'?',editor.value);
      await select('sub/a.md');
      await rename('sub/a.md','renamed');
      results.push(committedFilename,await read(sub,'renamed.md')==='beta\n'+image+'?');
      try { await sub.getFileHandle('a.md'); results.push(false); }
      catch(e) {results.push(e.name==='NotFoundError');}
      await rename('sub/renamed.md','c.markdown');
      if(!byId('name-dialog').open) throw Error('Expected conflict');
      click('name-cancel');
      results.push(committedFilename,await read(sub,'c.md'));
      edit('pending');
      const originalText = getMarkdown();
      if (originalText!=='beta\n'+image+'?pending') throw Error('Unexpected editor content before clear');
      editor.select();
      const clear=new InputEvent('beforeinput',{inputType:'deleteContentBackward',bubbles:true,cancelable:true});
      editor.dispatchEvent(clear);
      if(!clear.defaultPrevented || !editor.value.endsWith('pending')) throw Error('Clear not blocked');
      await submitName('c');
      if(!byId('name-dialog').open || await read(sub,'c.md')!=='gamma') throw Error('Overwrite');
      await submitName('blank');
      if(committedFilename!=='blank.md'||editor.value||await read(sub,'blank.md')!==''||historyStack.length!==1)
        throw Error('New document failed: '+byId('name-message').textContent);
      if(await read(sub,'renamed.md')!==originalText) throw Error('Original lost');
      await remove('sub/blank.md',true);
      await missing(sub,'blank.md');
      if(committedFilename==='blank.md'||!editor.value) throw Error('Deleted file still active');
      await select('sub/renamed.md');
      if(toggle.textContent!=='renamed.md'||toggle.title!=='renamed.md') throw Error('Relative path leaked into title');
      edit('draft');
      await folderEditor.backup();
      const records=await new Promise((resolve,reject)=>{
        const req=indexedDB.open('lengyi-workspace');
        req.onsuccess=()=>{
          const db=req.result;
          const all=db.transaction('session').objectStore('session').getAll();
          all.onsuccess=()=>{db.close();resolve(all.result);};
          all.onerror=()=>reject(all.error);
        };
      });
      if(records.length!==1 || records[0].markdown!==getMarkdown()) throw Error('Draft is not complete Markdown');
      if(['root','defaultDir','path','version'].some(key=>key in records[0])) throw Error('Persistent folder metadata');
      await put(sub,'renamed.md','external');
      await select('a.md');
      results.push(editor.value.endsWith('draft'),await read(sub,'renamed.md'));
      return results;
    }
    const result=await send('Runtime.evaluate',{expression:'('+workspaceCheck.toString()+')()',awaitPromise:true,returnByValue:true});
    assert.ok(!result.exceptionDetails,JSON.stringify(result.exceptionDetails));
    assert.deepEqual(result.result.value,['alpha','a.md','alpha!',true,1,true,'alpha!','renamed.md',true,true,'renamed.md','gamma',true,'external']);
    await send('Page.reload');
    await delay(400);
    for (let n=0;n<80;n++) {
      if (await evaluate("document.getElementById('editor')?.value.endsWith('draft') && !!window.folderEditor")) break;
      await delay(75);
    }
    assert.equal(await evaluate('committedFilename'),'renamed.md');
    assert.equal(await evaluate("getMarkdown().endsWith('?pendingdraft') && getMarkdown().includes('A'.repeat(200000))"),true);
    const registry=await send('Runtime.evaluate',{expression:`new Promise((resolve,reject)=>{
      const open=indexedDB.open('lengyi-workspace');
      open.onerror=()=>reject(open.error);
      open.onsuccess=()=>{
        const db=open.result;
        resolve(db.objectStoreNames.contains('folders'));
        db.close();
      };
    })`,awaitPromise:true,returnByValue:true});
    assert.equal(registry.result.value,false);
    assert.equal(await evaluate('folderEditor.active() || !!currentMarkdownFileHandle'),false);
    async function draftConflictCheck() {
      const byId=id=>document.getElementById(id);
      const toggle=byId('folder-toggle'), dialog=byId('name-dialog'), stem=byId('name-stem');
      const draft=getMarkdown();
      if(toggle.textContent!=='renamed.md') throw Error('Detached draft missing its title');
      const root=await navigator.storage.getDirectory();
      const original=await root.getFileHandle('renamed.md',{create:true});
      const stream=await original.createWritable();
      await stream.write('keep this file');
      await stream.close();
      const wait=async()=>{
        for(let i=0;i<200 && editor.readOnly;i++) await new Promise(r=>setTimeout(r,20));
        if(editor.readOnly) throw Error('Save timed out');
      };
      const check=name=>{
        if(!dialog.open || !byId('name-message').textContent.includes(name) || byId('name-extension').textContent!=='.md')
          throw Error('Missing conflict dialog for '+name);
      };
      window.showDirectoryPicker=async()=>root;
      toggle.click();
      await wait();
      if(toggle.textContent!=='renamed.md'||getMarkdown()!==draft) throw Error('Draft replaced on folder selection');
      if(!byId('files-menu').hidden) toggle.click();
      editor.focus();
      editor.dispatchEvent(new KeyboardEvent('keydown',{key:'s',ctrlKey:true,bubbles:true,cancelable:true}));
      await wait();
      check('renamed.md');
      if(stem.value!=='renamed') throw Error('Expected editable basename');
      stem.value='a';
      byId('name-submit').click();
      await wait();
      check('a.md');
      byId('name-cancel').click();
      if(dialog.open || getMarkdown()!==draft || folderEditor.active()) throw Error('Cancel changed draft');
      toggle.click();
      byId('file-list').querySelector('button[title="renamed.md"]').click();
      await wait();
      check('renamed.md');
      stem.value='副本';
      byId('name-submit').click();
      await wait();
      const copy=await root.getFileHandle('副本.md');
      if(dialog.open || await (await copy.getFile()).text()!==draft || editor.value!=='keep this file' ||
          await (await original.getFile()).text()!=='keep this file' || toggle.textContent!=='renamed.md')
        throw Error('Rename and switch lost data');
    }
    const conflict=await send('Runtime.evaluate',{expression:'('+draftConflictCheck.toString()+')()',awaitPromise:true,returnByValue:true});
    assert.ok(!conflict.exceptionDetails,JSON.stringify(conflict.exceptionDetails));
    console.log('Restored draft, Ctrl+S conflict, repeated collision, cancel and resume switch PASS');
    assert.equal(nativeDialogs.length,0,'No extra confirmation before switching folders');
    console.log('Direct Documents picker and outline fallback, denied switch and detached draft after reload PASS');
    console.log('HTML default directory, empty row, filtered width, centered spinner, scan recovery, adaptive rename, cancel and confirmed deletion PASS');
    console.log('Clear protection, new file, inactive and active rename, OPFS writes, Base64 round trip, rename and conflict protection PASS');
  } finally {
    for(const {timer} of pending.values()) clearTimeout(timer);
    child.kill('SIGKILL');
    if(child.exitCode===null && child.signalCode===null) await once(child,'exit');
    rmSync(dir,{recursive:true,force:true});
  }
});
