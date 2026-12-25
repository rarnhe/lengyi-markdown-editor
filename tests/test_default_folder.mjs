import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const {localFolderName,resolveDefaultDirectory}=vm.runInNewContext(
  readFileSync('assets/workspace.js','utf8')+'\n({localFolderName,resolveDefaultDirectory})');
test('file URL names preserve spaces, Unicode and all but the last extension',()=>{
  assert.equal(localFolderName(new URL('file:///C:/docs/工作%20记录.v2.HTML?x=1#test')),'工作 记录.v2');
  assert.equal(localFolderName(new URL('file:///Users/me/100%25.htm')),'100%');
  for(const url of ['https://localhost/a.html','file:///tmp/%2f.html','file:///tmp/.html','file:///tmp/n.txt'])
    assert.equal(localFolderName(new URL(url)),'');
});
test('existing folder is reused and refusal never requests creation',async()=>{
  const existing={name:'project'};
  assert.equal(await resolveDefaultDirectory(existing,'project'),existing);
  let writes=0;
  const parent={name:'Documents',async getDirectoryHandle(name,options){
    if(options?.create){writes++;return existing;}
    throw Object.assign(new Error(),{name:'NotFoundError'});
  }};
  assert.equal(await resolveDefaultDirectory(parent,'project',()=>false),null);
  assert.equal(writes,0);
  assert.equal(await resolveDefaultDirectory(parent,'project',path=>path==='Documents/project'),existing);
  assert.equal(writes,1);
});
test('permission errors are never treated as missing folders',async()=>{
  const denied={getDirectoryHandle(){throw Error('denied');}};
  await assert.rejects(resolveDefaultDirectory(denied,'project',()=>assert.fail()),/denied/);
});

test('upgrade removes both legacy folder stores and draft paths without losing Markdown',async()=>{
  const source=readFileSync('assets/workspace.js','utf8');
  const fragment=source.slice(source.indexOf('  let dbPromise'),source.indexOf('  function backup()'));
  const stores=new Set(['folders','session']);
  let record={root:{},defaultDir:{},path:'sub/a.md',version:'1',dirty:true,name:'a.md',markdown:'draft'};
  const active={result:record};
  const store={get:()=>active,put:value=>{record=value;}};
  const req={result:{objectStoreNames:{contains:key=>stores.has(key)},deleteObjectStore:key=>stores.delete(key)},
    transaction:{objectStore:()=>store}};
  const ready=vm.runInNewContext(fragment+'\ndatabase()',{workspaceSuffix:'',indexedDB:{open:(_,version)=>{
    assert.equal(version,3);
    return req;
  }}});
  req.onupgradeneeded();
  active.onsuccess();
  req.onsuccess();
  await ready;
  assert.deepEqual([...stores],['session']);
  assert.deepEqual({...record},{dirty:true,name:'a.md',markdown:'draft'});
});

test('a native confirm alone never grants write access or triggers a background request',async()=>{
  const source=readFileSync('assets/workspace.js','utf8');
  const fragment=source.slice(source.indexOf('  let nextAccess'),source.indexOf('  function pick('));
  const calls=[];
  let accept=false;
  const ctx={window:{confirm:()=>accept,showDirectoryPicker:()=>{}},navigator:{userActivation:{isActive:false}},
    defaultPath:'Documents/notes',t:k=>k,pick:asDefault=>calls.push(asDefault),
    toggle:{focus:()=>calls.push('focus')}};
  const api=vm.runInNewContext(fragment+'\n({promptAccess,beginAccess})',ctx);
  api.promptAccess();
  assert.deepEqual(calls,[]);
  accept=true;
  api.promptAccess();
  assert.deepEqual(calls,['focus']);
  await api.beginAccess();
  assert.deepEqual(calls,['focus',true]);
});
