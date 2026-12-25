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

test('folder registry retains distinct same-name handles and migrates the default',async()=>{
  const source=readFileSync('assets/workspace.js','utf8');
  const fragment=source.slice(source.indexOf('  const known ='),source.indexOf('  function backup()'));
  const rows=new Map();
  const database=async()=>({transaction(){
    const tx={objectStore:()=>({
      getAll(){
        const req={result:[...rows.values()]};
        queueMicrotask(()=>req.onsuccess());
        return req;
      },
      put(record){
        const id=record.id||rows.size+1;
        const req={result:id};
        rows.set(id,{...record,id});
        queueMicrotask(()=>{req.onsuccess?.();tx.oncomplete();});
        return req;
      }
    })};
    return tx;
  }});
  const load=()=>vm.runInNewContext("let defaultDir; const defaultPath='Documents/notes';"+fragment+
    '\n({loadFolders,rememberFolder,known,preferred:()=>defaultDir})',{database});
  const handle=id=>({id,name:'notes',async isSameEntry(other){return other.id===id;}});
  const first=load();
  await first.rememberFolder(handle(1),true);
  await first.rememberFolder(handle(2));
  await first.rememberFolder(handle(1));
  assert.equal(first.known.length,2);
  const reopened=load();
  await reopened.loadFolders();
  assert.equal(reopened.known.length,2);
  assert.equal(reopened.preferred().id,1);
});

test('a native confirm alone never grants write access or triggers a background request',async()=>{
  const source=readFileSync('assets/workspace.js','utf8');
  const fragment=source.slice(source.indexOf('  let nextAccess'),source.indexOf('  function pick('));
  const calls=[];
  let accept=false;
  const dir={name:'notes',requestPermission(options){calls.push(options.mode);return Promise.resolve('granted');}};
  const ctx={window:{confirm:()=>accept},navigator:{userActivation:{isActive:false}},
    defaultDir:dir,defaultPath:'Documents/notes',t:k=>k,access:{mode:'readwrite'},root:null,
    toggle:{focus:()=>calls.push('focus')},run:fn=>fn(),connect:async()=>calls.push('connect')};
  const api=vm.runInNewContext(fragment+'\n({promptAccess,beginAccess})',ctx);
  api.promptAccess(dir);
  assert.deepEqual(calls,[]);
  accept=true;
  api.promptAccess(dir);
  assert.deepEqual(calls,['focus']);
  await api.beginAccess();
  assert.deepEqual(calls,['focus','readwrite','connect']);
});
