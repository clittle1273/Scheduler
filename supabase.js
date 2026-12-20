(function(){
  const config = {
    url: 'https://sptnpbtwlowhurtqhnqv.supabase.co',
    anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNwdG5wYnR3bG93aHVydHFobnF2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzI5MjAyMDksImV4cCI6MjA4ODQ5NjIwOX0.gksbgmiUoPVA-1N3KcIl59D4BhGAVFbw3d2lkjUXEbo',
    table: 'scheduler_state',
    rowId: 'global_v2_20260630',
    legacyRowId: 'global',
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

  function configured(){
    return !!(config.url && config.anonKey && config.table && config.rowId);
  }

  function headers(extra){
    return Object.assign({
      'apikey': config.anonKey,
      'Authorization': 'Bearer ' + config.anonKey,
      'Content-Type': 'application/json'
    }, extra || {});
  }

  function rowUrl(selectClause, rowIdOverride){
    const select = selectClause || 'id,state,updated_at';
    const id = rowIdOverride || config.rowId;
    return `${config.url}/rest/v1/${config.table}?id=eq.${encodeURIComponent(id)}&select=${encodeURIComponent(select)}`;
  }

  function isMeaningfulState(value){
    if(value == null) return false;
    if(Array.isArray(value)) return value.length > 0;
    if(typeof value !== 'object') return true;
    if(Object.keys(value).length === 0) return false;
    return Object.values(value).some(v => {
      if(v == null) return false;
      if(Array.isArray(v)) return v.length > 0;
      if(typeof v === 'object') return Object.keys(v).length > 0;
      if(typeof v === 'string') return v !== '';
      return true;
    });
  }

  function safeJsonParse(raw){
    if(!raw) return null;
    try{ return JSON.parse(raw); }catch(err){ return null; }
  }




  async function fetchRow(){
    if(!configured()) return null;
    try{
      const resp = await fetch(rowUrl(), {
        method: 'GET',
        headers: headers()
      });
      if(!resp.ok){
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

  async function fetchSpecificRow(rowId){
    if(!configured()) return null;
    try{
      const resp = await fetch(rowUrl(undefined, rowId), { method:'GET', headers: headers() });
      if(!resp.ok){
        const text = await resp.text().catch(() => '');
        console.error('Supabase legacy fetch failed', resp.status, text);
        return null;
      }
      const data = await resp.json();
      return Array.isArray(data) ? (data[0] || null) : (data || null);
    }catch(error){
      console.error('Supabase legacy fetch failed', error);
      return null;
    }
  }

  async function createInitialRow(stateObj){
    if(!configured()) return null;
    const payload = [{ id: config.rowId, state: stateObj || {}, updated_at: new Date().toISOString() }];
    try{
      const resp = await fetch(`${config.url}/rest/v1/${config.table}?on_conflict=id`, {
        method: 'POST',
        headers: headers({
          'Prefer': 'resolution=ignore-duplicates,return=representation'
        }),
        body: JSON.stringify(payload)
      });
      if(!resp.ok){
        const text = await resp.text().catch(() => '');
        console.error('Supabase upsert failed', resp.status, text);
        return { __upsertError: true, status: resp.status, body: text };
      }
      const data = await resp.json();
      return Array.isArray(data) ? (data[0] || null) : (data || null);
    }catch(error){
      console.error('Supabase upsert failed', error);
      return { __upsertError: true, error: String(error) };
    }
  }

  async function ensureRow(storageKey){
    const existing = await fetchRow();
    if(existing?.__fetchError) return null;

    const remoteState = existing?.state;
    const remoteMeaningful = isMeaningfulState(remoteState);

    if(existing && remoteMeaningful) return existing;
    if(existing) return existing;

    // Emergency isolation: this build uses a new rowId so old/stale tabs writing to
    // the legacy 'global' row cannot erase new requests. On first load, seed the new
    // row from the legacy row if it exists, then all future writes go only to rowId.
    let seedState = {};
    if(config.legacyRowId){
      const legacy = await fetchSpecificRow(config.legacyRowId);
      if(legacy?.__fetchError) return null;
      if(legacy && !legacy.__fetchError && isMeaningfulState(legacy.state)){
        seedState = legacy.state || {};
      }
    }
    const created = await createInitialRow(seedState);
    if(!created) return fetchRow();
    if(!created.__upsertError) return created;
    return null;
  }

  async function hydrateLocalState(storageKey){
    if(!configured()) return false;
    const row = await ensureRow(storageKey);
    if(!row || row.__fetchError || row.__upsertError) return false;
    bootState = row.state || {};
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
    box.textContent = message;
  }

  async function writeVersion(payload){
    if(!lastSeenUpdatedAt) return false;
    const state = typeof payload === 'string' ? safeJsonParse(payload) : payload;
    if(!state || typeof state !== 'object') return false;
    const url = rowUrl() + '&updated_at=eq.' + encodeURIComponent(lastSeenUpdatedAt);
    const updated_at = new Date(Math.max(Date.now(),Date.parse(lastSeenUpdatedAt)+1)).toISOString();
    const response = await fetch(url,{
      method:'PATCH', headers:headers({Prefer:'return=representation'}),
      body:JSON.stringify({state,updated_at})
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
      status(saved ? '' : 'Cloud save failed or another user changed the schedule. Copy your edits before reloading. Reapply them to the latest schedule.');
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
