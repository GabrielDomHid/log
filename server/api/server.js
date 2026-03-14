const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcryptjs');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.json());

const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

app.use(helmet());
app.use(cors({ origin: ['http://localhost:8000','http://127.0.0.1:8000'], credentials: true }));
app.use(rateLimit({ windowMs: 60*1000, max: 120 }));

const DB_DIR = path.join(__dirname, '..', 'db');
const DB_FILE = path.join(DB_DIR, 'game.db');
const SCHEMA_FILE = path.join(DB_DIR, 'schema.sql');

if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });

const db = new sqlite3.Database(DB_FILE);
const logger = require('../utils/logger');

// Initialize schema if schema.sql exists
if (fs.existsSync(SCHEMA_FILE)){
  const sql = fs.readFileSync(SCHEMA_FILE, 'utf8');
  db.exec(sql, (err)=>{ if(err) logger.error('Error applying schema',err); else logger.info('DB schema applied'); });
} else {
  db.exec(`CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);`, err=>{ if(err) logger.error(err); else logger.info('Users table ensured'); });
}

app.get('/api/ping', (req,res)=>res.json({ok:true, now: Date.now()}));

// Sessions persisted in DB
const crypto = require('crypto');
function makeToken(){ return crypto.randomBytes(24).toString('hex'); }

function authMiddleware(req,res,next){
  const h = req.headers.authorization || '';
  const parts = h.split(' ');
  if(parts.length===2 && parts[0]==='Bearer'){
    const token = parts[1];
    // check sessions table
    db.get('SELECT user_id,expires_at FROM sessions WHERE token = ?', [token], (err,row)=>{
      if(err){ console.error(err); return res.status(500).json({ok:false, error:'db_error'}); }
      if(!row) return res.status(401).json({ok:false, error:'unauthorized'});
      if(row.expires_at < Date.now()){
        // expired: remove
        db.run('DELETE FROM sessions WHERE token = ?', [token]);
        return res.status(401).json({ok:false, error:'token_expired'});
      }
      req.userId = row.user_id;
      return next();
    });
    return;
  }
  return res.status(401).json({ok:false, error:'unauthorized'});
}

app.post('/api/register', (req,res)=>{
  const { username, password } = req.body || {};
  if(!username || !password) return res.status(400).json({ok:false, error:'username and password required'});
  const hash = bcrypt.hashSync(password, 10);
  const stmt = db.prepare('INSERT INTO users (username,password_hash) VALUES (?,?)');
  stmt.run(username, hash, function(err){
    if(err){
      if(err.message && err.message.includes('UNIQUE')) return res.status(409).json({ok:false, error:'username_taken'});
      console.error(err);
      return res.status(500).json({ok:false, error:'db_error'});
    }
    res.json({ok:true, id:this.lastID, username});
  });
  stmt.finalize();
});

app.post('/api/login', (req,res)=>{
  const { username, password } = req.body || {};
  if(!username || !password) return res.status(400).json({ok:false, error:'username and password required'});
  db.get('SELECT id,username,password_hash FROM users WHERE username = ?', [username], (err,row)=>{
    if(err){ console.error(err); return res.status(500).json({ok:false, error:'db_error'}); }
    if(!row) return res.status(401).json({ok:false, error:'invalid_credentials'});
    const valid = bcrypt.compareSync(password, row.password_hash);
    if(!valid) return res.status(401).json({ok:false, error:'invalid_credentials'});
    const token = makeToken();
    // expire in 24h
    const expires = Date.now() + 24*60*60*1000;
    db.run('INSERT INTO sessions (token,user_id,expires_at) VALUES (?,?,?)', [token,row.id,expires], function(sErr){
      if(sErr){ console.error('session insert error',sErr); }
      res.json({ok:true, id:row.id, username:row.username, token, expires_at: expires});
    });
  });
});

// Validate token (for WS server) — returns user id or 401
app.get('/api/validate_token', (req,res)=>{
  const token = (req.query && req.query.token) || '';
  if(!token) return res.status(400).json({ok:false, error:'token_required'});
  db.get('SELECT user_id,expires_at FROM sessions WHERE token = ?', [token], (err,row)=>{
    if(err) return res.status(500).json({ok:false, error:'db_error'});
    if(!row) return res.status(401).json({ok:false, error:'invalid'});
    if(row.expires_at < Date.now()){
      db.run('DELETE FROM sessions WHERE token = ?', [token]);
      return res.status(401).json({ok:false, error:'expired'});
    }
    res.json({ok:true, user_id: row.user_id});
  });
});

// Logout: remove session
app.post('/api/logout', authMiddleware, (req,res)=>{
  const h = req.headers.authorization || '';
  const token = h.split(' ')[1];
  db.run('DELETE FROM sessions WHERE token = ?', [token], function(err){
    if(err) return res.status(500).json({ok:false, error:'db_error'});
    res.json({ok:true});
  });
});

// Shop: list of items (from DB)
app.get('/api/shop', (req,res)=>{
  db.all('SELECT id,slug,name,description,price FROM items ORDER BY id ASC', [], (err,rows)=>{
    if(err){ console.error(err); return res.status(500).json({ok:false, error:'db_error'}); }
    res.json({ok:true, items: rows || []});
  });
});

// Inventory endpoints (authenticated)
app.get('/api/inventory', authMiddleware, (req,res)=>{
  const uid = req.userId;
  const sql = `SELECT i.id as inv_id, it.id as item_id, it.slug, it.name, it.description, it.price, i.qty
               FROM inventory i JOIN items it ON it.id = i.item_id WHERE i.user_id = ?`;
  db.all(sql, [uid], (err,rows)=>{
    if(err){ console.error(err); return res.status(500).json({ok:false, error:'db_error'}); }
    res.json({ok:true, items: rows || []});
  });
});

app.post('/api/inventory/add', authMiddleware, (req,res)=>{
  const uid = req.userId;
  const { item_id } = req.body || {};
  if(!item_id) return res.status(400).json({ok:false, error:'item_id required'});
  // Check item exists
  db.get('SELECT id FROM items WHERE id = ?', [item_id], (err,row)=>{
    if(err) return res.status(500).json({ok:false, error:'db_error'});
    if(!row) return res.status(404).json({ok:false, error:'item_not_found'});
    // insert or increment
    db.get('SELECT id,qty FROM inventory WHERE user_id = ? AND item_id = ?', [uid,item_id], (err2,inv)=>{
      if(err2) return res.status(500).json({ok:false, error:'db_error'});
      if(inv){
        db.run('UPDATE inventory SET qty = qty + 1 WHERE id = ?', [inv.id], function(uerr){
          if(uerr) return res.status(500).json({ok:false, error:'db_error'});
          return res.json({ok:true, message:'added', inv_id:inv.id});
        });
      } else {
        db.run('INSERT INTO inventory (user_id,item_id,qty) VALUES (?,?,1)', [uid,item_id], function(ierr){
          if(ierr) return res.status(500).json({ok:false, error:'db_error'});
          return res.json({ok:true, message:'inserted', inv_id:this.lastID});
        });
      }
    });
  });
});

// Buy item: deduct gold and add to inventory
app.post('/api/shop/buy', authMiddleware, (req,res)=>{
  const uid = req.userId;
  const { item_id } = req.body || {};
  if(!item_id) return res.status(400).json({ok:false, error:'item_id required'});
  db.get('SELECT id,price FROM items WHERE id = ?', [item_id], (err,row)=>{
    if(err) return res.status(500).json({ok:false, error:'db_error'});
    if(!row) return res.status(404).json({ok:false, error:'item_not_found'});
    const price = row.price || 0;
    db.get('SELECT gold FROM users WHERE id = ?', [uid], (e2,u)=>{
      if(e2) return res.status(500).json({ok:false, error:'db_error'});
      const gold = (u && u.gold) || 0;
      if(gold < price) return res.status(402).json({ok:false, error:'insufficient_funds'});
      // deduct and add inventory
      db.run('UPDATE users SET gold = gold - ? WHERE id = ?', [price, uid], function(updErr){
        if(updErr) return res.status(500).json({ok:false, error:'db_error'});
        // reuse inventory add logic
        db.get('SELECT id,qty FROM inventory WHERE user_id = ? AND item_id = ?', [uid,item_id], (errInv,inv)=>{
          if(errInv) return res.status(500).json({ok:false, error:'db_error'});
          if(inv){
            db.run('UPDATE inventory SET qty = qty + 1 WHERE id = ?', [inv.id], function(uerr){
              if(uerr) return res.status(500).json({ok:false, error:'db_error'});
              return res.json({ok:true, message:'bought', item_id, remaining_gold: gold - price});
            });
          } else {
            db.run('INSERT INTO inventory (user_id,item_id,qty) VALUES (?,?,1)', [uid,item_id], function(ierr){
              if(ierr) return res.status(500).json({ok:false, error:'db_error'});
              return res.json({ok:true, message:'bought', item_id, remaining_gold: gold - price});
            });
          }
        });
      });
    });
  });
});

// User info
app.get('/api/me', authMiddleware, (req,res)=>{
  const uid = req.userId;
  db.get('SELECT id,username,gold FROM users WHERE id = ?', [uid], (err,row)=>{
    if(err) return res.status(500).json({ok:false, error:'db_error'});
    if(!row) return res.status(404).json({ok:false, error:'not_found'});
    res.json({ok:true, user: row});
  });
});

// Missions list
app.get('/api/missions', authMiddleware, (req,res)=>{
  db.all('SELECT id,slug,title,description,reward_gold,reward_item_id FROM missions ORDER BY id ASC', [], (err,rows)=>{
    if(err) return res.status(500).json({ok:false, error:'db_error'});
    res.json({ok:true, missions: rows || []});
  });
});

// Accept mission
app.post('/api/missions/accept', authMiddleware, (req,res)=>{
  const uid = req.userId;
  const { mission_id } = req.body || {};
  if(!mission_id) return res.status(400).json({ok:false, error:'mission_id required'});
  db.get('SELECT id FROM missions WHERE id = ?', [mission_id], (err,row)=>{
    if(err) return res.status(500).json({ok:false, error:'db_error'});
    if(!row) return res.status(404).json({ok:false, error:'mission_not_found'});
    db.run('INSERT INTO user_missions (user_id,mission_id,status) VALUES (?,?,?)', [uid,mission_id,'accepted'], function(ierr){
      if(ierr) return res.status(500).json({ok:false, error:'db_error'});
      res.json({ok:true, message:'mission_accepted', mission_user_id: this.lastID});
    });
  });
});

// Complete mission (simple: grant rewards)
app.post('/api/missions/complete', authMiddleware, (req,res)=>{
  const uid = req.userId;
  const { mission_user_id } = req.body || {};
  if(!mission_user_id) return res.status(400).json({ok:false, error:'mission_user_id required'});
  db.get('SELECT um.id as umid, m.reward_gold, m.reward_item_id FROM user_missions um JOIN missions m ON m.id = um.mission_id WHERE um.id = ? AND um.user_id = ?', [mission_user_id, uid], (err,row)=>{
    if(err) return res.status(500).json({ok:false, error:'db_error'});
    if(!row) return res.status(404).json({ok:false, error:'mission_not_found'});
    // grant gold
    const rewardGold = row.reward_gold || 0;
    db.run('UPDATE users SET gold = gold + ? WHERE id = ?', [rewardGold, uid], function(uerr){
      if(uerr) return res.status(500).json({ok:false, error:'db_error'});
      // mark completed
      db.run('UPDATE user_missions SET status = ?, completed_at = CURRENT_TIMESTAMP WHERE id = ?', ['completed', mission_user_id], function(cerr){
        if(cerr) return res.status(500).json({ok:false, error:'db_error'});
        return res.json({ok:true, message:'mission_completed', reward_gold: rewardGold});
      });
    });
  });
});

// Matchmaking: join queue (simple)
app.post('/api/matchmaking/join', authMiddleware, (req,res)=>{
  const uid = req.userId;
  // find a waiting match with 1 player
  db.get("SELECT m.id FROM matches m JOIN match_players mp ON mp.match_id = m.id GROUP BY m.id HAVING COUNT(mp.id) = 1 AND m.status = 'waiting'", [], (err,row)=>{
    if(err) return res.status(500).json({ok:false, error:'db_error'});
    if(row){
      const matchId = row.id;
      db.run('INSERT INTO match_players (match_id,user_id) VALUES (?,?)', [matchId, uid], function(ierr){
        if(ierr) return res.status(500).json({ok:false, error:'db_error'});
        db.run('UPDATE matches SET status = ? WHERE id = ?', ['started', matchId]);
        return res.json({ok:true, match_id: matchId, status: 'started'});
      });
    } else {
      // create match and add player
      db.run('INSERT INTO matches (status) VALUES (?)', ['waiting'], function(merr){
        if(merr) return res.status(500).json({ok:false, error:'db_error'});
        const mid = this.lastID;
        db.run('INSERT INTO match_players (match_id,user_id) VALUES (?,?)', [mid, uid], function(pmErr){
          if(pmErr) return res.status(500).json({ok:false, error:'db_error'});
          return res.json({ok:true, match_id: mid, status: 'waiting'});
        });
      });
    }
  });
});

// Leave matchmaking / cancel join
app.post('/api/matchmaking/leave', authMiddleware, (req,res)=>{
  const uid = req.userId;
  // remove from match_players
  db.get('SELECT match_id FROM match_players WHERE user_id = ?', [uid], (err,row)=>{
    if(err) return res.status(500).json({ok:false, error:'db_error'});
    if(!row) return res.json({ok:true, message:'not_in_queue'});
    const mid = row.match_id;
    db.run('DELETE FROM match_players WHERE user_id = ?', [uid], function(dErr){
      if(dErr) return res.status(500).json({ok:false, error:'db_error'});
      // if match has zero players now, remove match
      db.get('SELECT COUNT(id) as cnt FROM match_players WHERE match_id = ?', [mid], (cErr,cRow)=>{
        if(cErr) return res.status(500).json({ok:false, error:'db_error'});
        const cnt = (cRow && cRow.cnt) || 0;
        if(cnt === 0){
          db.run('DELETE FROM matches WHERE id = ?', [mid]);
        } else {
          db.run('UPDATE matches SET status = ? WHERE id = ?', ['waiting', mid]);
        }
        return res.json({ok:true, message:'left', match_id: mid});
      });
    });
  });
});

app.get('/api/matchmaking/status/:matchId', authMiddleware, (req,res)=>{
  const mid = req.params.matchId;
  db.get('SELECT id,status,created_at FROM matches WHERE id = ?', [mid], (err,row)=>{
    if(err) return res.status(500).json({ok:false, error:'db_error'});
    if(!row) return res.status(404).json({ok:false, error:'not_found'});
    db.all('SELECT user_id FROM match_players WHERE match_id = ?', [mid], (e2, players)=>{
      if(e2) return res.status(500).json({ok:false, error:'db_error'});
      res.json({ok:true, match: row, players: players.map(p=>p.user_id)});
    });
  });
});

const port = process.env.API_PORT || 3000;
app.listen(port, ()=>logger.info(`Auth API running on http://localhost:${port}`));
