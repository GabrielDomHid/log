const fetch = require('node-fetch');
const WebSocket = require('ws');

const API_BASE = process.env.API_BASE || 'http://localhost:3000';
const WS_PORT = process.env.WS_PORT || 8080;
const WS_BASE = `ws://localhost:${WS_PORT}`;

async function registerAndLogin(username, password='pass123'){
  try{
    await fetch(`${API_BASE}/api/register`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password})});
  }catch(e){}
  const res = await fetch(`${API_BASE}/api/login`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password})});
  const j = await res.json();
  if(!j || !j.ok) throw new Error('login failed for '+username+': '+JSON.stringify(j));
  return { id: j.id, token: j.token };
}

function openClient(token){
  return new Promise((resolve,reject)=>{
    const ws = new WebSocket(WS_BASE+`?token=${encodeURIComponent(token)}`);
    const inbox = [];
    ws.on('open', ()=>{
      resolve({ws, inbox});
    });
    ws.on('message', msg=>{
      try{
        const d = JSON.parse(msg.toString());
        inbox.push(d);
      }catch(e){ /* ignore non-json */ }
    });
    ws.on('error', err=>{
      reject(err);
    });
  });
}

async function run(){
  console.log('Register/login clients...');
  const a = await registerAndLogin('syncUserA_'+Date.now());
  const b = await registerAndLogin('syncUserB_'+Date.now());
  console.log('A',a.id,'B',b.id);

  console.log('Connect WS clients...');
  const ca = await openClient(a.token);
  const cb = await openClient(b.token);

  // send periodic positions for 2s
  const sendIntervalA = setInterval(()=>{
    try{ ca.ws.send(JSON.stringify({type:'position', x: Math.random(), y: Math.random(), ts: Date.now()})); }catch(e){}
  },200);
  const sendIntervalB = setInterval(()=>{
    try{ cb.ws.send(JSON.stringify({type:'position', x: Math.random(), y: Math.random(), ts: Date.now()})); }catch(e){}
  },200);

  await new Promise(r=>setTimeout(r,2200));
  clearInterval(sendIntervalA); clearInterval(sendIntervalB);

  // wait a short moment for messages to propagate
  await new Promise(r=>setTimeout(r,500));

  // check that each inbox has at least one position message from the other
  const aGotFromB = ca.inbox.some(m=>m.type==='position');
  const bGotFromA = cb.inbox.some(m=>m.type==='position');

  console.log('Client A received position messages?', aGotFromB, 'count', ca.inbox.length);
  console.log('Client B received position messages?', bGotFromA, 'count', cb.inbox.length);

  ca.ws.close(); cb.ws.close();

  // UI checks: fetch index.html served on :8000
  try{
    const h = await fetch('http://localhost:8000');
    const txt = await h.text();
    const hasLogin = /id=\"login-form\"/.test(txt);
    const hasRegister = /id=\"register-form\"/.test(txt);
    const registerHidden = /id=\"register-form\"[^>]*class=\"[^\"]*hidden[^\"]*\"/.test(txt);
    const hasShowReg = /id=\"show-register\"/.test(txt);
    const hasShowLogin = /id=\"show-login\"/.test(txt);
    console.log('UI checks -> login present:', hasLogin, 'register present:', hasRegister, 'register hidden by default:', registerHidden, 'show-register:', hasShowReg, 'show-login:', hasShowLogin);
    const allGood = aGotFromB && bGotFromA && hasLogin && hasRegister && registerHidden && hasShowReg && hasShowLogin;
    if(allGood) console.log('ALL TESTS PASSED'); else { console.error('SOME TESTS FAILED'); process.exit(2); }
  }catch(e){ console.error('UI fetch error', e); process.exit(3); }
}

run().catch(e=>{ console.error('Test error', e); process.exit(1); });
