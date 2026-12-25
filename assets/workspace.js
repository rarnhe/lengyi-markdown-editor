// The browser supplies only the filename, never a trusted absolute Documents path.
function localFolderName(url) {
  if (url.protocol !== 'file:') return '';
  try {
    const file = decodeURIComponent(url.pathname.split('/').pop());
    const name = file.replace(/\.html?$/i,'');
    return name !== file && !/^[. ]*$|[\\/\0]/.test(name) ? name : '';
  } catch { return ''; }
}

async function resolveDefaultDirectory(parent,name,ask) {
  if (parent.name === name) return parent;
  try { return await parent.getDirectoryHandle(name); }
  catch (e) {
    if (e.name !== 'NotFoundError') throw e;
    if (!ask(parent.name+'/'+name)) return null;
    return parent.getDirectoryHandle(name,{create:true});
  }
}

// A document is identified by its root handle and its relative path, never by basename.
function createFolderEditor() {
  const byId = id => document.getElementById(id);
  const toggle = byId('folder-toggle'), menu = byId('files-menu');
  const filter = byId('file-filter'), list = byId('file-list');
  const folderIcon = toggle.innerHTML;
  const defaultPath = defaultFolderName ? 'Documents/'+defaultFolderName : '';
  let defaultDir = null;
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
      const req = indexedDB.open('lengyi-workspace'+workspaceSuffix,2);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('session')) db.createObjectStore('session');
        db.createObjectStore('folders',{keyPath:'id',autoIncrement:true});
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }
  // Store granted directory handles independently of the replaceable draft.
  // Permissions remain browser-managed and are checked again on use.
  const known = [];
  async function loadFolders() {
    const db = await database();
    const rows = await new Promise((resolve,reject)=>{
      const request = db.transaction('folders').objectStore('folders').getAll();
      request.onsuccess = ()=>resolve(request.result);
      request.onerror = ()=>reject(request.error);
    });
    known.push(...rows);
    if (defaultPath) defaultDir = rows.find(row=>row.preferred)?.handle || null;
  }
  async function rememberFolder(handle,preferred=false) {
    if (!handle) return;
    try {
      let row;
      for (const item of known) {
        if (item.handle===handle || await item.handle.isSameEntry(handle).catch(()=>false)) {
          row=item;
          break;
        }
      }
      if (row && (!preferred || row.preferred)) return;
      const db = await database();
      const previous = preferred && known.find(item=>item.preferred);
      const record = {handle,preferred};
      if (row) record.id = row.id;
      await new Promise((resolve,reject)=>{
        const tx = db.transaction('folders','readwrite');
        const store = tx.objectStore('folders');
        tx.oncomplete = resolve;
        tx.onabort = ()=>reject(tx.error);
        if (previous) store.put({...previous,preferred:false});
        const request = store.put(record);
        request.onsuccess = ()=>{record.id=request.result;};
      });
      if (previous) previous.preferred=false;
      if (row) Object.assign(row,record);
      else known.push(record);
    } catch (e) { console.warn(e); showToast(t('toastBrowserBackupFailed')); }
  }

  function backup() {
    const draft = {root, defaultDir, path:current?.path, version:current?.version, dirty,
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
      localStorage.setItem(sessionKey,'1');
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
    syncDocumentTitle();
    toggle.classList.toggle('has-folder',!!root || !!defaultPath);
    if (!root && !defaultPath) toggle.innerHTML = folderIcon;
    else {
      const label = document.createElement('span');
      label.textContent = (disconnected ? '↻ ' : '') + (current?.path || root?.name || defaultPath);
      toggle.replaceChildren(label);
    }
    toggle.title = disconnected ? '恢复文件夹授权' : current?.path || root?.name || defaultPath || t('pickFolder');
    toggle.setAttribute('aria-label',toggle.title);
  }
  function run(action) {
    pending++;
    editor.readOnly = true;
    queue = queue.then(action).catch(e => {
      if (e.name !== 'AbortError') showToast(e.message || String(e));
      refreshTitle();
    }).finally(() => {
      if (!--pending) editor.readOnly = false;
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
  async function rename(path,name) {
    const editing = current?.path === path;
    const entry = editing ? current : files.get(path);
    if (/[\\/:*?"<>|\x00-\x1f]/.test(name) || /^\.+(md|markdown)$/i.test(name)) error('文件名无效');
    if (!entry?.handle) error('请先恢复目录授权');
    const {parent,handle} = entry;
    if (name === handle.name) return;
    if (editing) await flush();
    else entry.version = stamp(await handle.getFile());
    await requireUnused(parent,name);
    await assertUnchanged(entry);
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
      await assertUnchanged(entry);
      if (revision !== documentEditRevision) error('内容已变化，已保留原文件');
      await parent.removeEntry(handle.name);
    }
    const renamed = {path:pathOf(entry,name),parent,handle:next,version:stamp(await next.getFile())};
    files.delete(path);
    files.set(renamed.path,renamed);
    if (positions.has(path)) positions.set(renamed.path,positions.get(path));
    positions.delete(path);
    const cached = cache.get(path);
    if (cached?.version === entry.version) cache.set(renamed.path,{...cached,version:renamed.version});
    cache.delete(path);
    if (!editing) return;
    current = renamed;
    currentMarkdownFileHandle = next;
    committedFilename = currentMarkdownHandleFilename = name;
    refreshTitle();
    await backup();
  }
  async function createDocument() {
    const name = committedFilename;
    if (files.has(name)) error('目录中已有同名文件，请先在列表中重命名已有文件');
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
    const previousTitle = toggle.title;
    toggle.disabled = true;
    toggle.title = t('scanningFiles');
    toggle.setAttribute('aria-busy','true');
    try {
      await visit(dir,'');
      return found;
    } finally {
      toggle.removeAttribute('aria-busy');
      toggle.disabled = false;
      toggle.title = previousTitle;
    }
  }
  function install(dir,found) {
    ++generation;
    root = dir;
    widths.clear();
    files.clear();
    cache.clear();
    positions.clear();
    for (const [path,item] of found) files.set(path,item);
    disconnected = false;
    refreshTitle();
  }
  async function connect(dir,asDefault=false) {
    const found = await scan(dir);
    // Read the destination before detaching the original document. A denied
    // read or failed write leaves the old selection and draft intact.
    const revision = documentEditRevision;
    await flush();
    let entry, data;
    if (!dirty && found.size) {
      entry = found.get([...found.keys()].sort(collator.compare)[0]);
      data = await read(await entry.handle.getFile());
    }
    if (revision!==documentEditRevision) error('内容已变化，请重新选择文件夹');
    if (asDefault) defaultDir = dir;
    install(dir,found);
    if (entry) {
      display({...entry,version:data.version},data,entry.handle.name);
      warm();
    } else if (!dirty) display(null,{text:'',images:new Map()},t('filenameDefault'));
    await rememberFolder(dir,asDefault);
    await backup();
    if (!entry) showMenu();
  }
  async function reconnect(dir) {
    install(dir,await scan(dir));
    if (!current && !dirty && !editor.value && files.size) return open(sorted()[0]);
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
    refreshTitle();
    const revision = documentEditRevision;
    const changed = ()=>revision!==documentEditRevision || pending;
    try {
      await loadFolders().catch(e=>console.warn(e));
      const draft = localStorage.getItem(sessionKey) ? await readDraft() : null;
      if (changed()) return;
      if (draft?.text != null) {
        sessionStored = true;
        root = draft.root;
        if (defaultPath && !defaultDir) defaultDir = draft.defaultDir ||
          (root?.name===defaultFolderName ? root : null);
        // Migrate handles retained in sessions written before the registry.
        await rememberFolder(defaultDir,true);
        await rememberFolder(root);
        if (changed()) return;
        disconnected = !!root;
        display(draft.path ? {path:draft.path,version:draft.version} : null,draft,draft.name,draft.position);
      } else dirty = localStorage.getItem(STORAGE_KEY)!==null;

      const preserve = dirty || (draft && !draft.path && draft.text);
      const target = !preserve && defaultDir ? defaultDir : root;
      const baseline = documentEditRevision;
      if (target) {
        const granted = await target.queryPermission(access)==='granted';
        if (baseline!==documentEditRevision || pending) return;
        if (!granted) return showAccess(target);
        await run(async()=>{
          if (root && await root.isSameEntry(target)) await reconnect(root);
          else await connect(target,true);
        });
      }
      if (defaultPath && !defaultDir && !draft?.dirty && !dialog.open) showAccess();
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
  const accessDialog = byId('access-dialog');
  const allow = byId('access-allow'), recent = byId('known-folders');
  function showAccess(resume=null) {
    hide();
    byId('access-title').textContent = t(resume || (defaultPath && !defaultDir) ? 'folderAccess' : 'changeFolder');
    byId('access-path').textContent = resume ? (resume===defaultDir ? defaultPath : resume.name)
      : defaultDir ? '' : defaultPath;
    byId('access-note').textContent = t(defaultPath && !defaultDir && !resume ? 'folderScope' : 'chooseKnown');
    allow.hidden = !resume && (!defaultPath || !!defaultDir);
    allow.textContent = t(resume ? 'restoreFolder' : 'allowFolder');
    allow.onclick = ()=>resume ? reuse(resume,resume===defaultDir) : pick(true);
    recent.replaceChildren();
    for (const row of known) {
      const button = document.createElement('button');
      const name = row.preferred ? defaultPath : row.handle.name || '/';
      const duplicate = known.some(other=>other!==row && other.handle.name===row.handle.name);
      button.textContent = name + (duplicate ? ' · #'+row.id : '');
      button.onclick = ()=>reuse(row.handle,row.preferred);
      recent.append(button);
    }
    if (!accessDialog.open) accessDialog.showModal();
    (allow.hidden ? byId('access-browse') : allow).focus();
  }
  byId('access-cancel').onclick = ()=>accessDialog.close();
  byId('access-browse').onclick = ()=>pick(false);

  function reuse(dir,preferred) {
    accessDialog.close();
    // Start the permission check inside the click, before any scan or save.
    const permission = dir.queryPermission(access).then(state=>
      state==='granted' ? state : dir.requestPermission(access));
    return run(async()=>{
      if (await permission!=='granted') error(t('folderDenied'));
      if (root && await root.isSameEntry(dir)) {
        if (disconnected) await reconnect(dir);
        showMenu();
      } else await connect(dir,preferred);
    });
  }
  function pick(asDefault=false) {
    hide();
    accessDialog.close();
    if (!window.showDirectoryPicker) return showToast('请使用 Chrome 或 Edge 选择文件夹');
    const selection = window.showDirectoryPicker(asDefault
      ? {...access,startIn:'documents',id:'markdown-documents'} : access);
    return run(async()=>{
      const selected = await selection;
      const dir = asDefault ? await resolveDefaultDirectory(selected,defaultFolderName,
        path=>window.confirm(t('createFolder')+' '+path+'？')) : selected;
      if (!dir) return;
      if (await dir.queryPermission(access)!=='granted') error(t('folderDenied'));
      await connect(dir,asDefault);
    });
  }
  const renameAction = byId('rename-file'), dialog = byId('name-dialog');
  const stem = byId('name-stem'), extension = byId('name-extension');
  const message = byId('name-message'), submit = byId('name-submit');
  let targetPath = null, previousSelection, submitting = false;
  function fitName() {
    if (!dialog.open) return;
    dialog.style.width = '';
    stem.style.fontSize = '';
    stem.style.width = stem.style.transform = '';
    if (!targetPath) return;
    const ctx = document.createElement('canvas').getContext('2d');
    const style = getComputedStyle(stem);
    const size = parseFloat(style.fontSize);
    ctx.font = style.font || size+'px '+style.fontFamily;
    const textWidth = Math.ceil(ctx.measureText(stem.value).width) + 8;
    // Measure the actual dialog chrome, including the immutable suffix.
    const chrome = dialog.offsetWidth - stem.clientWidth;
    dialog.style.width = Math.min(innerWidth-24,Math.max(260,chrome+textWidth))+'px';
    if (textWidth > stem.clientWidth) {
      stem.style.fontSize = Math.max(10,Math.floor(size*(stem.clientWidth-4)/textWidth))+'px';
    }
    // At the viewport limit keep the caret and the complete basename visible.
    const available = stem.clientWidth;
    if (available && stem.scrollWidth > available) {
      const full = stem.scrollWidth + 6;
      stem.style.width = full+'px';
      stem.style.transform = 'scaleX('+(available/full)+')';
    }
    stem.scrollLeft = 0;
  }
  stem.addEventListener('input',fitName);
  window.addEventListener('resize',fitName);
  function askName(path = null) {
    if (pending || dialog.open) return;
    const entry = path && files.get(path);
    if (path && !entry) return;
    hide();
    targetPath = path;
    previousSelection = position();
    const fileName = entry ? entry.handle.name : '';
    stem.value = displayMarkdownFilename(fileName);
    extension.textContent = fileName.match(/\.(md|markdown)$/i)?.[0] || '.md';
    byId('name-label').textContent = t(entry ? 'renameFile' : 'newDocument');
    submit.textContent = t(entry ? 'renameFile' : 'createFile');
    const base = entry || current;
    message.textContent = base ? pathOf(base,'') : '';
    if (!entry && !current && !currentMarkdownFileHandle && needsSave()) {
      message.textContent = '创建前将先保存当前文档。取消保存可返回原文。';
    }
    dialog.showModal();
    fitName();
    stem.select();
  }
  function dismiss() {
    if (submitting) return;
    dialog.close();
    editor.focus({preventScroll:true});
    editor.setSelectionRange(previousSelection[0],previousSelection[1]);
  }
  byId('name-cancel').onclick = dismiss;
  dialog.oncancel = e => { e.preventDefault(); dismiss(); };
  function needsSave() {
    return dirty || (!currentMarkdownFileHandle && editor.value !== i18n[currentLang].welcomeDoc);
  }
  async function requireUnused(parent,name) {
    try { await parent.getFileHandle(name); }
    catch (e) { if (e.name === 'NotFoundError') return; throw e; }
    error('目标文件已存在，请换一个名称');
  }
  async function startBlank(name) {
    if (disconnected) error('请先恢复文件夹授权');
    const parent = current?.parent || root;
    const path = current ? pathOf(current,name) : name;
    if (parent) await requireUnused(parent,name);
    if (current) await flush();
    else if (needsSave()) {
      if (root && !currentMarkdownFileHandle) {
        if (name.toLowerCase() === committedFilename.toLowerCase()) error('新文档不能与原文同名');
        await createDocument();
      } else {
        if (!canSaveMarkdownToDisk()) error('请先导出原文并选择可写文件夹');
        const before = documentEditRevision;
        await saveMarkdown();
        if (before === documentEditRevision || dirty) error('原文未保存，已取消新建');
      }
    }
    let entry = null;
    if (parent) {
      await requireUnused(parent,name);
      const handle = await parent.getFileHandle(name,{create:true});
      const file = await handle.getFile();
      if (file.size) error('目标文件已存在，未覆盖');
      entry = {parent,handle,path,version:stamp(file)};
      files.set(path,entry);
    }
    remember();
    display(entry,{text:'',images:new Map()},name);
    await backup();
  }
  byId('name-form').onsubmit = e => {
    e.preventDefault();
    if (submitting) return;
    const base = displayMarkdownFilename(stem.value.trim()).trim();
    if (!base || /^\.+$/.test(base) || /[\\/:*?"<>|\x00-\x1f]/.test(base)) {
      message.textContent = '请输入有效的文件名';
      stem.focus();
      return;
    }
    const name = base + extension.textContent;
    submitting = submit.disabled = stem.disabled = true;
    void run(async()=>{
      try {
        if (targetPath) await rename(targetPath,name);
        else await startBlank(name);
        dialog.close();
        editor.focus({preventScroll:true});
      } catch (err) {
        message.textContent = err.message;
      } finally {
        submitting = submit.disabled = stem.disabled = false;
        if (dialog.open) stem.select();
      }
    });
  };
  const actions = byId('file-actions'), deleteAction = byId('delete-file');
  const removal = byId('delete-dialog'), confirmDelete = byId('delete-confirm');
  async function removeFile(entry) {
    const {path,parent,handle} = entry;
    const editing = current?.path === path;
    const paths = sorted(), index = paths.indexOf(path);
    if (index < 0) error('文件已不在列表中');
    const neighbor = paths[index+1] || paths[index-1];
    await assertUnchanged(entry);
    await parent.removeEntry(handle.name);
    ++generation;
    files.delete(path);
    cache.delete(path);
    positions.delete(path);
    if (!editing) return;

    // Detach the removed handle before doing any more asynchronous work.
    display(null,{text:'',images:new Map()},t('filenameDefault'));
    await backup();
    if (neighbor) await open(neighbor);
    else editor.focus();
  }
  function askDelete(path) {
    const entry = current?.path === path ? current : files.get(path);
    if (pending || !entry?.handle) return;
    hide();
    byId('delete-path').textContent = path;
    confirmDelete.disabled = true;
    removal.showModal();
    const snapshot = {...entry};
    confirmDelete.onclick = ()=>{
      confirmDelete.disabled = true;
      removal.close();
      void run(()=>removeFile(snapshot));
    };
    // Check a non-active file against its state at the time of the prompt.
    const token = confirmDelete.onclick;
    entry.handle.getFile().then(file=>{
      if (!removal.open || token !== confirmDelete.onclick) return;
      if (entry !== current) snapshot.version = stamp(file);
      confirmDelete.disabled = false;
    }).catch(e=>{
      if (!removal.open || token !== confirmDelete.onclick) return;
      removal.close();
      showToast(e.message);
    });
  }
  byId('delete-cancel').onclick = ()=>removal.close();
  function contextMenu(e,path) {
    e.preventDefault();
    if (pending) return;
    actions.hidden = false;
    actions.style.left = Math.max(4,Math.min(e.clientX,innerWidth-actions.offsetWidth-6))+'px';
    actions.style.top = Math.max(4,Math.min(e.clientY,innerHeight-actions.offsetHeight-6))+'px';
    renameAction.onclick = ()=>askName(path);
    deleteAction.onclick = ()=>askDelete(path);
    renameAction.focus({preventScroll:true});
  }
  actions.onkeydown = e=>{
    if (e.key === 'Escape') { actions.hidden=true; filter.focus(); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      (e.target===renameAction ? deleteAction : renameAction).focus();
    }
  };

  // Preserve selection and text before a native deletion, including cut and
  // word/line deletes whose actual range is only known after the input event.
  let deletion;
  editor.addEventListener('beforeinput',e=>{
    deletion = null;
    if (columnMode || e.isComposing || !e.inputType?.startsWith('delete') ||
        e.inputType==='deleteByDrag' || !editor.value || editor.readOnly) return;
    const [a,b] = position();
    if (e.cancelable && a===0 && b===editor.value.length) {
      e.preventDefault();
      e.stopImmediatePropagation();
      askName();
    } else deletion = {text:editor.value,a,b};
  },true);
  editor.addEventListener('input',e=>{
    const prior = deletion;
    deletion = null;
    if (!prior || editor.value || !e.inputType?.startsWith('delete')) return;
    e.stopImmediatePropagation();
    editor.value = prior.text;
    editor.setSelectionRange(prior.a,prior.b);
    askName();
  },true);

  function hide() {
    actions.hidden = true;
    menu.hidden = true;
    toggle.setAttribute('aria-expanded','false');
  }
  let menuPaths = [], matches = [], selected = 0;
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
      button.oncontextmenu = e=>contextMenu(e,path);
      button.onclick = () => { hide(); void run(()=>open(path)); };
      rows.append(button);
    }
    if (!matches.length) {
      const empty = document.createElement('button');
      empty.disabled = true;
      empty.textContent = t('noMarkdown');
      rows.style.height = '32px';
      rows.append(empty);
    }
    list.replaceChildren(rows);
  }
  const measure = document.createElement('canvas').getContext('2d');
  const widths = new Map();
  let measuredFont;
  function fitMenu() {
    const box = toggle.getBoundingClientRect();
    const style = getComputedStyle(list.querySelector('button'));
    const font = style.font || style.fontSize+' '+style.fontFamily;
    if (measuredFont !== font) {
      measuredFont = font;
      measure.font = font;
      widths.clear();
    }
    function widthOf(text) {
      if (!widths.has(text)) widths.set(text,measure.measureText(text).width);
      return widths.get(text);
    }
    const chrome = menu.offsetWidth - list.clientWidth +
      parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + 4;
    let longest = Math.max(widthOf(t('noMarkdown')),widthOf(t('changeFolder')));
    for (const path of matches) longest = Math.max(longest,widthOf((path===current?.path?'✓ ':'')+path));
    const width = Math.min(innerWidth-24,Math.max(210,Math.ceil(longest+chrome)));
    menu.style.width = width+'px';
    menu.style.left = Math.max(8,Math.min(innerWidth-width-10,box.x+(box.width-width)/2))+'px';
    menu.style.top = box.bottom+5+'px';
  }
  function search() {
    const query = filter.value.toLowerCase();
    matches = menuPaths.filter(path=>path.toLowerCase().includes(query));
    selected = 0;
    actions.hidden = true;
    list.scrollTop = 0;
    draw();
    fitMenu();
  }
  function showMenu() {
    menuPaths = sorted();
    menu.hidden = false;
    toggle.setAttribute('aria-expanded','true');
    filter.value = '';
    search();
    filter.focus();
  }
  toggle.onclick = () => {
    if (!menu.hidden) return hide();
    if (!root) return defaultPath ? showMenu() : pick();
    if (disconnected && !files.size) return showAccess(root);
    showMenu();
  };
  byId('choose-folder').onclick = ()=>showAccess(disconnected ? root : null);
  filter.oninput = search;
  list.onscroll = ()=>{actions.hidden=true;draw();};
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
    if (actions.contains(e.target)) return;
    actions.hidden = true;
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
    newDocument:()=>askName(),
    importFile:(file,handle)=>run(async()=>{await flush();detach();loadFile(file,handle);})
  };
}
