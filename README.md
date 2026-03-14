# Legends Prototype

Scaffold mínimo para replicar visualmente la landing y la escena de arena con WebSocket echo server.

Requisitos:
- Node.js (para el servidor WS)
- Python (opcional para servir `public/` localmente)

Instalación y ejecución:

```bash
npm install
npm run start:ws
# en otra terminal sirve la carpeta public
python -m http.server 8000 --directory public
# abrir en el navegador:
# http://localhost:8000
```

Próximos pasos sugeridos:
- Implementar API de autenticación (server/api)
- Reemplazar cubo placeholder por GLB con Three.js
- Añadir inventario y lógica de matchmaking