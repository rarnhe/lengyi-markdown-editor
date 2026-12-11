import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';

const root=process.argv[2];
if(!root) throw new Error('Usage: node scripts/build-standalone.mjs <node_modules>');
const read=p=>readFileSync(join(root,p),'utf8');
const safe=s=>s.replace(/<\/script/gi,'<\\/script');
let html=readFileSync('markdown-editor.html','utf8');
function replace(a,b){
  if(!html.includes(a)) throw new Error('Missing anchor '+a);
  html=html.replace(a,()=>b);
}

const css=read('katex/dist/katex.min.css').replace(/url\(([^)]+)\)/g,(_,u)=>{
  const p=u.replace(/['"]/g,'');
  if(!/^fonts\/[\w.-]+$/.test(p)) throw new Error('Unexpected KaTeX asset: '+p);
  const bytes=readFileSync(join(root,'katex/dist',p)).toString('base64');
  return 'url(data:font/'+p.split('.').pop()+';base64,'+bytes+')';
});
const cssLink='<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/katex.min.css">';
replace(cssLink,'<style id="offline-katex-css">'+css+'</style>');
const expression=id=>'

for(const [id,url,path] of [
  ['offline-marked','https://cdn.jsdelivr.net/npm/marked/marked.min.js','marked/lib/marked.umd.js'],
  ['offline-dom-image','https://cdn.jsdelivr.net/npm/dom-to-image-more@3.5.0/dist/dom-to-image-more.min.js','dom-to-image-more/dist/dom-to-image-more.min.js'],
  ['offline-katex','https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/katex.min.js','katex/dist/katex.min.js'],
  ['offline-katex-auto','https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/contrib/auto-render.min.js','katex/dist/contrib/auto-render.min.js'],
  ['offline-mermaid','https://cdn.jsdelivr.net/npm/mermaid@10/dist/mermaid.min.js','mermaid/dist/mermaid.min.js'],
  ['offline-i18n','i18n.js',null]
]){
  const tag='<script src="'+url+'"></script>';
  const content=path?read(path):readFileSync('i18n.js','utf8');
  replace(tag,'<script id="'+id+'">'+safe(content)+'</script>');
  replace(tag+'

const licenses=['marked','katex','mermaid','dom-to-image-more'].map(name=>{
  for(const file of ['LICENSE','LICENSE.md','LICENSE.txt']){
    try{return name+'\n'+read(name+'/'+file);}catch{}
  }
  throw new Error('Missing license '+name);
}).join('\n\n');
replace('</head>','<script type="text/plain" id="offline-licenses">'+safe(licenses)+'</script>\n</head>');
mkdirSync('dist',{recursive:true});
writeFileSync('dist/markdown-editor.html',html);
console.log('Standalone HTML bytes:',Buffer.byteLength(html));
+'{document.getElementById("'+id+'").outerHTML}';
replace(cssLink,expression('offline-katex-css'));

for(const [id,url,path] of [
  ['offline-marked','https://cdn.jsdelivr.net/npm/marked/marked.min.js','marked/lib/marked.umd.js'],
  ['offline-dom-image','https://cdn.jsdelivr.net/npm/dom-to-image-more@3.5.0/dist/dom-to-image-more.min.js','dom-to-image-more/dist/dom-to-image-more.min.js'],
  ['offline-katex','https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/katex.min.js','katex/dist/katex.min.js'],
  ['offline-katex-auto','https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/contrib/auto-render.min.js','katex/dist/contrib/auto-render.min.js'],
  ['offline-mermaid','https://cdn.jsdelivr.net/npm/mermaid@10/dist/mermaid.min.js','mermaid/dist/mermaid.min.js'],
  ['offline-i18n','i18n.js',null]
]){
  const tag='<script src="'+url+'"></script>';
  const content=path?read(path):readFileSync('i18n.js','utf8');
  replace(tag,'<script id="'+id+'">'+safe(content)+'</script>');
}

const licenses=['marked','katex','mermaid','dom-to-image-more'].map(name=>{
  for(const file of ['LICENSE','LICENSE.md','LICENSE.txt']){
    try{return name+'\n'+read(name+'/'+file);}catch{}
  }
  throw new Error('Missing license '+name);
}).join('\n\n');
replace('</head>','<script type="text/plain" id="offline-licenses">'+safe(licenses)+'</script>\n</head>');
mkdirSync('dist',{recursive:true});
writeFileSync('dist/markdown-editor.html',html);
console.log('Standalone HTML bytes:',Buffer.byteLength(html));
+"{'</scr' + 'ipt>'}",expression(id));
}

const licenses=['marked','katex','mermaid','dom-to-image-more'].map(name=>{
  for(const file of ['LICENSE','LICENSE.md','LICENSE.txt']){
    try{return name+'\n'+read(name+'/'+file);}catch{}
  }
  throw new Error('Missing license '+name);
}).join('\n\n');
replace('</head>','<script type="text/plain" id="offline-licenses">'+safe(licenses)+'</script>\n</head>');
mkdirSync('dist',{recursive:true});
writeFileSync('dist/markdown-editor.html',html);
console.log('Standalone HTML bytes:',Buffer.byteLength(html));
+'{document.getElementById("'+id+'").outerHTML}';
replace(cssLink,expression('offline-katex-css'));

for(const [id,url,path] of [
  ['offline-marked','https://cdn.jsdelivr.net/npm/marked/marked.min.js','marked/lib/marked.umd.js'],
  ['offline-dom-image','https://cdn.jsdelivr.net/npm/dom-to-image-more@3.5.0/dist/dom-to-image-more.min.js','dom-to-image-more/dist/dom-to-image-more.min.js'],
  ['offline-katex','https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/katex.min.js','katex/dist/katex.min.js'],
  ['offline-katex-auto','https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/contrib/auto-render.min.js','katex/dist/contrib/auto-render.min.js'],
  ['offline-mermaid','https://cdn.jsdelivr.net/npm/mermaid@10/dist/mermaid.min.js','mermaid/dist/mermaid.min.js'],
  ['offline-i18n','i18n.js',null]
]){
  const tag='<script src="'+url+'"></script>';
  const content=path?read(path):readFileSync('i18n.js','utf8');
  replace(tag,'<script id="'+id+'">'+safe(content)+'</script>');
}

const licenses=['marked','katex','mermaid','dom-to-image-more'].map(name=>{
  for(const file of ['LICENSE','LICENSE.md','LICENSE.txt']){
    try{return name+'\n'+read(name+'/'+file);}catch{}
  }
  throw new Error('Missing license '+name);
}).join('\n\n');
replace('</head>','<script type="text/plain" id="offline-licenses">'+safe(licenses)+'</script>\n</head>');
mkdirSync('dist',{recursive:true});
writeFileSync('dist/markdown-editor.html',html);
console.log('Standalone HTML bytes:',Buffer.byteLength(html));
