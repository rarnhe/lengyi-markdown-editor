import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const html = readFileSync('markdown-editor.html','utf8');
const code = html.split('// Table paste BEGIN')[1].split('// Table paste END')[0];
const history = html.slice(html.indexOf('function pushHistory()'),html.indexOf('function formatBold()'));
function harness(value='', start=value.length, end=start) {
  const listeners = {};
  const editor = {
    value, selectionStart:start, selectionEnd:end, focus(){},
    addEventListener(name,fn){listeners[name]=fn;},
    setRangeText(text,a,b){this.value=this.value.slice(0,a)+text+this.value.slice(b);}
  };
  const noop=()=>{};
  const ctx=vm.createContext({
    editor,columnMode:false,editorCompositionActive:false,historyTimer:null,
    historyStack:[],historyIndex:-1,lastHistoryText:null,MAX_HISTORY:100,
    IMAGE_MARKER_RE:/unused/g,imageDataMap:new Map(),clearTimeout,
    updatePreview:noop,updateCount:noop,autoSave:noop,showToast:noop,t:noop
  });
  vm.runInContext(history+'\n'+code,ctx);
  function paste(plain) {
    const event={clipboardData:{getData:type=>type==='text/plain'?plain:''},
      preventDefault(){this.defaultPrevented=true;},stopImmediatePropagation(){this.stopped=true;}};
    ctx.handleTablePaste(event);
    return event;
  }
  return {ctx,paste,editor,listeners};
}
const tsv='列1\t列2\r\n内容\t内容\r\n内容\t内容\r\n';
const expected='| 列1 | 列2 |\n| --- | --- |\n| 内容 | 内容 |\n| 内容 | 内容 |';
test('replace selection with a separate Markdown block and undo/redo in one step',()=>{
  const {ctx,paste,editor}=harness('前段旧文后段',2,4);
  assert.ok(paste(tsv).defaultPrevented);
  const inserted='前段\n\n'+expected+'\n\n后段';
  assert.equal(editor.value,inserted);
  ctx.undo();
  assert.equal(editor.value,'前段旧文后段');
  ctx.redo();
  assert.equal(editor.value,inserted);
});
test('preserve blank cells, backslashes, literal tags and pipes',()=>{
  const {paste,editor}=harness();
  paste('A\tB\tC\n\tA|B\t\n<svg>\t\\\t&');
  assert.equal(editor.value,'| A | B | C |\n| --- | --- | --- |\n|  | A\\|B |  |\n| &lt;svg> | &#92; | &amp; |');
});
test('avoid guessing on prose, CSV, single column/row, uneven TSV and Markdown',()=>{
  const {paste,editor}=harness();
  for(const value of ['A B\nC D','a,b\nc,d','a\nb','a\tb','a\tb\nc','| A\t| B |\n| ---\t| --- |',expected]) {
    assert.ok(!paste(value).stopped);
  }
  assert.equal(editor.value,'');
});
test('bypass code blocks, column editing, composition, and plain paste',()=>{
  for(const value of ['```js\n','~~~~\n~~~\n','    ']) {
    assert.ok(!harness(value).paste(tsv).defaultPrevented);
  }
  assert.ok(harness('```\n```\n').paste(tsv).defaultPrevented);
  const {listeners,paste,ctx}=harness();
  ctx.columnMode=true;
  assert.ok(!paste(tsv).stopped);
  ctx.columnMode=false;
  ctx.editorCompositionActive=true;
  assert.ok(!paste(tsv).stopped);
  ctx.editorCompositionActive=false;
  listeners.keydown({key:'V',ctrlKey:true,shiftKey:true});
  assert.ok(!paste(tsv).defaultPrevented);
  assert.ok(paste(tsv).defaultPrevented);
});
