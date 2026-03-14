const WebSocket = require('ws');
const http = require('http');
const url = require('url');
const fetch = require('node-fetch');
const logger = require('../utils/logger');

const port = process.env.WS_PORT || 8080;
const server = http.createServer();
const wss = new WebSocket.Server({ server });

// On connection, validate token by calling API /api/validate_token
wss.on('connection', async (ws, req) => {
  const qs = url.parse(req.url, true).query;
  const token = qs.token;
  if(!token){ ws.close(4001, 'no_token'); return; }
  try{
    const res = await fetch(`http://localhost:3000/api/validate_token?token=${encodeURIComponent(token)}`);
    if(res.status !== 200){ ws.close(4003, 'unauthorized'); return; }
    const body = await res.json();
    ws.userId = body.user_id;
  }catch(err){ logger.warn('token validation failed', err); ws.close(4002,'validation_error'); return; }

  ws.send(JSON.stringify({ type: 'welcome', userId: ws.userId }));
  ws.on('message', message => {
    try{
      const txt = message.toString();
      logger.info('received from', ws.userId, ':', txt);
      const msg = JSON.parse(txt);
      msg.from = ws.userId;
      // Lightweight validation for allowed message types
      if(msg.type === 'position'){
        if(typeof msg.x === 'number' && typeof msg.y === 'number'){
          // broadcast to all clients
          wss.clients.forEach(function each(client) {
            if (client.readyState === WebSocket.OPEN) {
              client.send(JSON.stringify(msg));
            }
          });
        } else {
          logger.warn('Invalid position message format from', ws.userId);
        }
      } else if(msg.type === 'action'){
        // allow action messages through
        wss.clients.forEach(function each(client) {
          if (client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify(msg));
          }
        });
      } else {
        logger.warn('Ignored unexpected WS message type', msg.type || 'unknown');
      }
    }catch(e){ logger.error('ws msg parse err', e); }
  });
});

server.listen(port, ()=> logger.info(`WebSocket server running on ws://localhost:${port}`));
