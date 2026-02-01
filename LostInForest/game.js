import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';

// --- UTILS ---
function pseudoRandom(x, z) {
    return ((Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1 + 1) % 1;
}

// --- GLOBALS ---
let camera, scene, renderer, controls;
let moveForward = false, moveBackward = false, moveLeft = false, moveRight = false;
let velocity = new THREE.Vector3();

// Chunks
const chunks = new Map();
const chunkSize = 50; 
const renderDistance = 4;

// Day/Night Cycle
let timeOfDay = 0.5; 
const cycleDuration = 300; 
let sunLight, hemiLight;

// Raycaster for Chopping
const raycaster = new THREE.Raycaster();

// Fallen trees - persistent storage
const fallenTrees = [];

// Closest fallen tree for pickup
let closestFallenTree = null;
const pickupDistance = 3.0;

// Held tree
let heldTree = null;

// Water config (globals)
const riverX = 50;
const lakeZ = 100;
const riverStartZ = -100;
const riverWidth = 2.5;
const lakeRadius = 25;
const waterOffset = 0.06; // slightly above ground to avoid z-fighting

let riverMesh = null, riverBedMesh = null;
let lakeMesh = null, lakeBedMesh = null;

function isInRiver(x, z) {
    if (z < riverStartZ || z > lakeZ) return false;
    return Math.abs(x - riverX) <= riverWidth * 0.5;
}

function isInLake(x, z) {
    const dx = x - riverX;
    const dz = z - lakeZ;
    return (dx*dx + dz*dz) <= (lakeRadius * lakeRadius);
}

function isInWater(x, z) {
    return isInRiver(x, z) || isInLake(x, z);
}

function waterHeightAt(x, z) {
    if (isInLake(x, z)) {
        return getTerrainHeight(riverX, lakeZ) + waterOffset;
    }
    if (isInRiver(x, z)) {
        // Keep surface level per z, flat across width
        return getTerrainHeight(riverX, z) + waterOffset;
    }
    return -Infinity;
}

// Find indicator removed
let trunkMat, leavesMat, bushMat, flowerStemMat, flowerHeadMats = [];
let waterMat;

const clock = new THREE.Clock(); 

init();
animate();

function init() {
    // SCENE
    scene = new THREE.Scene();
    
    // CAMERA
    camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.y = 1.6; 
    camera.userData = { radius: 0.5 };

    // LIGHTING
    hemiLight = new THREE.HemisphereLight(0xffffff, 0x444444, 1.0); 
    scene.add(hemiLight);

    sunLight = new THREE.DirectionalLight(0xffffee, 1.5);
    sunLight.position.set(100, 100, 100);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    const d = 50;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    scene.add(sunLight);
    scene.add(sunLight.target); 

    const spotLight = new THREE.SpotLight(0xffaa00, 5, 30, 0.5, 0.5, 1);
    spotLight.position.set(0, 0, 0); 
    spotLight.target.position.set(0, 0, -1);
    camera.add(spotLight);
    camera.add(spotLight.target);
    scene.add(camera);

    // MATERIALS
    trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3c2a, roughness: 1.0 });
    leavesMat = new THREE.MeshStandardMaterial({ color: 0x1a4a1a, roughness: 0.9, flatShading: true });
    bushMat = new THREE.MeshStandardMaterial({ color: 0x2d4c1e, roughness: 0.9 });
    flowerStemMat = new THREE.MeshStandardMaterial({ color: 0x228b22 });
    flowerHeadMats = [
        new THREE.MeshStandardMaterial({ color: 0xff0000 }), 
        new THREE.MeshStandardMaterial({ color: 0xffffff }), 
        new THREE.MeshStandardMaterial({ color: 0xffff00 }), 
        new THREE.MeshStandardMaterial({ color: 0xaa00ff }), 
    ];

    // Water material (darker, slightly translucent)
    waterMat = new THREE.MeshStandardMaterial({
        color: 0x1e6a88,
        emissive: 0x0a2a36,
        emissiveIntensity: 0.15,
        metalness: 0.2,
        roughness: 0.35,
        transparent: true,
        opacity: 0.65
    });

    // RENDERER
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    document.body.appendChild(renderer.domElement);

    // CONTROLS
    controls = new PointerLockControls(camera, document.body);
    const instructions = document.getElementById('instructions');
    instructions.addEventListener('click', () => controls.lock());
    controls.addEventListener('lock', () => instructions.style.display = 'none');
    controls.addEventListener('unlock', () => instructions.style.display = 'block');
    scene.add(controls.getObject());

    // INPUT
    const onKeyDown = (event) => {
        switch (event.code) {
            case 'ArrowUp': case 'KeyW': moveForward = true; break;
            case 'ArrowLeft': case 'KeyA': moveLeft = true; break;
            case 'ArrowDown': case 'KeyS': moveBackward = true; break;
            case 'ArrowRight': case 'KeyD': moveRight = true; break;
        }
    };
    const onKeyUp = (event) => {
        switch (event.code) {
            case 'ArrowUp': case 'KeyW': moveForward = false; break;
            case 'ArrowLeft': case 'KeyA': moveLeft = false; break;
            case 'ArrowDown': case 'KeyS': moveBackward = false; break;
            case 'ArrowRight': case 'KeyD': moveRight = false; break;
        }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);
    // Tree Chopping Trigger
    window.addEventListener('mousedown', (event) => {
        if (event.button === 0 && controls.isLocked) {
             chopTree();
        }
    });

    // Also support clicking the UI button specifically (if pointer unlocked)
    const axeBtn = document.getElementById('axe-button');
    if(axeBtn) axeBtn.addEventListener('click', chopTree);
    
    // Pickup button
    const pickupBtn = document.getElementById('pickup-button');
    if(pickupBtn) pickupBtn.addEventListener('click', pickupTree);
    
    // Drop button
    const dropBtn = document.getElementById('drop-button');
    if(dropBtn) dropBtn.addEventListener('click', dropTree);
    
    // Find feature removed

    window.addEventListener('resize', onWindowResize);

    // Position player near the river and face it for visibility
    camera.position.x = riverX - 5;
    camera.position.z = 0;
    camera.rotation.y = -Math.PI / 2; // look toward +X (toward the river)

    // Initial Gen around starting position
    updateEnvironment(0);
    updateChunks();
    const startY = getTerrainHeight(camera.position.x, camera.position.z);
    camera.position.y = startY + 1.6;

    // Create river and lake
    createRiverAndLake();
}

function chopTree() {
    // Cast ray from camera forward
    const direction = new THREE.Vector3();
    camera.getWorldDirection(direction);
    raycaster.set(camera.position, direction);
    
    // Check all scene objects
    const intersects = raycaster.intersectObjects(scene.children, true);
    
    for (let i = 0; i < intersects.length; i++) {
        let object = intersects[i].object;
        let treeGroup = null;
        
        // Traverse up to find tree
        for (let j = 0; j < 10; j++) {
            if (!object) break;
            if (object.userData && object.userData.isTree) {
                treeGroup = object;
                break;
            }
            object = object.parent;
        }
        
        if (treeGroup && !treeGroup.userData.chopped) {
            const dist = camera.position.distanceTo(intersects[i].point);
            if (dist < 4.0) {
                removeTree(treeGroup);
                break;
            }
        }
    }
}

function pickupTree() {
    if (closestFallenTree) {
        heldTree = closestFallenTree;
        closestFallenTree = null;
    }
}

function dropTree() {
    if (heldTree) {
        // Place tree on ground at player's feet
        const groundH = getTerrainHeight(camera.position.x, camera.position.z);
        heldTree.position.y = groundH;
        heldTree = null;
        const dropBtn = document.getElementById('drop-button');
        if (dropBtn) dropBtn.style.display = 'none';
    }
}

// Find feature removed

function removeTree(treeGroup) {
    if (treeGroup.userData.chopped) return;
    treeGroup.userData.chopped = true;
    
    // 1. Get world position before any changes
    const worldPos = new THREE.Vector3();
    treeGroup.getWorldPosition(worldPos);
    
    // 2. Clone the tree completely (with trunk only after removing foliage)
    const fallenTree = new THREE.Group();
    fallenTree.position.copy(worldPos);
    fallenTree.scale.copy(treeGroup.scale);
    fallenTree.rotation.copy(treeGroup.rotation);
    
    // 3. Copy only trunk meshes to fallen tree
    treeGroup.traverse((child) => {
        if (child.isMesh && child.material === trunkMat) {
            const clonedMesh = new THREE.Mesh(
                child.geometry.clone(),
                child.material
            );
            clonedMesh.position.copy(child.position);
            clonedMesh.rotation.copy(child.rotation);
            clonedMesh.scale.copy(child.scale);
            clonedMesh.castShadow = true;
            clonedMesh.receiveShadow = true;
            fallenTree.add(clonedMesh);
        }
    });
    
    // 4. Add fallen tree directly to scene (permanent)
    scene.add(fallenTree);
    fallenTrees.push(fallenTree);
    
    console.log('Fallen tree added at:', worldPos, 'with', fallenTree.children.length, 'meshes');
    
    // 5. Remove original tree from chunk
    if (treeGroup.parent) {
        treeGroup.parent.remove(treeGroup);
    }
    
    // 6. Remove collision
    const chunkKey = treeGroup.userData.chunkKey;
    if (chunks.has(chunkKey)) {
        const chunk = chunks.get(chunkKey);
        const obsIndex = chunk.obstacles.indexOf(treeGroup.userData.obstacle);
        if (obsIndex > -1) {
            chunk.obstacles.splice(obsIndex, 1);
        }
    }
    
    // 7. Animate fallen tree
    const fallDuration = 1.0;
    const startTime = Date.now();
    const startY = worldPos.y;
    const treeHeight = 5 * fallenTree.scale.y;
    
    const fallAngle = Math.random() * Math.PI * 2;
    const fallAxis = new THREE.Vector3(Math.cos(fallAngle), 0, Math.sin(fallAngle));
    
    function animateFall() {
        const elapsed = (Date.now() - startTime) / 1000;
        const progress = Math.min(elapsed / fallDuration, 1.0);
        
        const tiltAmount = progress * (Math.PI * 0.5);
        const quat = new THREE.Quaternion();
        quat.setFromAxisAngle(fallAxis, tiltAmount);
        fallenTree.quaternion.copy(quat);
        
        // Keep Y position fixed - don't sink into ground
        fallenTree.position.y = startY;
        
        if (progress < 1.0) {
            requestAnimationFrame(animateFall);
        } else {
            console.log('Fall animation complete. Tree at:', fallenTree.position, 'Visible:', fallenTree.visible);
        }
    }
    
    animateFall();
}

function onWindowResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
}

function getTerrainHeight(worldX, worldZ) {
    const base = Math.sin(worldX * 0.02) * Math.cos(worldZ * 0.02) * 2;
    const detail = Math.sin(worldX * 0.1 + 5) * Math.sin(worldZ * 0.1) * 0.5;
    return base + detail;
}

function getPathFactor(x, z) {
    const pathCenter = Math.sin(z * 0.03) * 15 + Math.cos(z * 0.01) * 5;
    const dist = Math.abs(x - pathCenter);
    if (dist < 3) return 0;
    if (dist < 5) return (dist - 3) / 2;
    return 1;
}

function createRiverAndLake() {
    // Continuous river mesh
    const riverLength = (lakeZ - riverStartZ);
    const lengthSegments = Math.max(50, Math.floor(riverLength / 2));
    const riverGeo = new THREE.PlaneGeometry(riverWidth, riverLength, 1, lengthSegments);
    riverGeo.rotateX(-Math.PI / 2);
    riverGeo.translate(riverX, 0, (riverStartZ + lakeZ) * 0.5);

    const pos = riverGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vz = pos.getZ(i);
        const worldX = vx; // after translate, x is already around riverX
        const worldZ = vz; // after translate, z is in world space
        const y = getTerrainHeight(riverX, worldZ) + waterOffset;
        pos.setY(i, y);
    }
    pos.needsUpdate = true;

    riverMesh = new THREE.Mesh(riverGeo, waterMat);
    riverMesh.receiveShadow = true;
    scene.add(riverMesh);

    // River bed (slightly wider and lower for depth look)
    const bedGeo = new THREE.PlaneGeometry(riverWidth + 2.0, riverLength, 1, lengthSegments);
    bedGeo.rotateX(-Math.PI / 2);
    bedGeo.translate(riverX, 0, (riverStartZ + lakeZ) * 0.5);
    const bedPos = bedGeo.attributes.position;
    for (let i = 0; i < bedPos.count; i++) {
        const vz = bedPos.getZ(i);
        const y = getTerrainHeight(riverX, vz) - 0.25; // lower than water
        bedPos.setY(i, y);
    }
    bedPos.needsUpdate = true;
    const riverBedMat = new THREE.MeshStandardMaterial({ color: 0x143a4a, roughness: 1.0, metalness: 0.0, transparent: true, opacity: 0.6 });
    riverBedMesh = new THREE.Mesh(bedGeo, riverBedMat);
    riverBedMesh.receiveShadow = true;
    scene.add(riverBedMesh);

    // Lake mesh
    const lakeSegments = 64;
    const lakeGeo = new THREE.CircleGeometry(lakeRadius, lakeSegments);
    lakeGeo.rotateX(-Math.PI / 2);
    const lakeY = getTerrainHeight(riverX, lakeZ) + waterOffset;
    lakeGeo.translate(riverX, lakeY, lakeZ);
    lakeMesh = new THREE.Mesh(lakeGeo, waterMat);
    lakeMesh.receiveShadow = true;
    scene.add(lakeMesh);

    // Lake bed
    const lakeBedGeo = new THREE.CircleGeometry(lakeRadius + 3, 64);
    lakeBedGeo.rotateX(-Math.PI / 2);
    lakeBedGeo.translate(riverX, lakeY - 0.35, lakeZ);
    const lakeBedMat = new THREE.MeshStandardMaterial({ color: 0x0e2a36, roughness: 1.0, metalness: 0.0, transparent: true, opacity: 0.65 });
    lakeBedMesh = new THREE.Mesh(lakeBedGeo, lakeBedMat);
    lakeBedMesh.receiveShadow = true;
    scene.add(lakeBedMesh);
}

function updateEnvironment(dt) {
    timeOfDay += dt / cycleDuration;
    if (timeOfDay > 1) timeOfDay = 0;

    const angle = (timeOfDay - 0.25) * Math.PI * 2; 
    const sunDist = 100;
    
    sunLight.position.set(
        camera.position.x + Math.cos(angle) * sunDist,
        camera.position.y + Math.sin(angle) * sunDist, 
        camera.position.z + 50
    );

    const sunHeight = Math.sin(angle);
    let skyColor, fogColor;

    if (sunHeight > 0.2) {
        skyColor = new THREE.Color(0x87CEEB);
        fogColor = new THREE.Color(0x87CEEB);
    } else if (sunHeight > -0.2) {
        const t = (sunHeight + 0.2) / 0.4; 
        const daySky = new THREE.Color(0x87CEEB);
        const nightSky = new THREE.Color(0x050510);
        const sunset = new THREE.Color(0xffaa44);
        skyColor = sunHeight > 0 ? sunset.clone().lerp(daySky, t * 2 - 1) : nightSky.clone().lerp(sunset, t * 2);
        fogColor = skyColor;
    } else {
        skyColor = new THREE.Color(0x050510);
        fogColor = new THREE.Color(0x020202);
    }

    scene.background = skyColor;
    if (!scene.fog) scene.fog = new THREE.FogExp2(fogColor, 0.015);
    scene.fog.color.copy(fogColor);
    
    sunLight.intensity = Math.max(0, sunHeight) * 1.5;
    
    const dayHemi = new THREE.Color(0xffffff);
    const nightHemi = new THREE.Color(0x1a1a33); 
    hemiLight.color.lerpColors(nightHemi, dayHemi, Math.max(0, sunHeight));
    hemiLight.groundColor.lerpColors(new THREE.Color(0x050510), new THREE.Color(0x444444), Math.max(0, sunHeight));
    hemiLight.intensity = 0.5 + Math.max(0, sunHeight) * 0.5;
}

function updateChunks() {
    const cx = Math.floor(camera.position.x / chunkSize);
    const cz = Math.floor(camera.position.z / chunkSize);
    const needed = new Set();
    
    for (let x = -renderDistance; x <= renderDistance; x++) {
        for (let z = -renderDistance; z <= renderDistance; z++) {
            const key = `${cx + x},${cz + z}`;
            needed.add(key);
            if (!chunks.has(key)) generateChunk(cx + x, cz + z);
        }
    }
    
    for (const [key, data] of chunks) {
        if (!needed.has(key)) {
            scene.remove(data.group);
            chunks.delete(key);
        }
    }
}

function generateChunk(cx, cz) {
    const group = new THREE.Group();
    group.position.set(cx * chunkSize, 0, cz * chunkSize);
    
    const obstacles = [];

    // GROUND
    const segs = 32;
    const geo = new THREE.PlaneGeometry(chunkSize, chunkSize, segs, segs);
    geo.rotateX(-Math.PI / 2);
    
    const count = geo.attributes.position.count;
    const colors = [];
    const pos = geo.attributes.position;
    
    for (let i = 0; i < count; i++) {
        const x = pos.getX(i) + cx * chunkSize;
        const z = pos.getZ(i) + cz * chunkSize;
        pos.setY(i, getTerrainHeight(x, z));
        
        const pathF = getPathFactor(x, z);
        const noise = pseudoRandom(x, z);

        if (pathF < 0.1) {
            colors.push(0.55, 0.45, 0.35); 
        } else if (pathF < 1) {
             const r = 0.55 * (1-pathF) + (0.1 + noise*0.05) * pathF;
             const g = 0.45 * (1-pathF) + (0.25 + noise*0.1) * pathF;
             const b = 0.35 * (1-pathF) + 0.1 * pathF;
             colors.push(r, g, b);
        } else {
            colors.push(0.1 + noise * 0.05, 0.25 + noise * 0.15, 0.1 + noise * 0.05);
        }
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    
    const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ 
        vertexColors: true, 
        roughness: 1.0, 
    }));
    ground.receiveShadow = true;
    group.add(ground);

    // VEGETATION
    const treeCount = 80;
    for (let i = 0; i < treeCount; i++) {
        const lx = (pseudoRandom(cx * i, cz * i) * chunkSize) - chunkSize/2;
        const lz = (pseudoRandom(cx * i + 99, cz * i + 99) * chunkSize) - chunkSize/2;
        const wx = cx * chunkSize + lx;
        const wz = cz * chunkSize + lz;
        if (isInWater(wx, wz)) continue; // no trees in water
        
        if (getPathFactor(wx, wz) < 0.8) continue; 

        const y = getTerrainHeight(wx, wz);
        const seed = i + cx * 100 + cz * 1000;
        
        const type = pseudoRandom(seed, seed);
        if (type > 0.4) {
            const treeMesh = createDetailedTree(group, lx, y, lz, seed);
            
            const obs = { x: wx, z: wz, r: 0.6 };
            obstacles.push(obs);
            
            treeMesh.userData.isTree = true;
            treeMesh.userData.obstacle = obs;
            treeMesh.userData.chunkKey = `${cx},${cz}`;

        } else if (type > 0.15) {
            createBush(group, lx, y, lz, seed);
        } else {
            // Rocks (avoid placing in water)
            if (!isInWater(wx, wz)) {
                createRock(group, lx, y, lz, seed);
            }
        }
    }

    const fillerCount = 100;
    for (let i = 0; i < fillerCount; i++) {
        const lx = (pseudoRandom(cx * i + 50, cz * i + 50) * chunkSize) - chunkSize/2;
        const lz = (pseudoRandom(cx * i + 150, cz * i + 150) * chunkSize) - chunkSize/2;
        const wx = cx * chunkSize + lx;
        const wz = cz * chunkSize + lz;
        if (getPathFactor(wx, wz) < 0.5) continue; 
        if (isInWater(wx, wz)) continue; // no flowers/grass in water

        const y = getTerrainHeight(wx, wz);
        const rand = Math.random();
        if (rand > 0.7) {
            createFlower(group, lx, y, lz, i);
        } else if (rand > 0.5) {
            createGrassTuft(group, lx, y, lz, i);
        }
    }
    
    scene.add(group);
    chunks.set(`${cx},${cz}`, { group: group, obstacles: obstacles });
}

function createDetailedTree(group, x, y, z, seed) {
    const tree = new THREE.Group();
    tree.position.set(x, y, z);
    
    const s = 1.5 + pseudoRandom(seed, 1) * 1.5; 
    tree.scale.set(s, s, s);
    tree.rotation.y = pseudoRandom(seed, 2) * Math.PI * 2;

    const trunkH = 3 + pseudoRandom(seed, 3);
    const trunkGeo = new THREE.CylinderGeometry(0.1, 0.25, trunkH, 6);
    const trunk = new THREE.Mesh(trunkGeo, trunkMat);
    trunk.position.y = trunkH / 2;
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    tree.add(trunk);

    const levels = 4;
    for (let i = 0; i < levels; i++) {
        const levelY = (trunkH * 0.4) + (i * trunkH * 0.18);
        const radius = 1.2 - (i * 0.25);
        const foliageGeo = new THREE.ConeGeometry(radius, 1.5, 7);
        const foliage = new THREE.Mesh(foliageGeo, leavesMat);
        foliage.position.y = levelY + 0.5;
        foliage.castShadow = true; 
        tree.add(foliage);
    }
    
    group.add(tree);
    return tree;
}

function createBush(group, x, y, z, seed) {
    const count = 3 + Math.floor(pseudoRandom(seed, 9) * 4);
    const bushGroup = new THREE.Group();
    bushGroup.position.set(x, y, z);
    
    for(let k=0; k<count; k++) {
        const r = 0.3 + pseudoRandom(seed + k, k) * 0.3;
        const mesh = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), bushMat);
        mesh.position.set(
            (pseudoRandom(seed + k, 1) - 0.5) * 1.0,
            r * 0.8,
            (pseudoRandom(seed + k, 2) - 0.5) * 1.0
        );
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        bushGroup.add(mesh);
    }
    group.add(bushGroup);
}

function createFlower(group, x, y, z, seed) {
    const mat = flowerHeadMats[Math.floor(Math.random() * flowerHeadMats.length)];
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.3, 3), flowerStemMat);
    stem.position.set(x, y + 0.15, z);
    
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), mat);
    head.position.set(0, 0.15, 0);
    head.rotation.y = Math.random();
    head.rotation.x = Math.random();
    
    stem.add(head);
    group.add(stem);
}

function createRock(group, x, y, z, seed) {
    const rockSize = 0.3 + pseudoRandom(seed, 1) * 0.4;
    const rockGeo = new THREE.IcosahedronGeometry(rockSize, 2);
    const rockMat = new THREE.MeshStandardMaterial({ 
        color: 0x666666, 
        roughness: 0.9,
        metalness: 0.0
    });
    const rock = new THREE.Mesh(rockGeo, rockMat);
    rock.position.set(x, y + rockSize * 0.8, z);
    rock.rotation.set(
        pseudoRandom(seed, 2) * Math.PI,
        pseudoRandom(seed, 3) * Math.PI,
        pseudoRandom(seed, 4) * Math.PI
    );
    rock.castShadow = true;
    rock.receiveShadow = true;
    group.add(rock);
}

function createGrassTuft(group, x, y, z, seed) {
    const grassGroup = new THREE.Group();
    grassGroup.position.set(x, y, z);
    
    const bladeCount = 4 + Math.floor(pseudoRandom(seed, 1) * 4);
    for (let i = 0; i < bladeCount; i++) {
        const angle = (i / bladeCount) * Math.PI * 2;
        const bladeGeo = new THREE.PlaneGeometry(0.05, 0.3);
        const bladeMat = new THREE.MeshStandardMaterial({ 
            color: 0x2d5a2d,
            side: THREE.DoubleSide
        });
        const blade = new THREE.Mesh(bladeGeo, bladeMat);
        
        blade.position.set(
            Math.cos(angle) * 0.1,
            0.15,
            Math.sin(angle) * 0.1
        );
        blade.rotation.z = angle;
        blade.castShadow = true;
        grassGroup.add(blade);
    }
    
    group.add(grassGroup);
}

function checkCollision(x, z) {
    const playerRadius = 0.5;
    
    for (const chunkData of chunks.values()) {
        for (const obs of chunkData.obstacles) {
            const dx = x - obs.x;
            const dz = z - obs.z;
            const distSq = dx*dx + dz*dz;
            const minDist = playerRadius + obs.r;
            if (distSq < minDist * minDist) {
                return true; 
            }
        }
    }
    return false;
}

function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.1);

    updateEnvironment(dt);
    
    // Find feature removed: no compass updates
    
    // Update held tree position - follow camera
    if (heldTree && controls.isLocked) {
        const offset = new THREE.Vector3(0.1, -1.2, -0.3); // Hold centered, at hip level, in front
        offset.applyQuaternion(camera.quaternion);
        heldTree.position.copy(camera.position).add(offset);
        
        // Rotate it 90 degrees to lay it horizontal
        heldTree.rotation.set(Math.PI * 0.5, 0, 0);
    }
    
    // Check for closest fallen tree for pickup
    closestFallenTree = null;
    let minDist = pickupDistance;
    if (!heldTree) {
        for (const tree of fallenTrees) {
            const dist = camera.position.distanceTo(tree.position);
            if (dist < minDist) {
                minDist = dist;
                closestFallenTree = tree;
            }
        }
    }
    
    // Show/hide pickup button
    const pickupBtn = document.getElementById('pickup-button');
    if (pickupBtn) {
        if (closestFallenTree && controls.isLocked && !heldTree) {
            pickupBtn.style.display = 'flex';
            pickupBtn.style.visibility = 'visible';
            pickupBtn.style.opacity = '1';
        } else {
            pickupBtn.style.display = 'none';
        }
    }
    
    // Show/hide drop button
    const dropBtn = document.getElementById('drop-button');
    if (dropBtn) {
        if (heldTree && controls.isLocked) {
            dropBtn.style.display = 'flex';
            dropBtn.style.visibility = 'visible';
            dropBtn.style.opacity = '1';
        } else {
            dropBtn.style.display = 'none';
        }
    }

    if (controls.isLocked) {
        updateChunks();

        const speed = 15.0; 
        
        const forward = new THREE.Vector3();
        const right = new THREE.Vector3();
        
        camera.getWorldDirection(forward);
        forward.y = 0;
        forward.normalize();
        
        right.crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
        
        velocity.x -= velocity.x * 10.0 * dt;
        velocity.z -= velocity.z * 10.0 * dt;
        
        const inputForward = Number(moveForward) - Number(moveBackward);
        const inputRight = Number(moveRight) - Number(moveLeft);
        
        if (moveForward || moveBackward) {
            velocity.x += forward.x * inputForward * speed * 10 * dt;
            velocity.z += forward.z * inputForward * speed * 10 * dt;
        }
        if (moveLeft || moveRight) {
            velocity.x += right.x * inputRight * speed * 10 * dt;
            velocity.z += right.z * inputRight * speed * 10 * dt;
        }

        let newX = camera.position.x + velocity.x * dt;
        let newZ = camera.position.z + velocity.z * dt;

        if (checkCollision(newX, newZ)) {
             if (!checkCollision(newX, camera.position.z)) {
                 newZ = camera.position.z;
             }
             else if (!checkCollision(camera.position.x, newZ)) {
                 newX = camera.position.x;
             } 
             else {
                 newX = camera.position.x;
                 newZ = camera.position.z;
             }
        }

        camera.position.x = newX;
        camera.position.z = newZ;
        
        const groundH = getTerrainHeight(camera.position.x, camera.position.z);
        if (isInWater(camera.position.x, camera.position.z)) {
            const wH = waterHeightAt(camera.position.x, camera.position.z);
            camera.position.y = Math.max(groundH, wH) + 1.6; // don't sink below water surface
        } else {
            camera.position.y = groundH + 1.6;
        }
    }

    renderer.render(scene, camera);
}
