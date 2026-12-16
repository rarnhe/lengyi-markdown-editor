import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import vm from 'node:vm';

const html = readFileSync('markdown-editor.html','utf8');
const code = html.split('// Preview table selection BEGIN')[1].split('// Preview table selection END')[0];
const pasteCode = html.split('// Table paste BEGIN')[1].split('// Table paste END')[0];
const css = html.split('<style>')[1].split('</style>')[0];
const api = vm.runInNewContext(code.split('let previewAnchor')[0] + '({previewTableRange,previewTableText})');
const table = {tHead:{}, rows:[]};
for (const data of [['A','B','C'],['1','甲',''],['2','','乙\n丙']]) {
  const row = {rowIndex:table.rows.length, parentElement:table.rows.length ? {} : table.tHead};
  row.cells = data.map((innerText,cellIndex)=>({innerText, cellIndex, parentElement:row, closest:()=>table}));
  table.rows.push(row);
}
const [header, first, last] = table.rows.map(row=>row.cells);
const copy = (a,b)=>api.previewTableText(api.previewTableRange(a,b));
test('header behaves like body, vertical drag includes blank values',()=>{
  assert.equal(copy(header[1],header[1]),'B');
  assert.equal(copy(header[2],header[1]),'B\tC');
});
test('reversed body drag keeps row order and empty cells',()=>{
  assert.equal(copy(last[2],first[1]),'甲\t\n\t乙 丙');
  assert.equal(copy(header[1],last[1]),'B\n甲\n');
  assert.equal(copy(header[0],first[0]),'A\n1');
});

test('Chrome handles preview gestures, single-column paste and HTML tables', t=>{
  const chrome = ['google-chrome','chromium'].find(bin=>spawnSync(bin,['--version']).status===0);
  if (!chrome && !process.env.GITHUB_ACTIONS) return t.skip('Chrome unavailable');
  assert.ok(chrome);
  const dir = mkdtempSync(join(tmpdir(),'preview-test-'));
  try {
    const file = join(dir,'test.html');
    writeFileSync(file,`<!doctype html><meta charset="utf-8"><style>${css} #preview{--accent:#009966}</style><div class="preview-content" id="preview" tabindex="-1">
      <table><thead><tr><th>A</th><th>B</th></tr></thead>
      <tbody><tr><td>1</td><td><b>2</b></td></tr><tr><td>3</td><td></td></tr></tbody></table></div>
      <script>
      const preview=document.querySelector('#preview'), columnMode=false;
      ${code}
      const editor=document.createElement('textarea'), editorCompositionActive=false;
      const pushHistory=()=>{},recordHistory=()=>{},updatePreview=()=>{},updateCount=()=>{},autoSave=()=>{};
      ${pasteCode}
      editor.addEventListener('paste', handleTablePaste);
      let clipboard;
      const mouse=(el,type,mods={})=>el.dispatchEvent(new MouseEvent(type,{bubbles:true,cancelable:true,...mods}));
      const copy=()=>{
        const data=new DataTransfer();
        document.activeElement.dispatchEvent(new ClipboardEvent('copy',{clipboardData:data,bubbles:true,cancelable:true}));
        clipboard=data;
        return data.getData('text/plain');
      };
      const cells=preview.querySelectorAll('th,td');
      const drag=(a,b)=>{
        mouse(cells[a],'mousedown');
        mouse(cells[b],'mousemove');
        mouse(cells[b],'mouseup');
      };
      const results=[];
      drag(1,1);
      results.push(copy());
      drag(1,5);
      results.push(copy());
      editor.dispatchEvent(new ClipboardEvent('paste',{clipboardData:clipboard,cancelable:true}));
      results.push(editor.value);
      const rich='<table><tr><th>H</th></tr><tr><td><b>A</b><br>B|C</td></tr></table>';
      results.push(clipboardTableMarkdown('ignored',rich));
      results.push(clipboardTableMarkdown('','<p>intro</p>'+rich));
      results.push(clipboardTableMarkdown('','<table><tr><td colspan="2">x</td></tr></table>'));
      drag(5,2);
      results.push(copy(),getComputedStyle(cells[5]).backgroundColor,getComputedStyle(cells[2]).backgroundColor);
      const borders = getComputedStyle(cells[2],'::after');
      results.push(borders.borderTopWidth,borders.borderLeftWidth,borders.borderRightWidth,borders.borderBottomWidth,borders.borderTopColor);
      drag(0,1);
      results.push(copy(),preview.querySelectorAll('[data-selection-edges]').length);
      mouse(document.body,'mousedown');
      results.push(copy(),preview.querySelectorAll('[data-selection-edges]').length);
      document.body.textContent=encodeURIComponent(JSON.stringify(results));
      </script>`);
    const run=spawnSync(chrome,['--headless','--no-sandbox','--disable-gpu','--user-data-dir='+dir,'--dump-dom','file://'+file],{encoding:'utf8',timeout:20000});
    assert.equal(run.status,0,run.stderr);
    const expected = ['B','B\n2\n','| B |\n| --- |\n| 2 |\n|  |','| H |\n| --- |\n| A<br>B\\|C |','','','1\t2\n3\t','rgb(255, 255, 255)','rgb(217, 217, 217)',
      '1px','1px','0px','0px','rgb(0, 153, 102)','A\tB',2,'',0];
    assert.ok(run.stdout.includes(encodeURIComponent(JSON.stringify(expected))),run.stdout);
  } finally {rmSync(dir,{recursive:true,force:true});}
});
