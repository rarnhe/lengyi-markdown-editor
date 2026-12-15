import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import vm from 'node:vm';

const html = readFileSync('markdown-editor.html','utf8');
const code = html.split('// Preview table selection BEGIN')[1].split('// Preview table selection END')[0];
const api = vm.runInNewContext(code.split('let previewAnchor')[0] + '({previewTableRange,previewTableText})');
const table = {tHead:{}, rows:[]};
for (const data of [['A','B','C'],['1','甲',''],['2','','乙\n丙']]) {
  const row = {rowIndex:table.rows.length, parentElement:table.rows.length ? {} : table.tHead};
  row.cells = data.map((innerText,cellIndex)=>({innerText, cellIndex, parentElement:row, closest:()=>table}));
  table.rows.push(row);
}
const [header, first, last] = table.rows.map(row=>row.cells);
const copy = (a,b)=>api.previewTableText(api.previewTableRange(a,b));
test('header selects entire columns including blank values',()=>{
  assert.equal(copy(header[1],header[1]),'B\n甲\n');
  assert.equal(copy(header[2],header[1]),'B\tC\n甲\t\n\t乙 丙');
});
test('reversed body drag keeps row order and empty cells',()=>{
  assert.equal(copy(last[2],first[1]),'甲\t\n\t乙 丙');
  assert.equal(copy(header[0],first[0]),'A\n1');
});

test('Chrome handles preview gestures and copy events', t=>{
  const chrome = ['google-chrome','chromium'].find(bin=>spawnSync(bin,['--version']).status===0);
  if (!chrome && !process.env.GITHUB_ACTIONS) return t.skip('Chrome unavailable');
  assert.ok(chrome);
  const dir = mkdtempSync(join(tmpdir(),'preview-test-'));
  try {
    const file = join(dir,'test.html');
    writeFileSync(file,`<!doctype html><meta charset="utf-8"><div id="preview" tabindex="-1">
      <table><thead><tr><th>A</th><th>B</th></tr></thead>
      <tbody><tr><td>1</td><td><b>2</b></td></tr><tr><td>3</td><td></td></tr></tbody></table></div>
      <script>
      const preview=document.querySelector('#preview'), columnMode=false;
      ${code}
      const mouse=(el,type,mods={})=>el.dispatchEvent(new MouseEvent(type,{bubbles:true,cancelable:true,...mods}));
      const key=key=>preview.dispatchEvent(new KeyboardEvent('keydown',{key}));
      const copy=()=>{
        const data=new DataTransfer();
        document.activeElement.dispatchEvent(new ClipboardEvent('copy',{clipboardData:data,bubbles:true,cancelable:true}));
        return data.getData('text/plain');
      };
      const cells=preview.querySelectorAll('th,td');
      mouse(cells[1],'mousedown',{altKey:true,shiftKey:true});
      mouse(cells[1],'mouseup');
      const results=[copy()];
      key('ArrowLeft');
      results.push(copy());
      key('Escape');
      results.push(preview.querySelectorAll('.table-selected').length);
      mouse(cells[5],'mousedown',{altKey:true,shiftKey:true});
      mouse(cells[2],'mousemove');
      mouse(cells[2],'mouseup');
      results.push(copy());
      mouse(document.body,'mousedown');
      results.push(copy());
      document.body.textContent=JSON.stringify(results);
      </script>`);
    const run=spawnSync(chrome,['--headless','--no-sandbox','--disable-gpu','--user-data-dir='+dir,'--dump-dom','file://'+file],{encoding:'utf8',timeout:20000});
    assert.equal(run.status,0,run.stderr);
    assert.ok(run.stdout.includes(JSON.stringify(['B\n2\n','A\tB\n1\t2\n3\t',0,'1\t2\n3\t',''])),run.stdout);
  } finally {rmSync(dir,{recursive:true,force:true});}
});
