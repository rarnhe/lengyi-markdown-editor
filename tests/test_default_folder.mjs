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
