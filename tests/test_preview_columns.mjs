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

const {previewScrollStep:step} = vm.runInNewContext(
  code.slice(code.indexOf('function previewScrollStep'),code.indexOf('function scrollPreviewSelection')) +
  '({previewScrollStep})');
test('drag scroll accelerates near either edge and stays inside the source table',()=>{
  const delta=y=>step(y,100,500,-100,700,16);
  assert.equal(delta(250),0);
  assert.ok(delta(499)>delta(480) && delta(480)>0);
  assert.equal(delta(101),-delta(499));
  assert.equal(delta(600),delta(500));
  assert.equal(step(500,100,500,0,503,16),3);
  assert.equal(step(100,100,500,98,550,16),-2);
  assert.ok(step(100,100,500,100,550,16)===0);
  assert.equal(step(500,100,500,0,499,16),0);
});

test('Chrome handles light/dark table borders, preview focus, rounded selection corners, edge scrolling, preview gestures, single-column paste and HTML tables', t=>{
  const chrome = ['google-chrome','chromium'].find(bin=>spawnSync(bin,['--version']).status===0);
  if (!chrome && !process.env.GITHUB_ACTIONS) return t.skip('Chrome unavailable');
  assert.ok(chrome);
  const dir = mkdtempSync(join(tmpdir(),'preview-test-'));
  try {
    const file = join(dir,'test.html');
    writeFileSync(file,`<!doctype html><meta charset="utf-8"><style>${css} #preview{--accent:#009966;outline:2px solid black}</style><div class="preview-content" id="preview" tabindex="-1">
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
        mouse(cells[b],'mousemove',{buttons:1});
        mouse(cells[b],'mouseup');
      };
      const table=preview.querySelector('table');
      const results=[];
      const outlineChecks=[];
      const perimeter=color=>{
        const style=getComputedStyle(table);
        return style.borderCollapse==='separate' && style.borderSpacing.split(' ').every(v=>v==='0px') &&
          ['Top','Right','Bottom','Left'].every(side=>
            style['border'+side+'Width']==='1px' && style['border'+side+'Style']==='solid' &&
            style['border'+side+'Color']===color) &&
          ['TopLeft','TopRight','BottomLeft','BottomRight'].every(corner=>
            style['border'+corner+'Radius']==='6px');
      };
      const gray=getComputedStyle(cells[2]).borderTopColor;
      outlineChecks.push(perimeter(gray),getComputedStyle(cells[0]).borderTopWidth==='0px',
        getComputedStyle(cells[2]).borderTopWidth==='1px',
        getComputedStyle(cells[3]).borderLeftWidth==='1px',
        getComputedStyle(cells[5]).borderBottomWidth==='0px');
      const frame=i=>getComputedStyle(cells[i],'::after');
      drag(1,1);
      const visuals=[document.activeElement===preview,getComputedStyle(preview).outlineStyle,
        frame(1).borderTopRightRadius,frame(1).borderBottomRightRadius];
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
      visuals.push(borders.borderTopLeftRadius);
      drag(5,0);
      outlineChecks.push(perimeter('rgb(0, 153, 102)'),frame(0).content==='none');
      drag(0,1);
      outlineChecks.push(perimeter(gray),frame(0).content!=='none');
      visuals.push(frame(0).borderTopLeftRadius,frame(1).borderTopRightRadius);
      drag(4,5);
      visuals.push(
        frame(4).borderBottomLeftRadius,frame(5).borderBottomRightRadius,
        frame(4).top,frame(4).left,frame(5).bottom,frame(5).right);
      drag(0,1);
      results.push(copy(),preview.querySelectorAll('[data-selection-edges]').length);
      mouse(document.body,'mousedown');
      results.push(copy(),preview.querySelectorAll('[data-selection-edges]').length);
      outlineChecks.push(perimeter(gray));
      document.documentElement.dataset.theme='dark';
      const darkGray=getComputedStyle(cells[2]).borderTopColor;
      outlineChecks.push(darkGray!==gray && perimeter(darkGray));
      drag(0,5);
      outlineChecks.push(perimeter('rgb(0, 153, 102)'));
      mouse(document.body,'mousedown');
      outlineChecks.push(perimeter(darkGray));
      delete document.documentElement.dataset.theme;
      document.body.dataset.perimeter=outlineChecks.join(',');
      // The fixture always supplies an outline so its restoration is observable
      // even when headless Chrome has no focused OS window.
      visuals.push(preview.querySelector('.table-anchor')===null);
      preview.blur();
      preview.focus({preventScroll:true});
      visuals.push(document.activeElement===preview,getComputedStyle(preview).outlineStyle);
      document.body.dataset.visuals=visuals.join(',');
      // Advance frames deterministically, using Chrome's actual layout and hit testing.
      let pending=null, clock=0;
      window.requestAnimationFrame=fn=>{pending=fn;return 1;};
      window.cancelAnimationFrame=()=>{pending=null;};
      const advance=n=>{
        for(let i=0;i<n && pending;i++){
          const run=pending;
          pending=null;
          run(clock+=16);
        }
      };
      preview.style.cssText='height:160px;width:400px;flex:none;position:fixed;top:40px;left:30px;overflow:auto';
      for(let i=0;i<40;i++){
        const row=table.insertRow();
        row.insertCell().textContent='row'+i;
        row.insertCell().textContent='value'+i;
      }
      const extra=document.createElement('div');
      extra.style.height='600px';
      preview.append(extra);
      const pane=preview.getBoundingClientRect();
      const clientX=cells[1].getBoundingClientRect().left+15;
      const move=clientY=>mouse(document.elementFromPoint(clientX,clientY),'mousemove',{buttons:1,clientX,clientY});
      mouse(cells[1],'mousedown',{buttons:1});
      move(pane.bottom-2);
      advance(20);
      const halfway=preview.scrollTop;
      const partial=copy();
      results.push(halfway>0,partial.includes('value1'),!partial.includes('row'));
      move(pane.top+80);
      advance(4);
      results.push(preview.scrollTop===halfway,pending===null);
      move(pane.bottom+3);
      advance(300);
      results.push(copy().endsWith('value39'),pending===null,
        Math.abs(table.getBoundingClientRect().bottom-pane.bottom)<=1);
      move(pane.top+1);
      advance(15);
      results.push(preview.scrollTop>halfway && !copy().endsWith('value39'));
      mouse(document.body,'mouseup');
      const stopped=preview.scrollTop;
      const retained=copy();
      advance(10);
      results.push(pending===null,preview.scrollTop===stopped,retained.length>0 && copy()===retained);
      mouse(previewHead,'mousedown',{buttons:1});
      move(pane.top+1);
      advance(2);
      window.dispatchEvent(new Event('blur'));
      results.push(pending===null,preview.scrollTop<stopped);
      document.body.textContent=encodeURIComponent(JSON.stringify(results));
      </script>`);
    const run=spawnSync(chrome,['--headless','--no-sandbox','--disable-gpu','--user-data-dir='+dir,'--dump-dom','file://'+file],{encoding:'utf8',timeout:20000});
    assert.equal(run.status,0,run.stderr);
    assert.ok(run.stdout.includes('data-perimeter="'+Array(13).fill(true).join(',')+'"'),run.stdout);
    assert.ok(run.stdout.includes('data-visuals="true,none,6px,0px,0px,6px,6px,6px,6px,0px,0px,0px,0px,true,true,solid"'),run.stdout);
    const expected = ['B','B\n2\n','| B |\n| --- |\n| 2 |\n|  |','| H |\n| --- |\n| A<br>B\\|C |','','','1\t2\n3\t','rgb(255, 255, 255)','rgb(217, 217, 217)',
      '1px','1px','0px','0px','rgb(0, 153, 102)','A\tB',2,'',0, ...Array(14).fill(true)];
    assert.ok(run.stdout.includes(encodeURIComponent(JSON.stringify(expected))),run.stdout);
  } finally {rmSync(dir,{recursive:true,force:true});}
});
