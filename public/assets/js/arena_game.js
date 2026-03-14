(function(){
  function init(containerId){
    containerId = containerId || 'arena';
    const container=document.getElementById(containerId);
    while(container.firstChild) container.removeChild(container.firstChild);
    const scene=new THREE.Scene();
    const camera=new THREE.PerspectiveCamera(60,container.clientWidth/container.clientHeight,0.1,1000);
    const renderer=new THREE.WebGLRenderer({antialias:true});
    renderer.setSize(container.clientWidth,container.clientHeight);
    container.appendChild(renderer.domElement);

    // Intentar cargar un modelo GLB con GLTFLoader si está disponible
    let loaded = false;
    try{
      if(THREE && THREE.GLTFLoader){
        const loader = new THREE.GLTFLoader();
        const url = 'https://threejs.org/examples/models/gltf/DamagedHelmet/glTF/DamagedHelmet.gltf';
        loader.load(url, gltf =>{
          const model = gltf.scene || gltf.scenes[0];
          model.scale.setScalar(2);
          scene.add(model);
          loaded = true;
        }, undefined, err=>{
          console.warn('Error cargando GLTF', err);
        });
      }
    }catch(e){ console.warn('GLTFLoader no disponible',e); }

    // Fallback: simple arena background + ground + central statue placeholder
    try{
      const loader = new THREE.TextureLoader();
      loader.load('assets/images/bg_arena.svg', tex => { scene.background = tex; }, undefined, ()=>{});
    }catch(e){}
    const groundGeo = new THREE.PlaneGeometry(6,6);
    const groundMat = new THREE.MeshStandardMaterial({color:0x1a1511});
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI/2;
    ground.position.y = -0.6;
    scene.add(ground);

    // central statue / player placeholder
    const statGeo = new THREE.CylinderGeometry(0.25,0.25,0.6,12);
    const statMat = new THREE.MeshStandardMaterial({color:0xb8872a});
    const statue = new THREE.Mesh(statGeo, statMat);
    statue.position.set(0, -0.25, 0);
    scene.add(statue);

    // remote players map
    const remotePlayers = new Map();

    function getOrCreateRemote(id){
      if(remotePlayers.has(id)) return remotePlayers.get(id);
      const geo = new THREE.SphereGeometry(0.2,8,8);
      const mat = new THREE.MeshStandardMaterial({color:0x2a9bd8});
      const m = new THREE.Mesh(geo,mat);
      m.position.set(0,0,0);
      scene.add(m);
      remotePlayers.set(id,m);
      return m;
    }

    const light=new THREE.DirectionalLight(0xffffff,1);
    light.position.set(5,10,7);
    scene.add(light);

    camera.position.z=3;

    function onResize(){
      camera.aspect=container.clientWidth/container.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth,container.clientHeight);
    }
    window.addEventListener('resize',onResize);

    // update loop with interpolation for remote players
    function animate(){
      requestAnimationFrame(animate);
      // interpolate remote players towards target positions
      remotePlayers.forEach(entry=>{
        const m = entry;
        if(m.__target){
          m.position.x += (m.__target.x - m.position.x) * 0.2;
          m.position.y += (m.__target.y - m.position.y) * 0.2;
        }
      });
      renderer.render(scene,camera);
    }
    animate();

    // expose simple API for remote updates
    window.arena_game = window.arena_game || {};
    window.arena_game.updateRemotePlayer = function(id,x,y){
      try{ const p = getOrCreateRemote(id); // store as target for interpolation
        p.__target = { x: x, y: y };
      }catch(e){}
    };

    // periodic local position callback to be sent over WS
    if(!window.arena_game_local_interval){
      window.arena_game_local_interval = setInterval(()=>{
        if(window.onLocalPositionUpdate && typeof window.onLocalPositionUpdate === 'function'){
          // use statue position as local player
          window.onLocalPositionUpdate({ x: statue.position.x, y: statue.position.z });
        }
      }, 200);
    }
  }
  window.arena_game = window.arena_game || {};
  window.arena_game.init = init;
})();