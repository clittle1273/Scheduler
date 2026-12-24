(function(){
  const config = {
    pollIntervalMs: 15000
  };

  let lastSeenUpdatedAt = null;
  let pollHandle = null;
  let pushTimer = null;
  let pendingPayload = null;
  let inflightPush = null;
  let bootState = null;

  const prefStore = Object.create(null);

  // Small persistent preference store for UI-only selections.
  // Important: the selected physician must survive refreshes/cloud polling
  // and must never silently fall back to CL. Use localStorage when available,
  // with an in-memory fallback only for browsers that block storage.
  window.AppPrefs = window.AppPrefs || {
    get(key){
      try {
        const value = localStorage.getItem(key);
        if(value !== null) return value;
      } catch(e) {}
      return Object.prototype.hasOwnProperty.call(prefStore, key) ? prefStore[key] : null;
    },
    set(key, value){
      const stringValue = String(value);
      try { localStorage.setItem(key, stringValue); } catch(e) { prefStore[key] = stringValue; }
      prefStore[key] = stringValue;
    },
    remove(key){
      try { localStorage.removeItem(key); } catch(e) {}
      delete prefStore[key];
    }
  };

  function configured(){return true}
  function headers(){return {'Content-Type':'application/json','X-PRH-Request':'submit'}}
  function rowUrl(){return document.body?.dataset?.page==='locum'?'/locum-state':'/admin-state'}
  function safeJsonParse(raw){
    if(!raw) return null;
    try{ return JSON.parse(raw); }catch(err){ return null; }
  }




  async function fetchRow(){
    if(!configured()) return null;
    try{
      const resp = await prhFetch(rowUrl(), {
        method: 'GET',
        headers: headers()
      });
      if(!bootState&&(resp.status===401||resp.status===403)) location.replace(resp.status===401?'./index.html#'+document.body.dataset.page:'./index.html'); if(!resp.ok){
        const text = await resp.text().catch(() => '');
        console.error('Supabase fetch failed', resp.status, text);
        return { __fetchError: true, status: resp.status, body: text };
      }
      const data = await resp.json();
      return Array.isArray(data) ? (data[0] || null) : (data || null);
    }catch(error){
      console.error('Supabase fetch failed', error);
      return { __fetchError: true, error: String(error) };
    }
  }

  async function hydrateLocalState(storageKey){
    if(!configured()) return false;
    const row = await fetchRow();
    if(!row?.state || !row.updated_at) return false;
    bootState = row.state || {};
    window.PRHLocumAdmin = row.admin === true;
    lastSeenUpdatedAt = row.updated_at || null;
    return true;
  }

  // Never write a whole stale schedule over another user's changes.
  // A conditional update also allows an intentional request deletion to persist.
  let unsaved = false;
  let revision = 0;
  function status(message){
    if(typeof document === 'undefined' || !document.body) return;
    let box = document.getElementById('scheduler-save-status');
    if(!message){ box?.remove(); return; }
    if(!box){
      box = document.createElement('div');
      box.id = 'scheduler-save-status';
      box.setAttribute('role','alert');
      box.style.cssText = 'position:fixed;bottom:0;left:0;right:0;z-index:99999;padding:12px;background:#822;color:white';
      document.body.appendChild(box);
    }
    box.style.background = message==='Locum availability saved.'?'#007366':'#822';
    box.textContent = message;
  }

  async function writeVersion(payload){
    if(!lastSeenUpdatedAt) return false;
    const state = typeof payload === 'string' ? safeJsonParse(payload) : payload;
    if(!state || typeof state !== 'object') return false;
    const response = await prhFetch(rowUrl(),{
      method:'POST',headers:headers(),body:JSON.stringify(rowUrl()==='/locum-state'?{locums:state.locums.map(l=>Object.fromEntries(['id','initials','generalLocum','coveringPhysician','weeklyCoverage','callDates','weekendDates'].map(k=>[k,l[k]]))),version:lastSeenUpdatedAt}:{state,version:lastSeenUpdatedAt})
    });
    if(!response.ok) return false;
    const rows = await response.json();
    if(!Array.isArray(rows) || rows.length !== 1 || !rows[0].updated_at) return false;
    lastSeenUpdatedAt = rows[0].updated_at;
    return true;
  }

  async function pushNow(storageKey, payload){
    if(!configured()) return false;
    const token = ++revision;
    unsaved = true;
    const task = Promise.resolve(inflightPush).then(() => writeVersion(payload)).catch(() => false);
    inflightPush = task;
    const saved = await task;
    if(inflightPush === task) inflightPush = null;
    if(token === revision){
      unsaved = !saved;
      status(saved ? (rowUrl()==='/locum-state'?'Locum availability saved.':'') : 'Save failed. Your session may have expired or someone else saved changes. Copy edits before reloading and signing in again.');
    }
    return saved;
  }

  function queuePush(storageKey, payload){
    if(!configured()) return;
    revision++;
    unsaved = true;
    status('Saving schedule…');
    pendingPayload = payload;
    if(pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      const next = pendingPayload;
      pendingPayload = null;
      pushTimer = null;
      pushNow(storageKey,next);
    },400);
  }

  window.addEventListener?.('beforeunload', event => {
    if(unsaved){ event.preventDefault(); event.returnValue = true; }
  });

  async function pullLatest(storageKey, onRemoteApplied){
    if(!configured() || unsaved || inflightPush) return false;
    const token = revision;
    const row = await fetchRow();
    if(token !== revision || unsaved || !row?.updated_at || !row.state) return false;
    // Do not replace the editor or advance the save version during an override.
    // A concurrent change must still be caught by the conditional save.
    if(document.querySelector('dialog.inline-cell-editor[open]')) return false;
    if(lastSeenUpdatedAt === row.updated_at) return false;
    revision++;
    bootState = row.state;
    lastSeenUpdatedAt = row.updated_at;
    if(typeof onRemoteApplied === 'function') onRemoteApplied(row);
    return true;
  }

  function startPolling(storageKey, onRemoteApplied){
    if(!configured() || pollHandle) return;
    pollHandle = setInterval(() => {
      pullLatest(storageKey, onRemoteApplied).catch(err => console.error('Supabase poll failed', err));
    }, config.pollIntervalMs);
    document.addEventListener('visibilitychange', () => {
      if(document.visibilityState === 'visible'){
        pullLatest(storageKey, onRemoteApplied).catch(err => console.error('Supabase visibility sync failed', err));
      }
    });
  }

  function getBootState(){
    return bootState ? JSON.parse(JSON.stringify(bootState)) : null;
  }

  function setBootState(stateObj){
    if(stateObj && typeof stateObj === 'object') bootState = JSON.parse(JSON.stringify(stateObj));
    else bootState = null;
  }

  window.SCHEDULER_SUPABASE_CONFIG = config;
  window.SchedulerCloud = {
    configured,
    hydrateLocalState,
    queuePush,
    pullLatest,
    startPolling,
    getBootState,
    setBootState,
    pushNow,
    fetchRow
  };
})();
