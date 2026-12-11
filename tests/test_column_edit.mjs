import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync('markdown-editor.html','utf8');
const code = html.match(/\/\/ Column editing BEGIN([\s\S]*?)\/\/ Column editing END/);
assert.ok(code, 'rectangular selection module exists');

function harness(value = 'alpha\nbravo\ncharlie') {
  const listeners = {};
  const canvas = { font: '', measureText(s) { return {width: String(s).length * 8}; } };
  const pane = {classList:{toggle(name,enabled){pane.mode=enabled;}}};
  const overlay = {
    children: [],
    replaceChildren() {this.children=[];},
    appendChild(node) {this.children.push(node);}
  };
  const status = {hidden:true};
  const editor = {
    value, selectionStart:0, selectionEnd:0, scrollTop:0, scrollLeft:0,
    clientWidth:700,clientHeight:350,
    addEventListener(key,fn){(listeners[key]??=[]).push(fn);},
    closest(){return pane;},
    getBoundingClientRect(){return {top:100,left:50};},
    setSelectionRange(start,end){this.selectionStart=start;this.selectionEnd=end;},
    focus(){this.focused=true;}
  };
  const document = {
    getElementById(id){return id==='column-status'?status:overlay;},
    createElement(tag){return tag==='canvas'?{getContext(){return canvas;}}:{style:{},className:''};},
    addEventListener(key,fn){(listeners['document:'+key]??=[]).push(fn);}
  };
  const window = {addEventListener(){}};
  const counters = {push:0,record:0,save:0,preview:0};
  const ctx = vm.createContext({
    editor,document,window,
    getComputedStyle(){return {font:'16px monospace',lineHeight:'20px',fontSize:'16px',paddingLeft:'8px',paddingTop:'8px'};},
    imageDataCollapsed:true, imageDataMap:new Map(),
    expandImageData:v=>v,editorCompositionActive:false,
    getClipboardRasterImage:()=>null,
    showToast:v=>{ctx.lastToast=v;}, t:v=>v,
    pushHistory:()=>counters.push++,
    recordHistory:()=>counters.record++,
    autoSave:()=>counters.save++,
    scheduleEditorPreview:()=>counters.preview++
  });
  vm.runInContext(code[1]+'\nthis.api={columnCoordinates,columnOffset,columnBounds,setColumnMode,replaceColumnSelection,columnSelectionText,handleColumnKeydown,handleColumnPaste,handleColumnCopy,handleColumnMouseUp,handleColumnMouseDown,handleColumnMouseMove,handleColumnBeforeInput,columnPointFromMouse};',ctx);
  return {api:ctx.api,ctx,editor,pane,overlay,status,counters,listeners};
}

function key(api,key,other={}) {
  let prevented=false;
  const hit=api.handleColumnKeydown({
    key,altKey:false,shiftKey:false,ctrlKey:false,metaKey:false,repeat:false,
    preventDefault(){prevented=true;}, ...other
  });
  return {hit,prevented};
}

test('Alt+Shift toggles visible column mode; Esc returns to ordinary editing',()=>{
  const {api,pane}=harness();
  assert.equal(key(api,'Shift',{altKey:true,shiftKey:true}).hit,true);
  assert.equal(pane.mode,true);
  assert.equal(key(api,'Escape').hit,true);
  assert.equal(pane.mode,false);
});

test('arrow keys extend rectangular selection and replace multiple rows in one history action',()=>{
  const {api,editor,counters}=harness();
  api.setColumnMode(true);
  key(api,'ArrowRight');key(api,'ArrowRight');key(api,'ArrowDown');key(api,'ArrowDown');
  assert.equal(api.columnSelectionText(),'al\nbr\nch');
  assert.equal(api.replaceColumnSelection('X'),true);
  assert.equal(editor.value,'Xpha\nXavo\nXarlie');
  assert.equal(counters.push,1);
  assert.equal(counters.record,1);
  assert.equal(counters.save,1);
});

test('paste different lines into rectangular selection without padding short rows',()=>{
  const {api,editor}=harness('abcde\nx\npqrst');
  api.setColumnMode(true);
  key(api,'ArrowRight');key(api,'ArrowRight');key(api,'ArrowRight');
  key(api,'ArrowDown');key(api,'ArrowDown');
  let prevented=false;
  api.handleColumnPaste({clipboardData:{getData(){return '12\n34\n56';}},preventDefault(){prevented=true;}});
  assert.equal(prevented,true);
  assert.equal(editor.value,'12de\n34\n56st');
  api.setColumnMode(false);
  editor.value='abcdef\nx';
  editor.selectionStart=5;
  api.setColumnMode(true);
  key(api,'ArrowDown');
  api.replaceColumnSelection('!');
  assert.equal(editor.value,'abcde!f\nx!');
});

test('click-drag coordinates respect scrolling, font padding and line height',()=>{
  const {api,editor}=harness('abcdef\nghijkl\nmnopqr');
  api.setColumnMode(true);
  editor.scrollTop=20;editor.scrollLeft=8;
  api.handleColumnMouseDown({button:0,clientX:74,clientY:112,preventDefault(){}});
  api.handleColumnMouseMove({clientX:90,clientY:134,preventDefault(){}});
  api.handleColumnMouseUp();
  assert.equal(api.columnSelectionText(),'jk\npq');
});

test('copy is a rectangular plain text selection',()=>{
  const {api}=harness('alpha\nbravo\ncharlie');
  api.setColumnMode(true);
  key(api,'ArrowRight');key(api,'ArrowRight');key(api,'ArrowDown');
  let copied='',prevented=false;
  api.handleColumnCopy({
    clipboardData:{setData(mime,text){assert.equal(mime,'text/plain');copied=text;}},
    preventDefault(){prevented=true;}
  });
  assert.equal(prevented,true);
  assert.equal(copied,'al\nbr');
});

test('Backspace deletes a single column from all selected rows',()=>{
  const {api,editor}=harness('abcd\nwxyz');
  api.setColumnMode(true);
  key(api,'ArrowRight');key(api,'ArrowDown');
  key(api,'Backspace');
  assert.equal(editor.value,'bcd\nxyz');
});

test('folded Base64 placeholder cannot be partially modified',()=>{
  const marker='⟦Base64图片#1已折叠⟧';
  const {api,editor,ctx,counters}=harness('pre'+marker+'\nend'+marker);
  ctx.imageDataMap.set(marker,'data:image/png;base64,'+'X'.repeat(200));
  editor.selectionStart=4;
  api.setColumnMode(true);
  key(api,'ArrowDown');
  assert.equal(api.replaceColumnSelection('!'),false);
  assert.equal(editor.value,'pre'+marker+'\nend'+marker);
  assert.equal(ctx.lastToast,'base64MarkerProtected');
  assert.equal(counters.push,0);
});

test('column insertText uses beforeinput; normal editor input remains available after exit',()=>{
  const {api,editor}=harness('ab\ncd');
  api.setColumnMode(true);
  key(api,'ArrowDown');
  let prevented=false;
  api.handleColumnBeforeInput({inputType:'insertText',data:'Z',preventDefault(){prevented=true;}});
  assert.equal(prevented,true);
  assert.equal(editor.value,'Zab\nZcd');
  api.setColumnMode(false);
  prevented=false;
  api.handleColumnBeforeInput({inputType:'insertText',data:'B',preventDefault(){prevented=true;}});
  assert.equal(prevented,false);
});


test('typing one printable key inserts the same character on every selected row',()=>{
  const {api,editor,counters}=harness('abcd\nwxyz\n1234');
  api.setColumnMode(true);
  key(api,'ArrowRight');key(api,'ArrowRight');
  key(api,'ArrowDown');key(api,'ArrowDown');
  const result=key(api,'Q');
  assert.equal(result.hit,true);
  assert.equal(result.prevented,true);
  assert.equal(editor.value,'Qcd\nQyz\nQ34');
  assert.equal(counters.push,1);
  assert.equal(counters.save,1);
});

test('one-line paste repeats across the entire selected rectangle',()=>{
  const {api,editor}=harness('abcd\nwxyz\n1234');
  api.setColumnMode(true);
  key(api,'ArrowRight');key(api,'ArrowRight');
  key(api,'ArrowDown');key(api,'ArrowDown');
  let prevented=false;
  api.handleColumnPaste({clipboardData:{getData(){return 'XY';}},preventDefault(){prevented=true;}});
  assert.equal(prevented,true);
  assert.equal(editor.value,'XYcd\nXYyz\nXY34');
});

test('plain click exits column mode and restores a collapsed caret',()=>{
  const {api,pane,editor}=harness();
  api.setColumnMode(true);
  api.handleColumnMouseDown({button:0,clientX:90,clientY:130,preventDefault(){}});
  api.handleColumnMouseUp();
  assert.equal(pane.mode,false);
  assert.equal(editor.selectionStart,10);
  assert.equal(editor.selectionEnd,10);
});

test('column mode does not override textarea typography or show a mode badge',()=>{
  assert.doesNotMatch(html,/#column-status|id="column-status"/);
  assert.doesNotMatch(html, /\.editor-pane\.column-mode\s+#editor/);
  assert.match(html,/\.editor-pane\.column-mode\s+#column-selection-overlay/);
});

test('rectangular drag suppresses native selection from mouse down through mouse up',()=>{
  const {api,editor,pane}=harness('abcd\nwxyz\n1234');
  editor.setSelectionRange(0,8);
  api.setColumnMode(true);
  assert.equal(editor.selectionStart,editor.selectionEnd);
  let down=false,move=false;
  api.handleColumnMouseDown({button:0,clientX:66,clientY:112,preventDefault(){down=true;}});
  assert.equal(down,true);
  assert.equal(editor.selectionStart,1);
  assert.equal(editor.selectionEnd,1);
  api.handleColumnMouseMove({clientX:82,clientY:152,preventDefault(){move=true;}});
  api.handleColumnMouseUp();
  assert.equal(move,true);
  assert.equal(pane.mode,true);
  assert.equal(editor.selectionStart,editor.selectionEnd);
  assert.equal(api.columnSelectionText(),'bc\nxy\n23');
  key(api,'Q');
  assert.equal(editor.value,'aQd\nwQz\n1Q4');
});

test('vertical drag uses initial row column even across short and empty rows',()=>{
  const {api,editor,overlay}=harness('abcdef\nx\n\nuvwxyz');
  api.setColumnMode(true);
  api.handleColumnMouseDown({button:0,clientX:90,clientY:112,preventDefault(){}});
  api.handleColumnMouseMove({clientX:90,clientY:172,preventDefault(){}});
  api.handleColumnMouseUp();
  assert.equal(api.columnBounds().left,4);
  assert.equal(api.columnBounds().right,4);
  const carets=overlay.children.filter(n=>n.className==='column-caret');
  assert.equal(carets.length,4);
  assert.deepEqual(carets.map(n=>n.style.left),['40px','16px','8px','40px']);
  key(api,'ArrowRight');
  assert.equal(api.columnBounds().left,5);
  assert.equal(api.columnBounds().bottom,3);
  key(api,'ArrowLeft');
  key(api,'Q');
  assert.equal(editor.value,'abcdQef\nxQ\nQ\nuvwxQyz');
});
test('arrow keys move all mouse-created carets together',()=>{
  const {api}=harness('abcd\nabcd\nabcd\nabcd');
  api.setColumnMode(true);
  api.handleColumnMouseDown({button:0,clientX:66,clientY:112,preventDefault(){}});
  api.handleColumnMouseMove({clientX:66,clientY:132,preventDefault(){}});
  api.handleColumnMouseUp();
  key(api,'ArrowDown');
  assert.equal(api.columnBounds().top,1);
  assert.equal(api.columnBounds().bottom,2);
  key(api,'ArrowRight');
  assert.equal(api.columnBounds().left,2);
  assert.equal(api.columnBounds().right,2);
});

test('wrapped visual rows map to one logical caret and subsequent paragraph',()=>{
  const {api,ctx,overlay,editor}=harness('abcdefghijkl\nnext');
  vm.runInContext('columnLayout = () => ({point(row,col){return {x:(col%4)*8,y:row===0?Math.floor(col/4)*20:60};},hit(x,y){return {line:y<60?0:1,col:y<60?Math.floor(y/20)*4+Math.round(x/8):Math.round(x/8)};}})',ctx);
  api.setColumnMode(true);
  api.handleColumnMouseDown({button:0,clientX:66,clientY:112,preventDefault(){}});
  api.handleColumnMouseMove({clientX:66,clientY:152,preventDefault(){}});
  assert.equal(overlay.children.filter(n=>n.className==='column-caret').length,1);
  api.handleColumnMouseMove({clientX:66,clientY:172,preventDefault(){}});
  api.handleColumnMouseUp();
  assert.equal(overlay.children.filter(n=>n.className==='column-caret').length,2);
  key(api,'Q');
  assert.equal(editor.value,'aQbcdefghijkl\nnQext');
});
test('IME commit replays text on all logical carets',()=>{
  const {api,ctx,editor,listeners}=harness('abc\ndef');
  api.setColumnMode(true);
  key(api,'ArrowDown');
  listeners.compositionstart[0]({});
  ctx.editorCompositionActive=true;
  editor.value='你abc\ndef';
  listeners.compositionend[0]({data:'你',stopImmediatePropagation(){}});
  assert.equal(editor.value,'你abc\n你def');
  assert.equal(ctx.editorCompositionActive,false);
});
test('text clipboard takes precedence over raster clipboard in column mode',()=>{
  const {api,ctx,editor}=harness('abc\ndef');
  ctx.getClipboardRasterImage=()=>({file:{}});
  api.setColumnMode(true);
  key(api,'ArrowDown');
  let stopped=false;
  api.handleColumnPaste({clipboardData:{getData(){return 'Q';}},preventDefault(){},stopImmediatePropagation(){stopped=true;}});
  assert.equal(stopped,true);
  assert.equal(editor.value,'Qabc\nQdef');
});

test('successive input and paste retain independent caret positions without padding',()=>{
  const {api,editor,overlay}=harness('abcdef\nx\n\nuvwxyz');
  api.setColumnMode(true);
  api.handleColumnMouseDown({button:0,clientX:90,clientY:112,preventDefault(){}});
  api.handleColumnMouseMove({clientX:90,clientY:172,preventDefault(){}});
  api.handleColumnMouseUp();
  key(api,'Q'); key(api,'R');
  api.handleColumnPaste({clipboardData:{getData(){return 'Z';}},preventDefault(){}});
  assert.equal(editor.value,'abcdQRZef\nxQRZ\nQRZ\nuvwxQRZyz');
  assert.deepEqual(overlay.children.filter(n=>n.className==='column-caret').map(n=>n.style.left),['64px','40px','32px','64px']);
  key(api,'Backspace');
  assert.equal(editor.value,'abcdQRef\nxQR\nQR\nuvwxQRyz');
});

test('mouse drag resolves each row by measured pixel position, not shared character count',()=>{
  const {api,editor,ctx}=harness('aWWWWWW\\nWWWWWWWW\\niiiiiiiiiiii');
  vm.runInContext("columnContext.measureText = text => ({width:[...String(text)].reduce((n,ch)=>n+({a:4,W:12,i:3}[ch]||8),0)})",ctx);
  api.setColumnMode(true);
  api.handleColumnMouseDown({button:0,clientX:66,clientY:112,preventDefault(){}});
  api.handleColumnMouseMove({clientX:90,clientY:152,preventDefault(){}});
  api.handleColumnMouseUp();
  assert.equal(api.columnSelectionText(),'WW\\nWW\\niiiiiiii');
});

test('a short anchor row does not clamp a rightward rectangular drag',()=>{
  const {api,editor}=harness('x\\nabcdefghij\\n1234567890');
  api.setColumnMode(true);
  api.handleColumnMouseDown({button:0,clientX:66,clientY:112,preventDefault(){}});
  api.handleColumnMouseMove({clientX:106,clientY:152,preventDefault(){}});
  api.handleColumnMouseUp();
  assert.equal(api.columnBounds().bottom,2);
  assert.equal(api.columnSelectionText(),'\\nabcd\\n1234');
  assert.equal(api.replaceColumnSelection('Q'),true);
  assert.equal(editor.value,'xQ\\nQefghij\\nQ567890');
});

test('cut copies rectangular text and deletes it in one transaction',()=>{
  const {api,editor,listeners,counters}=harness('abcd\nwxyz\n1234');
  api.setColumnMode(true);
  key(api,'ArrowRight');key(api,'ArrowRight');key(api,'ArrowDown');key(api,'ArrowDown');
  let copied,prevented=false;
  listeners.cut[0]({clipboardData:{setData(type,text){copied=text;}},preventDefault(){prevented=true;}});
  assert.equal(prevented,true);
  assert.equal(copied,'ab\nwx\n12');
  assert.equal(editor.value,'cd\nyz\n34');
  assert.equal(counters.push,1);
  key(api,'Q');
  assert.equal(editor.value,'Qcd\nQyz\nQ34');
});
