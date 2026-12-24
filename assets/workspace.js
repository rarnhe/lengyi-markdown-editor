// A document is identified by its root handle and its relative path, never by basename.
function createFolderEditor() {
  const byId = id => document.getElementById(id);
  const toggle = byId('folder-toggle'), menu = byId('files-menu');
  const filter = byId('file-filter'), list = byId('file-list');
  const folderIcon = toggle.innerHTML;
  const access = {mode:'readwrite'};
  const files = new Map(), cache = new Map(), positions = new Map();
  let root, current, disconnected = false, dirty = false, generation = 0;
  let queue = Promise.resolve(), pending = 0, sessionStored = false;
  const stamp = file => file.size + ':' + file.lastModified;
  const pathOf = (entry, name) => entry.path.slice(0, entry.path.lastIndexOf('/')+1) + name;
  const position = () => [editor.selectionStart, editor.selectionEnd, editor.scrollTop, preview.scrollTop];
  const active = () => !!current;
  const usesStore = () => !!current || sessionStored || imageDataMap.size > 0;
  const error = message => { throw new Error(message); };

  // The draft contains complete Markdown. Old split records migrate on the next backup.
  let dbPromise, writes = Promise.resolve();
  function database() {
    if (!dbPromise) dbPromise = new Promise((resolve,reject) => {
      const req = indexedDB.open('lengyi-workspace',1);
      req.onupgradeneeded = () => req.result.createObjectStore('session');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }
  function backup() {
    const draft = {root, path:current?.path, version:current?.version, dirty,
      name:committedFilename, markdown:getMarkdown(), position:position()};
    writes = writes.then(async () => {
      const db = await database();
      await new Promise((resolve,reject) => {
        const tx = db.transaction('session','readwrite');
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
        const store = tx.objectStore('session');
        try {
          store.clear();
          store.put(draft,'active');
        } catch (e) { tx.abort(); reject(e); }
      });
      sessionStored = true;
      localStorage.setItem('folder-session','1');
      localStorage.removeItem(STORAGE_KEY);
      return true;
    }).catch(e => { console.warn(e); showToast(t('toastBrowserBackupFailed')); return false; });
    return writes;
  }
  async function readDraft() {
    const db = await database();
    return new Promise((resolve,reject) => {
      const tx = db.transaction('session'), store = tx.objectStore('session');
      const request = store.get('active'), images = new Map();
      tx.onabort = () => reject(tx.error);
      request.onsuccess = () => {
        for (const marker of request.result?.markers || []) {
          const payload = store.get(marker);
          payload.onsuccess = () => images.set(marker,payload.result);
        }
      };
      tx.oncomplete = () => {
        const draft = request.result;
        if (draft?.markdown != null) {
          resolve(read(new Blob([draft.markdown])).then(data=>({...draft,text:data.text,images:data.images})));
        } else {
          if ([...images.values()].some(v=>!v)) return reject(new Error('旧草稿缺少图片数据'));
          resolve({...draft,images});
        }
      };
    });
  }
  function refreshTitle() {
    filenameInput.value = displayMarkdownFilename(committedFilename);
    filenameInput.title = committedFilename;
    updateFilenameWidth();
    syncDocumentTitle();
    if (!root) toggle.innerHTML = folderIcon;
    else toggle.textContent = (disconnected ? '↻ ' : '') + (current?.path || root.name) + ' ▾';
    toggle.title = disconnected ? '恢复文件夹授权' : current?.path || root?.name || '选择 Markdown 文件夹';
  }
  function run(action) {
    pending++;
    editor.readOnly = filenameInput.readOnly = true;
    queue = queue.then(action).catch(e => {
      if (e.name !== 'AbortError') showToast(e.message || String(e));
      refreshTitle();
    }).finally(() => {
      if (!--pending) editor.readOnly = filenameInput.readOnly = false;
    });
    return queue;
  }
  function remember() {
    if (!current) return;
    flushHistoryBeforeTraversal();
    positions.set(current.path,position());
    cache.delete(current.path);
    cache.set(current.path,{version:current.version,text:editor.value,images:snapshotHistoryImageData(),
      historyStack,historyIndex,number:imageMarkerNumber,reverse:new Map(imageMarkerByData)});
    trim();
  }
  function trim() {
    let bytes = 0, count = 0;
    for (const [key,item] of [...cache].reverse()) {
      bytes += item.text.length * 2;
      for (const payload of (item.reverse?.keys() || item.images.values())) bytes += payload.length * 2;
      if (++count > 6 || bytes > 64*1024*1024) cache.delete(key);
    }
  }
  function display(entry, data, name, pos) {
    ++documentEditRevision;
    clearTimeout(saveTimer);
    clearTimeout(historyTimer);
    clearTimeout(editorPreviewTimer);
    setColumnMode(false);
    current = entry;
    currentMarkdownFileHandle = entry?.handle || null;
    currentMarkdownHandleFilename = entry?.handle?.name || null;
    committedFilename = name;
    dirty = !!data.dirty;
    imageDataCollapsed = true;
    imageDataMap.clear();
    imageMarkerByData.clear();
    imageMarkerNumber = data.number || 0;
    for (const [value,key] of data.reverse || []) imageMarkerByData.set(value,key);
    for (const [key,value] of data.images) {
      imageDataMap.set(key,value);
      imageMarkerByData.set(value,key);
      imageMarkerNumber = Math.max(imageMarkerNumber,Number(key.match(/#(\d+)/)[1]));
    }
    editor.value = data.text;
    historyStack = data.historyStack || [createHistorySnapshot()];
    historyIndex = data.historyIndex ?? 0;
    lastHistoryText = editor.value;
    setDocumentImportTime(!!entry);
    refreshTitle();
    updatePreview();
    updateCount();
    const [a,b,y,z] = pos || [0,0,0,0];
    editor.setSelectionRange(a,b);
    editor.scrollTop = y;
    preview.scrollTop = z;
  }
  // Worker source is embedded in both builds. File objects are passed directly.
  async function parse(file) {
    const images = new Map(), reverse = new Map();
    const text = (await file.text()).replace(/data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+/gi,value => {
      if (value.length < 128) return value;
      if (!reverse.has(value)) {
        const key = '⟦Base64图片#' + (images.size+1) + '已折叠⟧';
        reverse.set(value,key);
        images.set(key,value);
      }
      return reverse.get(value);
    });
    return {version:file.size+':'+file.lastModified,text,images};
  }
  async function read(file) {
    if (!window.Worker || file.size < 131072) return parse(file);
    const code = 'onmessage=async e=>postMessage(await ('+parse.toString()+')(e.data))';
    const url = URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
    let worker;
    try {
      worker = new Worker(url);
      return await new Promise((resolve,reject) => {
        worker.onmessage = e => resolve(e.data);
        worker.onerror = reject;
        worker.postMessage(file);
      });
    } catch { return parse(file); }
    finally { worker?.terminate(); URL.revokeObjectURL(url); }
  }
  async function assertUnchanged(entry) {
    const handle = await entry.parent.getFileHandle(entry.handle.name);
    if (!await handle.isSameEntry(entry.handle) || stamp(await handle.getFile()) !== entry.version)
      error('文件已在外部修改，已保留当前编辑内容');
  }
  async function write(handle, text) {
    const stream = await handle.createWritable();
    try {
      await stream.write(text);
      await stream.close();
    } catch (e) { await stream.abort().catch(()=>{}); throw e; }
  }
  async function flush(force=false) {
    if (!current || (!dirty && !force)) return;
    if (!current.handle) error('请先恢复目录授权或找回原文件');
    await assertUnchanged(current);
    const revision = documentEditRevision;
    await write(current.handle,getMarkdown());
    current.version = stamp(await current.handle.getFile());
    if (revision !== documentEditRevision) error('写入期间内容发生变化，请重试');
    dirty = false;
    cache.delete(current.path);
    await backup();
  }
  async function rename(name) {
    if (/[\\/:*?"<>|\x00-\x1f]/.test(name) || /^\.+(md|markdown)$/i.test(name)) error('文件名无效');
    if (!current.handle) error('请先恢复目录授权');
    const {parent,handle,path} = current;
    if (name === handle.name) return;
    try { await parent.getFileHandle(name); error('目标文件已存在，未覆盖'); }
    catch (e) { if (e.name !== 'NotFoundError') throw e; }
    await flush();
    await assertUnchanged(current);
    const revision = documentEditRevision;
    let next;
    if (typeof handle.move === 'function') {
      try { await handle.move(name); next = handle; }
      catch (e) { if (!['NotSupportedError','NotAllowedError','InvalidModificationError'].includes(e.name)) throw e; }
    }
    if (!next) {
      const source = await handle.getFile();
      next = await parent.getFileHandle(name,{create:true});
      if ((await next.getFile()).size || await next.isSameEntry(handle)) error('目标冲突，已保留原文件');
      await write(next,source);
      const copy = await next.getFile();
      if (copy.size !== source.size) error('文件长度不一致，已保留原文件');
      for (let i=0;i<source.size;i+=1048576) {
        const bytes = async f => new Uint8Array(await f.slice(i,i+1048576).arrayBuffer());
        const [a,b] = await Promise.all([bytes(source),bytes(copy)]);
        if (a.some((v,j)=>v!==b[j])) error('文件校验失败，已保留原文件');
      }
      await assertUnchanged(current);
      if (revision !== documentEditRevision) error('内容已变化，已保留原文件');
      await parent.removeEntry(handle.name);
    }
    files.delete(path);
    cache.delete(path);
    positions.delete(path);
    current = {path:pathOf(current,name),parent,handle:next,version:stamp(await next.getFile())};
    files.set(current.path,current);
    currentMarkdownFileHandle = next;
    committedFilename = currentMarkdownHandleFilename = name;
    refreshTitle();
    await backup();
  }
  async function createDocument() {
    const name = committedFilename;
    if (files.has(name)) error('目录中已有同名文件，请先修改草稿文件名');
    try { await root.getFileHandle(name); error('目标已存在'); }
    catch (e) { if (e.name !== 'NotFoundError') throw e; }
    const handle = await root.getFileHandle(name,{create:true});
    const file = await handle.getFile();
    if (file.size) error('目标文件已存在');
    current = {handle,path:name,parent:root,version:stamp(file)};
    files.set(name,current);
    currentMarkdownFileHandle = handle;
    currentMarkdownHandleFilename = name;
    refreshTitle();
    await flush(true);
  }
  async function open(path) {
    if (current?.path === path && current.handle) return;
    const entry = files.get(path);
    if (!entry) return;
    const revision = documentEditRevision;
    if (dirty && !current) {
      if (currentMarkdownFileHandle) {
        await saveMarkdown();
        if (dirty) error('当前文件尚未保存');
        return open(path);
      }
      if (!confirm('当前草稿尚未关联文件，是否将它保存到所选目录后再切换？')) return;
      await createDocument();
    }
    await flush();
    const file = await entry.handle.getFile();
    const cached = cache.get(path);
    const data = cached?.version === stamp(file) ? cached : await read(file);
    if (revision !== documentEditRevision) error('编辑内容已更新，请重新切换');
    remember();
    cache.delete(path);
    display({...entry,version:data.version},data,file.name,positions.get(path));
    await backup();
    warm();
  }
  let warming = false;
  function warm() {
    if (warming) return;
    warming = true;
    const token = generation;
    const idle = window.requestIdleCallback || (cb=>setTimeout(cb,100));
    idle(async () => {
      try {
        if (dirty || token !== generation) return;
        const names = sorted();
        const start = names.indexOf(current?.path);
        for (let i=1;i<=Math.min(2,names.length-1);i++) {
          const path = names[(start+i)%names.length];
          if (cache.has(path) || dirty || pending || token !== generation) continue;
          const file = await files.get(path).handle.getFile();
          if (file.size > 2*1024*1024) continue;
          const data = await read(file);
          if (generation === token && path !== current?.path && !cache.has(path)) cache.set(path,data);
          trim();
        }
      } catch { /* A missing prefetch target is checked on demand. */ }
      finally { warming = false; }
    });
  }
  const collator = new Intl.Collator(undefined,{numeric:true});
  const sorted = () => [...files.keys()].sort(collator.compare);
  async function scan(dir) {
    const found = new Map();
    async function visit(parent,prefix) {
      for await (const handle of parent.values()) {
        const path = prefix + handle.name;
        if (handle.kind === 'directory') await visit(handle,path+'/');
        else if (/\.(md|markdown)$/i.test(path)) found.set(path,{parent,handle,path});
      }
    }
    await visit(dir,'');
    return found;
  }
  function install(dir,found) {
    ++generation;
    root = dir;
    files.clear();
    cache.clear();
    positions.clear();
    for (const [path,item] of found) files.set(path,item);
    disconnected = false;
    refreshTitle();
  }
  async function connect(dir) {
    const found = await scan(dir);
    await flush();
    if (current && !dirty) {
      current = null;
      currentMarkdownFileHandle = currentMarkdownHandleFilename = null;
    }
    install(dir,found);
    if (!dirty && found.size) await open(sorted()[0]);
    else {
      await backup();
      showMenu();
    }
  }
  async function reconnect(dir) {
    install(dir,await scan(dir));
    if (current) {
      const entry = files.get(current.path);
      if (!entry) { disconnected = true; refreshTitle(); error('原文件已移动，草稿已保留'); }
      const file = await entry.handle.getFile();
      if (stamp(file) !== current.version) {
        if (dirty) { disconnected = true; refreshTitle(); error('磁盘文件与草稿冲突，未覆盖'); }
        return open(entry.path);
      }
      Object.assign(current,entry);
      currentMarkdownFileHandle = entry.handle;
      currentMarkdownHandleFilename = entry.handle.name;
      warm();
    }
    refreshTitle();
  }
  async function restore() {
    if (!localStorage.getItem('folder-session')) {
      dirty = localStorage.getItem(STORAGE_KEY) !== null;
      return;
    }
    const revision = documentEditRevision;
    try {
      const draft = await readDraft();
      if (revision !== documentEditRevision || pending || draft.text == null) return;
      sessionStored = true;
      root = draft.root;
      disconnected = !!root;
      display(draft.path ? {path:draft.path,version:draft.version} : null,draft,draft.name,draft.position);
      if (root && await root.queryPermission(access) === 'granted' && !pending) {
        const dir = root;
        await run(()=>reconnect(dir));
      }
    } catch (e) { showToast(e.message); }
  }
  function detach() {
    if (!root && !current) return;
    generation++;
    current = root = null;
    disconnected = dirty = false;
    files.clear();
    cache.clear();
    positions.clear();
    refreshTitle();
  }
  function pick() {
    if (!window.showDirectoryPicker) return showToast('当前浏览器不支持选择文件夹，请使用 Chrome 或 Edge');
    const selection = window.showDirectoryPicker(access);
    return run(async()=>connect(await selection));
  }
  function hide() {
    menu.hidden = true;
    toggle.setAttribute('aria-expanded','false');
  }
  let matches = [], selected = 0;
  function draw() {
    const top = Math.max(0,Math.floor(list.scrollTop/32)-3);
    const rows = document.createElement('div');
    rows.style.height = matches.length*32+'px';
    rows.style.boxSizing = 'border-box';
    rows.style.paddingTop = top*32+'px';
    for (let i=top;i<Math.min(top+18,matches.length);i++) {
      const path = matches[i], button = document.createElement('button');
      button.textContent = (current?.path===path?'✓ ':'') + path;
      button.title = path;
      button.setAttribute('aria-current',String(current?.path===path));
      if (selected === i) button.style.background = 'var(--surface)';
      button.onclick = () => { hide(); void run(()=>open(path)); };
      rows.append(button);
    }
    if (!matches.length) rows.textContent = '未找到 Markdown 文件';
    if (!matches.length) rows.style.height = '32px';
    list.replaceChildren(rows);
  }
  function search() {
    matches = sorted().filter(path=>path.toLowerCase().includes(filter.value.toLowerCase()));
    selected = 0;
    list.scrollTop = 0;
    draw();
  }
  function showMenu() {
    const box = toggle.getBoundingClientRect();
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = '13px sans-serif';
    let width = 230;
    for (const key of files.keys()) width = Math.max(width,ctx.measureText(key).width+80);
    width = Math.min(width,innerWidth-24);
    menu.style.width = width+'px';
    menu.style.left = Math.max(8,Math.min(innerWidth-width-10,box.x+(box.width-width)/2))+'px';
    menu.style.top = box.bottom+5+'px';
    menu.hidden = false;
    toggle.setAttribute('aria-expanded','true');
    filter.value = '';
    search();
    filter.focus();
  }
  toggle.onclick = () => {
    if (!menu.hidden) return hide();
    if (!root) return pick();
    if (disconnected && !files.size) {
      const dir = root;
      const permission = dir.requestPermission(access);
      return run(async()=>{
        if (await permission !== 'granted') return showMenu();
        await reconnect(dir);
        showMenu();
      });
    }
    showMenu();
  };
  byId('choose-folder').onclick = () => { hide(); pick(); };
  filter.oninput = search;
  list.onscroll = draw;
  menu.onkeydown = e => {
    if (e.isComposing) return;
    if (e.key === 'Escape') { hide(); toggle.focus(); }
    if (e.target !== filter || !matches.length) return;
    if (e.key === 'Enter') { const path = matches[selected]; hide(); void run(()=>open(path)); }
    if (['ArrowDown','ArrowUp'].includes(e.key)) {
      e.preventDefault();
      selected = Math.min(matches.length-1,Math.max(0,selected+(e.key==='ArrowDown'?1:-1)));
      list.scrollTop = Math.max(0,selected*32-list.clientHeight/2);
      draw();
    }
  };
  document.addEventListener('pointerdown',e=>{
    if (!menu.contains(e.target) && !toggle.contains(e.target)) hide();
  });
  window.addEventListener('resize',hide);
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden && usesStore()) void backup();
  });
  const observer = window.IntersectionObserver && new IntersectionObserver(entries=>{
    for (const item of entries) if (item.isIntersecting && item.target.isConnected) {
      observer.unobserve(item.target);
      loadImage(item.target);
    }
  },{root:preview,rootMargin:'150% 0px'});
  function loadImage(img) {
    const payload = imageDataMap.get('⟦Base64图片#'+img.dataset.folded+'已折叠⟧');
    if (payload) {
      img.src = getImageBlobUrl(payload);
      imageLinkPairs = {body:null,rows:null,pairs:[]};
      scheduleImageConnections();
    }
  }
  function materialize() {
    for (const img of preview.querySelectorAll('img[data-folded]:not([src])')) loadImage(img);
  }
  function observeImages() {
    observer?.disconnect();
    for (const img of preview.querySelectorAll('img[src^="md-image:"]')) {
      img.dataset.folded = img.getAttribute('src').slice(9);
      img.removeAttribute('src');
      img.decoding = 'async';
      if (observer) observer.observe(img);
      else loadImage(img);
    }
  }
  return {active,usesStore,backup,restore,detach,observeImages,materialize,
    changed(){dirty=true;},
    saved(){dirty=false;},
    canCreate:()=>root && !current && !currentMarkdownFileHandle && !disconnected,
    create:()=>run(createDocument),
    save:()=>run(async()=>{await flush(true); showToast(t('toastSaved'));}),
    rename:name=>run(()=>rename(name)),
    importFile:(file,handle)=>run(async()=>{await flush();detach();loadFile(file,handle);})
  };
}
