const fetch = require('node-fetch');

const API = 'http://localhost:3000';

async function registerAndLogin(username){
  try{
    await fetch(`${API}/api/register`, {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({username, password:'pass123'})});
  }catch(e){}
  const login = await fetch(`${API}/api/login`, {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({username, password:'pass123'})});
  const data = await login.json();
  if(!data.ok) throw new Error('login failed '+JSON.stringify(data));
  return data.token;
}

async function join(token){
  const res = await fetch(`${API}/api/matchmaking/join`, {method:'POST', headers:{'Content-Type':'application/json','Authorization':'Bearer '+token}});
  return res.json();
}

async function status(token, matchId){
  const res = await fetch(`${API}/api/matchmaking/status/${matchId}`, {method:'GET', headers:{'Authorization':'Bearer '+token}});
  return res.json();
}

(async ()=>{
  try{
    console.log('Register/login userA');
    const t1 = await registerAndLogin('testA');
    console.log('Register/login userB');
    const t2 = await registerAndLogin('testB');

    console.log('UserA join');
    const r1 = await join(t1);
    console.log('r1', r1);
    console.log('UserB join');
    const r2 = await join(t2);
    console.log('r2', r2);

    const mid = r1.match_id || r2.match_id;
    console.log('Polling status for match', mid);
    for(let i=0;i<10;i++){
      const s1 = await status(t1, mid);
      console.log('status', i, s1);
      if(s1.match && s1.match.status==='started') break;
      await new Promise(r=>setTimeout(r,1000));
    }
    console.log('Done');
  }catch(e){ console.error(e); }
})();
