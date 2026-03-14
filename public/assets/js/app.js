document.addEventListener('DOMContentLoaded',()=>{
  const loginForm = document.getElementById('login-form');
  const registerForm = document.getElementById('register-form');
  const showReg = document.getElementById('show-register');
  const showLogin = document.getElementById('show-login');
  const authMsg = document.getElementById('auth-msg');
  const lobby=document.getElementById('lobby');

  function showMessage(text, isError){
    authMsg.textContent = text || '';
    authMsg.style.color = isError ? '#ff7b7b' : '#b7d7a8';
  }

  // Loading helpers for buttons
  function setButtonLoading(btn, text){
    if(!btn) return; if(btn._loading) return; btn._loading = true;
    btn._origText = btn.textContent;
    btn.classList.add('btn--loading'); btn.disabled = true;
    const s = document.createElement('span'); s.className='spinner'; s.setAttribute('aria-hidden','true');
    btn.prepend(s);
    if(text) btn.append(' ' + text);
  }
  function clearButtonLoading(btn){ if(!btn) return; if(!btn._loading) return; btn._loading = false; btn.disabled = false; btn.classList.remove('btn--loading'); const s = btn.querySelector('.spinner'); if(s) s.remove(); if(btn._origText) btn.textContent = btn._origText; }

  showReg.addEventListener('click', e=>{ e.preventDefault(); registerForm.classList.remove('hidden'); loginForm.classList.add('hidden'); showMessage(''); });
  showLogin.addEventListener('click', e=>{ e.preventDefault(); registerForm.classList.add('hidden'); loginForm.classList.remove('hidden'); showMessage('');
    // when returning to login, show screenshots again
    const shots = document.querySelector('.screenshots'); if(shots) shots.classList.remove('hidden');
  });

  async function connectAndEnter(){
    document.querySelector('.login-panel').style.display='none';
    lobby.classList.remove('hidden');
    // hide screenshots section when entering lobby
    const shots = document.querySelector('.screenshots'); if(shots) shots.classList.add('hidden');
    if(window.arena_game && typeof window.arena_game.init==='function') window.arena_game.init();

    try{
      const token = localStorage.getItem('auth_token');
      const wsPort = (typeof WS_PORT !== 'undefined') ? WS_PORT : (window.WS_PORT || 8081);
      const wsUrl = token ? `ws://localhost:${wsPort}?token=${encodeURIComponent(token)}` : `ws://localhost:${wsPort}`;
      // expose globally
      window.gameWS = new WebSocket(wsUrl);
      window.gameWS.addEventListener('open',()=>{
        console.log('WS conectado');
        // start sending local position updates when provided by the arena
        window.onLocalPositionUpdate = function(pos){
          try{ if(window.gameWS && window.gameWS.readyState === WebSocket.OPEN){ window.gameWS.send(JSON.stringify({ type: 'position', x: pos.x, y: pos.y, ts: Date.now() })); } }catch(e){}
        };
        window.gameWS.send(JSON.stringify({type:'hello', ts:Date.now()}));
      });
      window.gameWS.addEventListener('message',ev=>{
        // try parse JSON messages and handle position/action updates
        try{
          const data = JSON.parse(ev.data);
          if(data && data.type === 'position'){
            if(window.arena_game && typeof window.arena_game.updateRemotePlayer === 'function'){
              window.arena_game.updateRemotePlayer(data.from, data.x || 0, data.y || 0);
            }
            return;
          }
          if(data && data.type === 'action'){
            const log = document.getElementById('match-log');
            if(log){ const p = document.createElement('div'); p.textContent = `Action from ${data.from}: ${data.action || ''}`; log.appendChild(p); log.scrollTop = log.scrollHeight; }
            return;
          }
        }catch(e){ /* not JSON */ }
        // fallback: append raw message
        const log = document.getElementById('match-log');
        if(log){ const p = document.createElement('div'); p.textContent = ev.data; log.appendChild(p); log.scrollTop = log.scrollHeight; }
      });
      window.gameWS.addEventListener('close',()=>console.log('WS cerrado'));
      window.gameWS.addEventListener('error',err=>console.warn('WS error',err));
    }catch(err){console.warn('No se pudo conectar WS',err)}
  }

  loginForm.addEventListener('submit', async (e)=>{
    e.preventDefault();
    const username = document.getElementById('login-username').value.trim();
    const password = document.getElementById('login-password').value;
    if(!username || !password) return showMessage('Usuario y contraseña requeridos', true);
    showMessage('Iniciando sesión...');
    const submitBtn = loginForm.querySelector('button'); setButtonLoading(submitBtn, 'Entrando...');
    try{
      const res = await fetch('http://localhost:3000/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password})});
      const data = await res.json();
      if(res.ok && data.ok){
        showMessage('Login correcto');
        if(data.token) localStorage.setItem('auth_token', data.token);
        renderLogoutButton();
        await loadShopAndInventory();
        connectAndEnter();
      } else {
        showMessage(data.error || 'Credenciales inválidas', true);
      }
    }catch(err){
      console.error(err);
      showMessage('Error conectando al servidor de autenticación', true);
    } finally { clearButtonLoading(submitBtn); }
  });

  registerForm.addEventListener('submit', async (e)=>{
    e.preventDefault();
    const username = document.getElementById('reg-username').value.trim();
    const password = document.getElementById('reg-password').value;
    if(!username || !password) return showMessage('Usuario y contraseña requeridos', true);
    showMessage('Registrando...');
    const submitBtn = registerForm.querySelector('button'); setButtonLoading(submitBtn, 'Creando...');
    try{
      const res = await fetch('http://localhost:3000/api/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password})});
      const data = await res.json();
      if(res.ok && data.ok){
        showMessage('Cuenta creada. Puedes iniciar sesión.');
        registerForm.classList.add('hidden'); loginForm.classList.remove('hidden');
      } else {
        showMessage(data.error || 'Error de registro', true);
      }
    }catch(err){
      console.error(err);
      showMessage('Error conectando al servidor de autenticación', true);
    } finally { clearButtonLoading(submitBtn); }
  });

  async function apiRequest(path, opts={}){
    const token = localStorage.getItem('auth_token');
    const headers = opts.headers || {};
    headers['Content-Type'] = headers['Content-Type'] || 'application/json';
    if(token) headers['Authorization'] = 'Bearer '+token;
    ensureNetworkIndicator(); showNetworkSpinner();
    try{
      const res = await fetch('http://localhost:3000'+path, Object.assign({}, opts, {headers}));
      const j = await res.json().catch(()=>({ok:false,error:'invalid_json'}));
      hideNetworkSpinner();
      return j;
    }catch(e){
      hideNetworkSpinner();
      showToast('Error de red. Comprueba tu conexión.', true);
      return { ok:false, error: 'network_error' };
    }
  }

  // Network indicator helpers
  let _netIndicator = null; let _netCount = 0;
  function ensureNetworkIndicator(){ if(_netIndicator) return; _netIndicator = document.createElement('div'); _netIndicator.className='network-indicator hidden'; _netIndicator.innerHTML = `<span class="spinner"></span><span class="ni-text">Conectando...</span>`; document.body.appendChild(_netIndicator); }
  function showNetworkSpinner(){ ensureNetworkIndicator(); _netCount++; _netIndicator.classList.remove('hidden'); }
  function hideNetworkSpinner(){ if(!_netIndicator) return; _netCount = Math.max(0,_netCount-1); if(_netCount===0) _netIndicator.classList.add('hidden'); }

  function renderLogoutButton(){
    let btn = document.getElementById('logout-btn');
    if(!btn){
      btn = document.createElement('button');
      btn.id = 'logout-btn';
      btn.className = 'btn btn--ghost';
      btn.style.marginLeft = '12px';
      btn.textContent = 'Logout';
      document.querySelector('.nav').appendChild(btn);
      btn.addEventListener('click', async ()=>{
        try{
          const resp = await apiRequest('/api/logout',{method:'POST'});
        }catch(e){}
        localStorage.removeItem('auth_token');
        location.reload();
      });
    }
  }

  // show logout if token exists
  if(localStorage.getItem('auth_token')) renderLogoutButton();

  async function loadShopAndInventory(){
    try{
      const shop = await apiRequest('/api/shop',{method:'GET'});
      const inv = await apiRequest('/api/inventory',{method:'GET'});
      const me = await apiRequest('/api/me',{method:'GET'});
      renderShop(shop.items || []);
      renderInventory(inv.items || []);
      if(me && me.ok && me.user){ renderGold(me.user.gold); renderProfile(me.user); }
      // load missions into missions panel
      try{ const ms = await apiRequest('/api/missions',{method:'GET'}); if(ms && ms.ok){ renderMissions(ms.missions || []); } }catch(e){ console.warn('missions load err',e); }
    }catch(e){ console.warn('Error cargando shop/inventory',e); }
  }

  function renderMissions(list){
    const container = document.getElementById('missions-list'); if(!container) return; container.innerHTML='';
    if(!list || !list.length) { container.textContent = 'No hay misiones disponibles'; return; }
    list.forEach(m=>{
      const el = document.createElement('div'); el.style.borderTop='1px solid rgba(255,255,255,0.03)'; el.style.padding='8px 0';
      el.innerHTML = `<div style="font-weight:600">${m.title||m.slug}</div><div style="font-size:13px;color:#b8ab85">${m.description||''}</div><div style="margin-top:6px;color:#e6d9b8">Recompensa: ${m.reward_gold||0}g</div>`;
      const btn = document.createElement('button'); btn.className='btn btn--primary'; btn.style.marginTop='8px'; btn.textContent='Aceptar';
      btn.addEventListener('click', async ()=>{
        try{ const r = await apiRequest('/api/missions/accept',{method:'POST',body:JSON.stringify({mission_id: m.id})}); if(r && r.ok){ showMessage('Misión aceptada'); } else showMessage(r.error||'No se pudo aceptar', true); }catch(e){ showMessage('Error aceptando misión', true); }
      });
      el.appendChild(btn);
      container.appendChild(el);
    });
  }

  function renderProfile(user){
    const panel = document.getElementById('profile-panel');
    if(!panel) return;
    panel.innerHTML = '';
    const name = document.createElement('div'); name.className='username'; name.textContent = user.username || 'Jugador';
    const meta = document.createElement('div'); meta.className='meta'; meta.innerHTML = `ID: ${user.id} · Oro: <span id="gold-inline">${user.gold||0}</span>`;
    const btnRow = document.createElement('div'); btnRow.className='btn-row';
    const arenaBtn = document.createElement('button'); arenaBtn.className='btn btn--primary'; arenaBtn.textContent = 'Ir a la arena';
    arenaBtn.addEventListener('click', ()=>{
      // open match screen locally with this user only
      enterMatchScreen('local-'+user.id, [user.id]);
    });
    const logoutBtn = document.createElement('button'); logoutBtn.className='btn btn--ghost'; logoutBtn.textContent = 'Cerrar sesión';
    logoutBtn.addEventListener('click', async ()=>{ try{ await apiRequest('/api/logout',{method:'POST'}); }catch(e){} localStorage.removeItem('auth_token'); location.reload(); });
    btnRow.appendChild(arenaBtn); btnRow.appendChild(logoutBtn);
    panel.appendChild(name); panel.appendChild(meta); panel.appendChild(btnRow);
  }

  // helper to update inline gold display used in profile
  function updateProfileGold(amount){ const el = document.getElementById('gold-inline'); if(el) el.textContent = amount; }

  // Matchmaking: join and poll status
  let currentMatchId = null;
  let matchPollHandle = null;
  let matchQueue = [];

  async function joinMatchmaking(){
    showMessage('Buscando partida...');
    try{
      const joinBtn = document.getElementById('join-match-btn'); setButtonLoading(joinBtn, 'Buscando...');
      const resp = await apiRequest('/api/matchmaking/join',{method:'POST'});
      if(resp && resp.ok){
        currentMatchId = resp.match_id;
        renderMatchStatus(resp.status || 'waiting');
        // show cancel button
        ensureCancelMatchBtn(true);
        // start polling
        if(matchPollHandle) clearInterval(matchPollHandle);
        matchPollHandle = setInterval(()=> pollMatchStatus(currentMatchId), 1500);
      } else {
        showMessage(resp.error||'Error al unirse', true);
      }
    }catch(e){ showMessage('Error matchmaking', true); console.warn(e); }
    finally{ const joinBtn = document.getElementById('join-match-btn'); clearButtonLoading(joinBtn); }
  }

  function ensureCancelMatchBtn(show){
    let btn = document.getElementById('cancel-match-btn');
    if(show){
      if(!btn){
        btn = document.createElement('button'); btn.id='cancel-match-btn'; btn.className='btn btn--ghost'; btn.textContent='Cancelar búsqueda';
        const mp = document.querySelector('.matchmaking-panel'); if(mp) mp.appendChild(btn);
        btn.addEventListener('click', async ()=>{
          try{ await apiRequest('/api/matchmaking/leave',{method:'POST'}); }catch(e){}
          if(matchPollHandle){ clearInterval(matchPollHandle); matchPollHandle = null; }
          currentMatchId = null; renderMatchStatus('idle', []); ensureCancelMatchBtn(false);
        });
      }
    } else {
      if(btn) btn.remove();
    }
  }

  async function pollMatchStatus(matchId){
    if(!matchId) return;
    try{
      const s = await apiRequest(`/api/matchmaking/status/${matchId}`,{method:'GET'});
      if(s && s.ok){
        matchQueue = s.players || [];
        renderMatchStatus(s.match.status, matchQueue);
        renderMatchQueue(matchQueue);
        if(s.match.status === 'started'){
          showMessage('Partida encontrada — empezando', false);
          clearInterval(matchPollHandle);
          matchPollHandle = null;
          enterMatchScreen(matchId, s.players || []);
        }
      } else {
        console.warn('match status error', s);
      }
    }catch(e){ console.warn('poll error', e); }
  }

  function renderMatchQueue(players){
    const el = document.getElementById('match-status');
    if(!el) return;
    const container = document.createElement('div');
    container.style.marginTop = '6px';
    container.textContent = 'En cola: ' + (players && players.length ? players.join(', ') : '0');
    // replace existing small list under matchmaking-panel
    const mp = document.querySelector('.matchmaking-panel');
    if(mp){
      let q = mp.querySelector('.queue-list');
      if(!q){ q = document.createElement('div'); q.className='queue-list'; q.style.marginTop='8px'; q.style.color='#d3c6a0'; mp.appendChild(q); }
      q.textContent = 'Players in queue: ' + (players.length || 0);
    }
  }

  function enterMatchScreen(matchId, players){
    // hide lobby, show match screen
    document.getElementById('lobby').classList.add('hidden');
    const ms = document.getElementById('match-screen');
    ms.classList.remove('hidden');
    document.getElementById('match-id').textContent = `Match #${matchId}`;
    document.getElementById('match-players').textContent = 'Jugadores: ' + (players && players.length ? players.join(', ') : 'N/A');
    // initialize arena in match container
    if(window.arena_game && typeof window.arena_game.init==='function') window.arena_game.init('match-arena');
    // start countdown
    let count = 3;
    const cd = document.getElementById('match-countdown');
    cd.textContent = count;
    const t = setInterval(()=>{
      count--;
      if(count>0) cd.textContent = count;
      else { cd.textContent = 'GO!'; clearInterval(t); }
    },1000);

    // connect WS ready message if available
    if(window.gameWS && window.gameWS.readyState === WebSocket.OPEN){
      window.gameWS.send(JSON.stringify({type:'match_join', matchId, ts:Date.now()}));
    }

    // leave button
    const leave = document.getElementById('leave-match');
    leave.onclick = ()=>{
      ms.classList.add('hidden');
      document.getElementById('lobby').classList.remove('hidden');
      if(window.gameWS) window.gameWS.send(JSON.stringify({type:'match_leave', matchId, ts:Date.now()}));
    };
  }

  function renderMatchStatus(status, players){
    const el = document.getElementById('match-status');
    if(!el) return;
    const list = (players || []).map(p=>`[${p}]`).join(' ');
    el.textContent = `Estado: ${status}` + (list ? ` — Jugadores: ${list}` : '');
  }

  // bind join button
  document.addEventListener('DOMContentLoaded', ()=>{
    const btn = document.getElementById('join-match-btn');
    if(btn){ btn.addEventListener('click', async ()=>{
      btn.disabled = true; btn.textContent = 'Buscando...';
      await joinMatchmaking();
      btn.disabled = false; btn.textContent = 'Unirse a matchmaking';
    }); }
  });

  function renderShop(items){
    const panel = document.querySelector('.hud__panel .inventory-grid');
    const quick = document.querySelector('#lobby .shop-column .inventory-grid');
    if(panel) panel.innerHTML = '';
    if(quick) quick.innerHTML = '';
    items.forEach(it=>{
      const el = document.createElement('div');
      el.className = 'shop-card';
      const img = `assets/images/items/${it.slug || it.id}.svg`;
      el.innerHTML = `
        <div style="display:flex;gap:8px;align-items:center">
          <img src="${img}" width="48" height="48" draggable="true" data-item-id="${it.id}" />
          <div style="flex:1">
            <div style="font-weight:600">${it.name}</div>
            <div style="font-size:12px;color:#b8ab85">${it.description||''}</div>
            <div style="margin-top:6px;font-weight:700;color:#e6d9b8">${it.price}g</div>
          </div>
        </div>`;
      // enable dragging from image
      const imgEl = el.querySelector('img');
      imgEl.addEventListener('dragstart', (ev)=>{
        ev.dataTransfer.setData('text/item-id', String(it.id));
        try{ window._dragSource = ev.target; }catch(e){}
      });
      // tooltip on hover
      el.addEventListener('mouseenter', (ev)=> showTooltip(it, ev));
      el.addEventListener('mousemove', (ev)=> moveTooltip(ev));
      el.addEventListener('mouseleave', hideTooltip);
      el.addEventListener('click', async ()=>{
        // comprar item via click
        try{
          const resp = await apiRequest('/api/shop/buy',{method:'POST',body:JSON.stringify({item_id: it.id})});
          if(resp && resp.ok){
            showMessage('Compra realizada');
            // update profile gold if provided
            if(resp.remaining_gold !== undefined) updateProfileGold(resp.remaining_gold);
            loadShopAndInventory();
          } else showMessage(resp.error||'No se pudo comprar', true);
        }catch(err){ showMessage('Error al comprar item', true); }
      });
      if(panel) panel.appendChild(el);
      if(quick){
        const qel = el.cloneNode(true);
        // quick-buy button
        const qb = document.createElement('button'); qb.className='btn btn--primary'; qb.style.marginTop='8px'; qb.textContent='Comprar';
        qb.addEventListener('click', async (ev)=>{ ev.stopPropagation(); try{ const r = await apiRequest('/api/shop/buy',{method:'POST',body:JSON.stringify({item_id: it.id})}); if(r && r.ok){ showMessage('Compra rápida realizada'); if(r.remaining_gold!==undefined) updateProfileGold(r.remaining_gold); loadShopAndInventory(); } }catch(e){ showMessage('Error compra rápida', true); } });
        const wrapper = document.createElement('div'); wrapper.className='shop-card-wrapper'; wrapper.appendChild(qel); wrapper.appendChild(qb);
        // make wrapper draggable for quick-buy clones
        wrapper.setAttribute('draggable','true');
        wrapper.addEventListener('dragstart', (ev)=>{ ev.dataTransfer.setData('text/item-id', String(it.id)); try{ window._dragSource = wrapper.querySelector('img') || wrapper; }catch(e){} });
        // add tooltip handlers to quick card
        wrapper.addEventListener('mouseenter', (ev)=> showTooltip(it, ev));
        wrapper.addEventListener('mousemove', moveTooltip);
        wrapper.addEventListener('mouseleave', hideTooltip);
        quick.appendChild(wrapper);
      }
    });
  }

  // tooltip helpers
  let tooltipEl = null;
  function ensureTooltip(){ if(!tooltipEl){ tooltipEl = document.createElement('div'); tooltipEl.className='tooltip'; document.body.appendChild(tooltipEl); }}
  function showTooltip(item, ev){ ensureTooltip(); tooltipEl.style.display='block'; tooltipEl.innerHTML = `<strong>${item.name}</strong><div style="margin-top:6px;color:#b8ab85">${item.description||''}</div><div style="margin-top:6px;font-weight:700;color:#e6d9b8">${item.price}g</div>`; moveTooltip(ev); }
  function moveTooltip(ev){ if(!tooltipEl) return; const x = ev.pageX + 12; const y = ev.pageY + 12; tooltipEl.style.left = x+'px'; tooltipEl.style.top = y+'px'; }
  function hideTooltip(){ if(tooltipEl) tooltipEl.style.display='none'; }

  function renderInventory(items){
    const hudSlots = document.querySelectorAll('.hud__slot');
    hudSlots.forEach((slot,i)=>{
      const it = items[i];
      if(it){ slot.textContent = it.name; slot.title = `x${it.qty}`; } else { slot.textContent = i+1; slot.title = '' }
    });
  }

  function renderGold(amount){
    let el = document.getElementById('gold-display');
    if(!el){ el = document.createElement('div'); el.id = 'gold-display'; el.style.color = '#e6d9b8'; el.style.fontWeight = '600'; document.querySelector('.nav').appendChild(el); }
    el.textContent = `Oro: ${amount}`;
  }

  // enable dropping items into HUD slots
  function enableDragDrop(){
    const slots = document.querySelectorAll('.hud__slot');
    slots.forEach(slot=>{
      slot.addEventListener('dragover', ev=>{ ev.preventDefault(); slot.classList.add('drag-over'); });
      slot.addEventListener('dragleave', ev=>{ slot.classList.remove('drag-over'); });
      slot.addEventListener('drop', async ev=>{
        ev.preventDefault(); slot.classList.remove('drag-over');
        const id = ev.dataTransfer.getData('text/item-id');
        if(id){
          try{
            // hide tooltip if visible
            hideTooltip();
            // animate drop from source element to slot
            if(window._dragSource){ await animateDrop(window._dragSource, slot); }
            const resp = await apiRequest('/api/inventory/add',{method:'POST',body:JSON.stringify({item_id: Number(id)})});
            if(resp && resp.ok){ showMessage('Item añadido'); showToast('Item añadido al inventario'); loadShopAndInventory(); }
            else { showMessage(resp.error||'No se pudo añadir', true); showToast('Error añadiendo item', true); }
          }catch(e){ showMessage('Error añadiendo item', true); showToast('Error añadiendo item', true); }
        }
      });
    });
  }

  // animate a visual clone from source element to target slot
  function animateDrop(sourceEl, targetEl){
    return new Promise((resolve)=>{
      try{
        const src = sourceEl.getBoundingClientRect();
        const dst = targetEl.getBoundingClientRect();
        const clone = (sourceEl.tagName === 'IMG') ? sourceEl.cloneNode(true) : (sourceEl.querySelector && sourceEl.querySelector('img') ? sourceEl.querySelector('img').cloneNode(true) : sourceEl.cloneNode(true));
        clone.classList.add('drag-clone');
        clone.style.left = src.left + 'px';
        clone.style.top = src.top + 'px';
        clone.style.width = src.width + 'px';
        clone.style.height = src.height + 'px';
        clone.style.opacity = '0.95';
        clone.style.transform = 'translate(0px,0px) scale(1)';
        document.body.appendChild(clone);
        // compute translation
        const dx = (dst.left + dst.width/2) - (src.left + src.width/2);
        const dy = (dst.top + dst.height/2) - (src.top + src.height/2);
        requestAnimationFrame(()=>{
          clone.style.transform = `translate(${dx}px, ${dy}px) scale(0.6)`;
          clone.style.opacity = '0.0';
        });
        setTimeout(()=>{ try{ clone.remove(); }catch(e){} resolve(); }, 420);
      }catch(e){ resolve(); }
    });
  }

  // toast notifications (stacked)
  let toastsRoot = null;
  function ensureToastsRoot(){ if(!toastsRoot){ toastsRoot = document.createElement('div'); toastsRoot.className = 'toasts'; document.body.appendChild(toastsRoot); }}
  function showToast(msg, isError){ ensureToastsRoot(); const t = document.createElement('div'); t.className='toast'; t.textContent = msg; t.style.opacity='1'; toastsRoot.appendChild(t); setTimeout(()=>{ t.style.opacity='0'; setTimeout(()=>{ try{ t.remove(); }catch(e){} },300); }, 2200); }

  // call after DOM ready
  enableDragDrop();
});