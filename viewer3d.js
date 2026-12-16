import * as THREE from 'https://esm.sh/three@0.170.0';
import { OrbitControls } from 'https://esm.sh/three@0.170.0/examples/jsm/controls/OrbitControls.js';

// Échelle : 1 unité Three.js = 1 mètre (plan 2D en cm -> diviser par 100)
// Origine centrée autour de (338 cm, 400 cm) -> (0, 0) en X/Z
const CX = 3.38;
const CZ = 4.00;
const SCALE = 0.01; // cm -> m
const FLOOR_HEIGHT = 2.75; // hauteur entre 3e et 4e étage (dalle + 2.50m sous plafond)

const px = (xCm) => xCm * SCALE - CX;
const pz = (yCm) => yCm * SCALE - CZ;

let renderer, scene, camera, controls, animId;
let containerEl = null;
let floor3Group = null;
let floor4Group = null;
let furniture3Group = null;
let furniture4Group = null;
let wallMeshes = [];
let currentMode = 'duplex'; // 'duplex' | '3e' | '4e'
let wallCutMode = true; // true = murs mi-hauteur (1.35m) pour voir dedans, false = murs hauts (2.48m)
let showFurniture3D = true;
let walkMode = false;
let walkYaw = Math.PI; // regarde vers le Sud (balcon)
let walkPitch = -0.08;
let walkFloor = '3e';
let walkDragging = false;
let walkLastX = 0, walkLastY = 0;
const walkKeys = { fwd: false, back: false, left: false, right: false };
let isInitialized = false;
let isVisible = false;

const WALK_SPOTS = {
  entree:   { floor: '3e', x: 295, y: 80,  yaw: Math.PI,      label: 'Entrée' },
  sejour:   { floor: '3e', x: 480, y: 340, yaw: Math.PI - 0.25, label: 'Séjour' },
  cuisine:  { floor: '3e', x: 165, y: 520, yaw: Math.PI + 0.4,  label: 'Cuisine' },
  sde3:     { floor: '3e', x: 150, y: 150, yaw: -Math.PI / 2,   label: 'Salle d\'eau' },
  balcon1:  { floor: '3e', x: 338, y: 745, yaw: 0,              label: 'Balcon 1' },
  degag4:   { floor: '4e', x: 335, y: 205, yaw: Math.PI,        label: 'Dégagement' },
  ch1:      { floor: '4e', x: 565, y: 380, yaw: Math.PI - 0.15, label: 'Chambre 1' },
  ch2:      { floor: '4e', x: 347, y: 380, yaw: Math.PI,        label: 'Chambre 2' },
  ch3:      { floor: '4e', x: 130, y: 420, yaw: Math.PI + 0.15, label: 'Chambre 3' },
  sdb4:     { floor: '4e', x: 125, y: 115, yaw: 0,              label: 'Salle de bains' },
  balcon2:  { floor: '4e', x: 338, y: 810, yaw: 0,              label: 'Balcon 2' }
};

// Générateur de textures procédurales haute définition (Parquet, Carrelage, Balcon)
function makeParquetTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#c8a984';
  ctx.fillRect(0, 0, 256, 256);
  const cols = 4;
  const colW = 256 / cols;
  const tones = ['#d3b692', '#c2a078', '#cca982', '#be9b72'];
  for (let i = 0; i < cols; i++) {
    ctx.fillStyle = tones[i % tones.length];
    ctx.fillRect(i * colW, 0, colW, 256);
    ctx.strokeStyle = '#9f7f5b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(i * colW, 0);
    ctx.lineTo(i * colW, 256);
    ctx.stroke();
    // Joints horizontaux décalés
    const jY = ((i * 83) + 45) % 256;
    ctx.beginPath();
    ctx.moveTo(i * colW, jY);
    ctx.lineTo((i + 1) * colW, jY);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.repeat.set(1.2, 1.2);
  return tex;
}

function makeTileTexture(bgColor = '#dcd8d2', groutColor = '#b8b1a8', tilesPerUnit = 2.5) {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = groutColor;
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, 125, 125);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.repeat.set(tilesPerUnit, tilesPerUnit);
  return tex;
}

let mats = null;
function getMaterials() {
  if (mats) return mats;
  mats = {
    parquet: new THREE.MeshStandardMaterial({ map: makeParquetTexture(), roughness: 0.65, metalness: 0.05 }),
    tile: new THREE.MeshStandardMaterial({ map: makeTileTexture('#dcd8d2', '#b8b1a8', 2.4), roughness: 0.55, metalness: 0.05 }),
    balcony: new THREE.MeshStandardMaterial({ map: makeTileTexture('#d4c6b2', '#a99c89', 2.2), roughness: 0.85, metalness: 0.05 }),
    wall: new THREE.MeshStandardMaterial({ color: 0xf4f2ee, roughness: 0.85 }),
    wallOuter: new THREE.MeshStandardMaterial({ color: 0xe2ddd5, roughness: 0.9 }),
    wallTile: new THREE.MeshStandardMaterial({ map: makeTileTexture('#d2c3b5', '#bcae9f', 2.0), roughness: 0.45, metalness: 0.05 }),
    woodFrame: new THREE.MeshStandardMaterial({ color: 0x9b6536, roughness: 0.52 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.34, roughness: 0.1, metalness: 0.1 }),
    railing: new THREE.MeshStandardMaterial({ color: 0xe4dfd7, roughness: 0.45, metalness: 0.25 }),
    closetWhite: new THREE.MeshStandardMaterial({ color: 0xf1f0ed, roughness: 0.55 }),
    seamLine: new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.8 }),
    woodCounter: new THREE.MeshStandardMaterial({ color: 0xa27656, roughness: 0.5 }),
    woodStairs: new THREE.MeshStandardMaterial({ color: 0xc9a87c, roughness: 0.6 }),
    sandBeige: new THREE.MeshStandardMaterial({ color: 0xc5b8a8, roughness: 0.6 }),
    whiteCeramic: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2, metalness: 0.05 }),
    radiator: new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35, metalness: 0.2 }),
    mirror: new THREE.MeshStandardMaterial({ color: 0xdbeafe, roughness: 0.08, metalness: 0.85 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.2, metalness: 0.85 }),
    darkMetal: new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.4 }),
    slabUnder: new THREE.MeshStandardMaterial({ color: 0xd6d3cd, roughness: 0.9 })
  };
  return mats;
}

// Crée un sol extrudé (forme 2D en cm -> dalle horizontale à y=0)
function createFloorPolygon(pointsCm, material, thickness = 0.08, yOffset = 0) {
  const shape = new THREE.Shape();
  pointsCm.forEach(([x, y], i) => {
    const sx = px(x);
    const sy = -pz(y); // Shape est dans XY, puis rotation -PI/2 autour de X -> Y devient -Z
    if (i === 0) shape.moveTo(sx, sy);
    else shape.lineTo(sx, sy);
  });
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.y = yOffset - thickness;
  mesh.receiveShadow = true;
  return mesh;
}

// Crée un segment de mur entre (x1, y1) et (x2, y2) en cm
function addWallSegment(group, x1, y1, x2, y2, thicknessCm = 10, heightM = 2.48, mat = null, isExterior = false) {
  const dx = (x2 - x1) * SCALE;
  const dz = (y2 - y1) * SCALE;
  const len = Math.hypot(dx, dz);
  if (len < 0.01) return null;
  const thick = thicknessCm * SCALE;
  const geo = new THREE.BoxGeometry(len, heightM, thick);
  const mesh = new THREE.Mesh(geo, mat || (isExterior ? getMaterials().wallOuter : getMaterials().wall));
  mesh.position.set(px((x1 + x2) / 2), heightM / 2, pz((y1 + y2) / 2));
  mesh.rotation.y = -Math.atan2(dz, dx);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.fullHeight = heightM;
  mesh.userData.isCuttableWall = true;
  group.add(mesh);
  wallMeshes.push(mesh);
  return mesh;
}

// Crée une façade vitrée (porte-fenêtre bois miel + vitre transparente)
function addWindowWall(group, x1, y1, x2, y2, heightM = 2.35) {
  const m = getMaterials();
  const dx = (x2 - x1) * SCALE;
  const dz = (y2 - y1) * SCALE;
  const len = Math.hypot(dx, dz);
  const angle = -Math.atan2(dz, dx);
  const midX = px((x1 + x2) / 2);
  const midZ = pz((y1 + y2) / 2);

  const g = new THREE.Group();
  g.position.set(midX, 0, midZ);
  g.rotation.y = angle;

  // Seuil bas bois miel
  const sill = new THREE.Mesh(new THREE.BoxGeometry(len, 0.14, 0.1), m.woodFrame);
  sill.position.y = 0.07;
  g.add(sill);

  // Montants verticaux bois miel (gauche, milieu, droite)
  [-len / 2 + 0.04, 0, len / 2 - 0.04].forEach(ox => {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, heightM, 0.09), m.woodFrame);
    post.position.set(ox, heightM / 2, 0);
    post.userData.fullHeight = heightM;
    post.userData.isCuttableWall = true;
    g.add(post);
    wallMeshes.push(post);
  });

  // Vitre transparente
  const pane = new THREE.Mesh(new THREE.BoxGeometry(len - 0.1, heightM - 0.18, 0.02), m.glass);
  pane.position.y = heightM / 2 + 0.05;
  pane.userData.fullHeight = heightM - 0.18;
  pane.userData.isCuttableWall = true;
  g.add(pane);
  wallMeshes.push(pane);

  group.add(g);
}

// Garde-corps de balcon
function addBalconyRailing(group, ptsCm) {
  const m = getMaterials();
  const railH = 1.02;
  for (let i = 0; i < ptsCm.length - 1; i++) {
    const [x1, y1] = ptsCm[i];
    const [x2, y2] = ptsCm[i + 1];
    const dx = (x2 - x1) * SCALE;
    const dz = (y2 - y1) * SCALE;
    const len = Math.hypot(dx, dz);
    const angle = -Math.atan2(dz, dx);

    const seg = new THREE.Group();
    seg.position.set(px((x1 + x2) / 2), 0, pz((y1 + y2) / 2));
    seg.rotation.y = angle;

    // Main courante haute + lisse basse
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(len, 0.045, 0.045), m.railing);
    topBar.position.y = railH;
    seg.add(topBar);
    const botBar = new THREE.Mesh(new THREE.BoxGeometry(len, 0.04, 0.04), m.railing);
    botBar.position.y = 0.12;
    seg.add(botBar);

    // Barreaux verticaux
    const count = Math.max(2, Math.floor(len / 0.16));
    for (let j = 0; j <= count; j++) {
      const bx = -len / 2 + (len * j) / count;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.022, railH, 0.022), m.railing);
      bar.position.set(bx, railH / 2, 0);
      seg.add(bar);
    }
    group.add(seg);
  }
}

// Construit l'escalier 3D
function buildStairs(group, x0, y0, wCm, dCm, isUpperFloor = false) {
  const m = getMaterials();
  const g = new THREE.Group();
  const steps = 14;
  const totalH = isUpperFloor ? 0.15 : FLOOR_HEIGHT;
  // Volée Nord (montée vers la droite)
  for (let i = 0; i < 9; i++) {
    const sh = isUpperFloor ? 0.06 : ((i + 1) / steps) * totalH;
    const sx = x0 + i * 23;
    const step = new THREE.Mesh(new THREE.BoxGeometry(0.23, isUpperFloor ? 0.05 : sh, 0.90), m.woodStairs);
    step.position.set(px(sx + 11.5), isUpperFloor ? -0.04 : sh / 2, pz(y0 + 45));
    step.castShadow = true;
    step.receiveShadow = true;
    g.add(step);
  }
  // Palier tournant à droite
  const landH = isUpperFloor ? 0.05 : (10.5 / steps) * totalH;
  const land = new THREE.Mesh(new THREE.BoxGeometry(0.88, isUpperFloor ? 0.05 : landH, dCm * SCALE), m.woodStairs);
  land.position.set(px(x0 + wCm - 44), isUpperFloor ? -0.04 : landH / 2, pz(y0 + dCm / 2));
  g.add(land);

  // Limon central + main courante chêne sur le muret du 4e (fidèle aux photos)
  const wallMid = new THREE.Mesh(new THREE.BoxGeometry(2.05, isUpperFloor ? 0.96 : 1.5, 0.07), m.wall);
  wallMid.position.set(px(x0 + 103), isUpperFloor ? 0.48 : 0.75, pz(y0 + 95));
  g.add(wallMid);
  if (isUpperFloor) {
    const capRail = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.05, 0.10), m.woodStairs);
    capRail.position.set(px(x0 + 103), 0.985, pz(y0 + 95));
    g.add(capRail);
  }

  group.add(g);
}

// Linteau au-dessus d'une porte (2.08m -> 2.48m, masqué en mode murs bas)
function addDoorLintel(group, x1, y1, x2, y2, thicknessCm = 8, isExterior = false) {
  const dx = (x2 - x1) * SCALE;
  const dz = (y2 - y1) * SCALE;
  const len = Math.hypot(dx, dz);
  if (len < 0.05) return;
  const lintelH = 0.40;
  const geo = new THREE.BoxGeometry(len, lintelH, thicknessCm * SCALE);
  const mesh = new THREE.Mesh(geo, isExterior ? getMaterials().wallOuter : getMaterials().wall);
  mesh.position.set(px((x1 + x2) / 2), 2.08 + lintelH / 2, pz((y1 + y2) / 2));
  mesh.rotation.y = -Math.atan2(dz, dx);
  mesh.userData.hideOnCut = true;
  group.add(mesh);
  wallMeshes.push(mesh);
}

// Radiateur mural blanc réaliste entre (x1,y1) et (x2,y2) en cm
function addRadiator(group, x1, y1, x2, y2, heightM = 0.62, yBottom = 0.16) {
  const m = getMaterials();
  const dx = (x2 - x1) * SCALE;
  const dz = (y2 - y1) * SCALE;
  const len = Math.hypot(dx, dz);
  if (len < 0.1) return;
  const rad = new THREE.Mesh(new THREE.BoxGeometry(len, heightM, 0.085), m.radiator);
  rad.position.set(px((x1 + x2) / 2), yBottom + heightM / 2, pz((y1 + y2) / 2));
  rad.rotation.y = -Math.atan2(dz, dx);
  rad.castShadow = true;
  group.add(rad);
}

// Détails de façade de placard intégré (joints de portes + petits boutons chromés)
function addClosetFrontDetails(group, cxCm, cyCm, widthCm, depthCm, facing = 'S', doors = 2, heightM = 2.35) {
  const m = getMaterials();
  const g = new THREE.Group();
  const w = widthCm * SCALE;
  const d = depthCm * SCALE;
  g.position.set(px(cxCm), 0, pz(cyCm));
  if (facing === 'E') g.rotation.y = Math.PI / 2;
  else if (facing === 'W') g.rotation.y = -Math.PI / 2;
  else if (facing === 'N') g.rotation.y = Math.PI;

  const faceZ = d / 2 + 0.006;
  for (let i = 1; i < doors; i++) {
    const sx = -w / 2 + (w * i) / doors;
    const seam = new THREE.Mesh(new THREE.BoxGeometry(0.008, heightM - 0.04, 0.008), m.seamLine);
    seam.position.set(sx, heightM / 2, faceZ);
    seam.userData.fullHeight = heightM - 0.04;
    seam.userData.isCuttableWall = true;
    g.add(seam);
    wallMeshes.push(seam);
  }
  for (let i = 0; i < doors; i++) {
    const isLeftLeaf = i % 2 === 0;
    const doorW = w / doors;
    const doorCenter = -w / 2 + doorW * (i + 0.5);
    const knobX = doorCenter + (isLeftLeaf ? doorW * 0.36 : -doorW * 0.36);
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.022, 10), m.chrome);
    knob.rotation.x = Math.PI / 2;
    knob.position.set(knobX, 1.05, faceZ + 0.01);
    g.add(knob);
  }
  group.add(g);
}

// ============================================================
// CONSTRUCTION DU 3ÈME ÉTAGE (NIVEAU JOUR)
// ============================================================
function buildFloor3() {
  const m = getMaterials();
  const g = new THREE.Group();

  // Sols
  g.add(createFloorPolygon([[90,726],[273,655],[403,655],[586,726],[586,765],[515,808],[161,808],[90,765]], m.balcony, 0.12));
  g.add(createFloorPolygon([[37,0],[228,0],[228,218],[0,218],[0,95],[37,95]], m.tile, 0.1));
  g.add(createFloorPolygon([[45,225],[228,225],[228,278],[268,351],[45,351]], m.tile, 0.1));
  g.add(createFloorPolygon([[0,358],[287,358],[287,650],[273,650],[90,721],[0,721]], m.tile, 0.1));
  g.add(createFloorPolygon([[235,0],[676,0],[676,721],[586,721],[403,650],[287,650],[287,358],[274,351],[235,278]], m.parquet, 0.1));

  // Murs porteurs périphériques
  addWallSegment(g, 0, 0, 255, 0, 18, 2.48, null, true);
  addWallSegment(g, 342, 0, 676, 0, 18, 2.48, null, true);
  addWallSegment(g, 0, 0, 0, 721, 18, 2.48, null, true);
  addWallSegment(g, 676, 0, 676, 721, 18, 2.48, null, true);
  addWallSegment(g, 0, 721, 90, 721, 16, 2.48, null, true);
  addWallSegment(g, 586, 721, 676, 721, 16, 2.48, null, true);

  // Façade vitrée Balcon 1
  addWindowWall(g, 90, 721, 273, 650, 2.35);
  addWindowWall(g, 273, 650, 403, 650, 2.35);
  addWindowWall(g, 403, 650, 586, 721, 2.35);
  addBalconyRailing(g, [[90,726],[90,765],[161,808],[515,808],[586,765],[586,726]]);

  // Cloisons intérieures
  addWallSegment(g, 231, 0, 231, 114, 8);
  addWallSegment(g, 231, 188, 231, 222, 8);
  addWallSegment(g, 0, 95, 85, 95, 8);
  addWallSegment(g, 0, 222, 231, 222, 8);
  addWallSegment(g, 231, 222, 231, 278, 7);
  addWallSegment(g, 231, 278, 271, 355, 7);
  addWallSegment(g, 0, 355, 183, 355, 8);
  addWallSegment(g, 254, 355, 287, 355, 8);
  addWallSegment(g, 287, 355, 287, 570, 8);
  addWallSegment(g, 380, 193, 676, 193, 8);

  // Linteaux de portes 3e étage (Entrée, Salle d'eau, Buanderie, Cuisine-Séjour)
  addDoorLintel(g, 255, 0, 342, 0, 18, true);
  addDoorLintel(g, 231, 114, 231, 188, 8);
  addDoorLintel(g, 183, 355, 254, 355, 8);
  addDoorLintel(g, 287, 570, 287, 650, 8);

  // Douche à l'italienne (Salle d'eau 3e : mur gauche, y=99..218, larg 85cm)
  const showerBase = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.04, 1.19), m.whiteCeramic);
  showerBase.position.set(px(42.5), 0.02, pz(158.5));
  g.add(showerBase);
  const showerGlass = new THREE.Mesh(new THREE.BoxGeometry(0.02, 2.0, 0.78), m.glass);
  showerGlass.position.set(px(85), 1.0, pz(138));
  g.add(showerGlass);

  // Cuisine en L fidèle aux photos (mur Ouest : niche frigo Sud + four/plaque + tiroirs + évier + 4 meubles hauts ; retour Nord ouvert pour LV)
  // Crédence faïence grège chaleureuse
  const bsWest = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.58, 2.94), m.wallTile);
  bsWest.position.set(px(1.5), 1.19, pz(505));
  g.add(bsWest);
  const bsNorth = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.58, 0.02), m.wallTile);
  bsNorth.position.set(px(87.5), 1.19, pz(360));
  g.add(bsNorth);

  // Plan de travail bois chêne chaud en L (s'arrête à y=652 pour laisser ~69 cm d'emplacement frigo côté fenêtre)
  const top1 = new THREE.Mesh(new THREE.BoxGeometry(0.60, 0.04, 2.94), m.woodCounter);
  top1.position.set(px(30), 0.88, pz(505));
  top1.castShadow = true;
  g.add(top1);
  const top2 = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.04, 0.60), m.woodCounter);
  top2.position.set(px(117.5), 0.88, pz(388));
  top2.castShadow = true;
  g.add(top2);
  // Joue d'extrémité du retour Nord (espace libre dessous pour lave-vaisselle)
  const returnLeg = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.86, 0.58), m.closetWhite);
  returnLeg.position.set(px(173), 0.43, pz(388));
  g.add(returnLeg);

  // Caissons bas blancs mats sur le mur Ouest (sous-évier + bloc tiroirs ; niche ouverte sous la plaque pour four)
  const cabSink = new THREE.Mesh(new THREE.BoxGeometry(0.57, 0.86, 1.72), m.closetWhite);
  cabSink.position.set(px(28.5), 0.43, pz(504));
  cabSink.castShadow = true;
  g.add(cabSink);
  const cabOvenSide = new THREE.Mesh(new THREE.BoxGeometry(0.57, 0.86, 0.04), m.closetWhite);
  cabOvenSide.position.set(px(28.5), 0.43, pz(650));
  g.add(cabOvenSide);

  // 4 meubles hauts blancs mats suspendus (mur Ouest, fidèle à cuisine.jpeg)
  const upperCabs = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.72, 2.34), m.closetWhite);
  upperCabs.position.set(px(17), 1.84, pz(535));
  upperCabs.castShadow = true;
  upperCabs.userData.hideOnCut = true;
  g.add(upperCabs);
  wallMeshes.push(upperCabs);

  // Plaque induction noire 4 feux (côté Sud du plan, au-dessus de la niche four)
  const cooktop = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.015, 0.58), m.darkMetal);
  cooktop.position.set(px(30), 0.908, pz(618));
  g.add(cooktop);
  // Évier inox + égouttoir + mitigeur chromé (sur le mur Ouest, au centre)
  const sink = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.015, 0.86), m.chrome);
  sink.position.set(px(30), 0.908, pz(475));
  g.add(sink);
  const faucet = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.24, 10), m.chrome);
  faucet.position.set(px(12), 1.02, pz(488));
  g.add(faucet);

  // Radiateur blanc cuisine (mur Est à côté de la porte buanderie, fidèle à vue_depuis buanderie.jpeg)
  addRadiator(g, 281, 368, 281, 448);

  // Placards intégrés blancs mats (Grand placard Séjour 264×75 cm + placard sous escalier)
  const grandPlacard = new THREE.Mesh(new THREE.BoxGeometry(2.64, 2.35, 0.74), m.closetWhite);
  grandPlacard.position.set(px(544), 1.175, pz(230));
  grandPlacard.castShadow = true;
  grandPlacard.userData.fullHeight = 2.35;
  grandPlacard.userData.isCuttableWall = true;
  g.add(grandPlacard);
  wallMeshes.push(grandPlacard);
  addClosetFrontDetails(g, 544, 230, 264, 74, 'S', 4, 2.35);

  const petitPlacard = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.35, 0.74), m.closetWhite);
  petitPlacard.position.set(px(396), 1.175, pz(230));
  petitPlacard.userData.fullHeight = 2.35;
  petitPlacard.userData.isCuttableWall = true;
  g.add(petitPlacard);
  wallMeshes.push(petitPlacard);

  const sousEscPlacard = new THREE.Mesh(new THREE.BoxGeometry(1.61, 2.35, 0.97), m.closetWhite);
  sousEscPlacard.position.set(px(460.5), 1.175, pz(144.5));
  sousEscPlacard.castShadow = true;
  sousEscPlacard.userData.fullHeight = 2.35;
  sousEscPlacard.userData.isCuttableWall = true;
  g.add(sousEscPlacard);
  wallMeshes.push(sousEscPlacard);
  addClosetFrontDetails(g, 460.5, 144.5, 97, 161, 'W', 2, 2.35);

  // Escalier
  buildStairs(g, 380, 0, 296, 193, false);

  return g;
}

// ============================================================
// CONSTRUCTION DU 4ÈME ÉTAGE (NIVEAU NUIT)
// ============================================================
function buildFloor4() {
  const m = getMaterials();
  const g = new THREE.Group();

  // Sols (décalage vertical Y de 65 cm corrigé : on aligne la façade balcon du 4e sur celle du 3e !)
  // Sur le plan 2D, le 4e étage a y_balcon = 786 (vs 721 au 3e -> décalage de -65 cm en Z pour aligner exactement les deux étages !)
  const inner = new THREE.Group();
  inner.position.z = -0.65;

  inner.add(createFloorPolygon([[90,791],[273,720],[403,720],[586,791],[586,830],[515,873],[161,873],[90,830]], m.balcony, 0.12));
  inner.add(createFloorPolygon([[37,0],[208,0],[208,153],[37,153]], m.tile, 0.1));
  inner.add(createFloorPolygon([[215,0],[304,0],[304,153],[215,153]], m.parquet, 0.1));
  inner.add(createFloorPolygon([[311,0],[411,0],[411,153],[311,153]], m.tile, 0.1));
  inner.add(createFloorPolygon([[0,160],[103,160],[103,251],[0,251]], m.parquet, 0.1));
  inner.add(createFloorPolygon([[110,160],[561,160],[561,251],[110,251]], m.parquet, 0.1));
  inner.add(createFloorPolygon([[54,258],[222,258],[222,573],[273,715],[90,786],[0,786],[0,370],[54,370]], m.parquet, 0.1));
  inner.add(createFloorPolygon([[230,258],[465,258],[465,573],[403,715],[273,715],[230,573]], m.parquet, 0.1));
  inner.add(createFloorPolygon([[473,258],[676,258],[676,786],[586,786],[403,715],[473,573]], m.parquet, 0.1));

  // Murs porteurs périphériques
  addWallSegment(inner, 0, 0, 415, 0, 18, 2.48, null, true);
  addWallSegment(inner, 415, 65, 676, 65, 18, 2.48, null, true);
  addWallSegment(inner, 0, 0, 0, 786, 18, 2.48, null, true);
  addWallSegment(inner, 676, 65, 676, 786, 18, 2.48, null, true);
  addWallSegment(inner, 0, 786, 90, 786, 16, 2.48, null, true);
  addWallSegment(inner, 586, 786, 676, 786, 16, 2.48, null, true);

  // Façade vitrée Balcon 2
  addWindowWall(inner, 90, 786, 273, 715, 2.35);
  addWindowWall(inner, 273, 715, 403, 715, 2.35);
  addWindowWall(inner, 403, 715, 586, 786, 2.35);
  addBalconyRailing(inner, [[90,791],[90,830],[161,873],[515,873],[586,830],[586,791]]);

  // Cloisons intérieures SDB / Débarras / WC / Cellier / Dégagement
  addWallSegment(inner, 33, 0, 33, 156, 8);
  addWallSegment(inner, 211, 0, 211, 156, 8);
  addWallSegment(inner, 307, 0, 307, 156, 8);
  addWallSegment(inner, 414, 0, 414, 156, 8);
  addWallSegment(inner, 0, 156, 135, 156, 8);
  addWallSegment(inner, 203, 156, 222, 156, 8);
  addWallSegment(inner, 290, 156, 325, 156, 8);
  addWallSegment(inner, 393, 156, 414, 156, 8);
  addWallSegment(inner, 106.5, 156, 106.5, 168, 8);
  addWallSegment(inner, 106.5, 236, 106.5, 254, 8);
  addWallSegment(inner, 0, 254, 140, 254, 8);
  addWallSegment(inner, 215, 254, 382, 254, 8);
  addWallSegment(inner, 457, 254, 476, 254, 8);
  addWallSegment(inner, 548, 254, 676, 254, 8);

  // Linteaux de portes 4e étage (SDB, Débarras, WC, Cellier, Chambres 3/2/1)
  addDoorLintel(inner, 135, 156, 203, 156, 8);
  addDoorLintel(inner, 222, 156, 290, 156, 8);
  addDoorLintel(inner, 325, 156, 393, 156, 8);
  addDoorLintel(inner, 106.5, 168, 106.5, 236, 8);
  addDoorLintel(inner, 140, 254, 215, 254, 8);
  addDoorLintel(inner, 382, 254, 457, 254, 8);
  addDoorLintel(inner, 476, 254, 548, 254, 8);

  // Cloisons des 3 Chambres (avec les 2 pans obliques de la Chambre 2 !)
  addWallSegment(inner, 226, 254, 226, 573, 8);
  addWallSegment(inner, 226, 573, 273, 715, 8);
  addWallSegment(inner, 469, 254, 469, 573, 8);
  addWallSegment(inner, 469, 573, 403, 715, 8);

  // Baignoire 171×70 cm sur tout le mur haut SDB (faïence beige chaleureuse + cuve blanche + pare-baignoire vitré)
  const tubOuter = new THREE.Mesh(new THREE.BoxGeometry(1.71, 0.56, 0.70), m.wallTile);
  tubOuter.position.set(px(122.5), 0.28, pz(35));
  tubOuter.castShadow = true;
  inner.add(tubOuter);
  const tubInner = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.08, 0.54), m.whiteCeramic);
  tubInner.position.set(px(122.5), 0.54, pz(35));
  inner.add(tubInner);
  // Pare-baignoire en verre + montant chromé côté gauche (fidèle à salle de bains 4ème.jpeg)
  const tubGlass = new THREE.Mesh(new THREE.BoxGeometry(0.84, 1.40, 0.018), m.glass);
  tubGlass.position.set(px(80), 1.26, pz(69));
  inner.add(tubGlass);
  const tubChromeBar = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1.42, 10), m.chrome);
  tubChromeBar.position.set(px(39), 1.26, pz(69));
  inner.add(tubChromeBar);
  // Miroir mural + barre LED au-dessus de l'emplacement vasque (mur gauche)
  const sdbMirror = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.92, 0.60), m.mirror);
  sdbMirror.position.set(px(38), 1.54, pz(110));
  sdbMirror.userData.hideOnCut = true;
  inner.add(sdbMirror);
  wallMeshes.push(sdbMirror);
  const sdbLed = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.03, 0.36), m.chrome);
  sdbLed.position.set(px(40), 2.04, pz(110));
  sdbLed.userData.hideOnCut = true;
  inner.add(sdbLed);
  wallMeshes.push(sdbLed);
  // Sèche-serviettes mural droit
  addRadiator(inner, 206, 86, 206, 134, 1.10, 0.75);

  // WC 4e étage : cuvette blanche au fond + lave-mains blanc sur le mur droit (fidèle à toilettes 4ème.jpeg)
  const wcTank = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.78, 0.16), m.whiteCeramic);
  wcTank.position.set(px(344), 0.39, pz(14));
  inner.add(wcTank);
  const wcBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.14, 0.40, 14), m.whiteCeramic);
  wcBowl.position.set(px(344), 0.20, pz(34));
  inner.add(wcBowl);
  const handSink = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.42), m.whiteCeramic);
  handSink.position.set(px(398), 0.82, pz(88));
  inner.add(handSink);
  const handSinkSplash = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.24, 0.44), m.wallTile);
  handSinkSplash.position.set(px(409), 1.00, pz(88));
  inner.add(handSinkSplash);

  // Placards intégrés blancs mats (Ch.3 haut-gauche collé au mur Ouest + gaine, et Ch.1 125×67 cm) avec portes & poignées
  const placCh3 = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.35, 1.12), m.closetWhite);
  placCh3.position.set(px(57.5), 1.175, pz(310));
  placCh3.castShadow = true;
  placCh3.userData.fullHeight = 2.35;
  placCh3.userData.isCuttableWall = true;
  inner.add(placCh3);
  wallMeshes.push(placCh3);
  addClosetFrontDetails(inner, 57.5, 310, 112, 115, 'E', 2, 2.35);

  const placCh1 = new THREE.Mesh(new THREE.BoxGeometry(1.25, 2.35, 0.67), m.closetWhite);
  placCh1.position.set(px(613.5), 1.175, pz(291.5));
  placCh1.userData.fullHeight = 2.35;
  placCh1.userData.isCuttableWall = true;
  inner.add(placCh1);
  wallMeshes.push(placCh1);
  addClosetFrontDetails(inner, 613.5, 291.5, 125, 67, 'S', 3, 2.35);

  // Radiateurs blancs des 3 chambres (positions exactes vérifiées sur les photos)
  addRadiator(inner, 219, 340, 219, 405);
  addRadiator(inner, 238, 585, 268, 670);
  addRadiator(inner, 476, 340, 476, 405);

  // Escalier arrivée 4e
  buildStairs(inner, 418, 65, 258, 186, true);

  g.add(inner);
  return g;
}

// ============================================================
// GÉNÉRATION 3D DE CHAQUE MEUBLE DE L'UTILISATEUR
// ============================================================
function createFurnitureMesh3D(item) {
  const m = getMaterials();
  const w = item.w * SCALE;
  const d = item.h * SCALE;
  const isHoriz = item.w >= item.h;
  const lower = (item.name || '').toLowerCase();
  const icon = item.icon || '';
  const colorMat = new THREE.MeshStandardMaterial({ color: item.color || '#fde68a', roughness: 0.6 });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.6 });

  const isMezz = lower.includes('mezzanine') || icon === '🪜';
  const isBed = !isMezz && (lower.includes('lit') || lower.includes('bed') || icon === '🛏️');
  const isSofa = lower.includes('clic') || lower.includes('canap') || lower.includes('sofa') || icon === '🛋️';
  const isDesk = lower.includes('bureau') || lower.includes('gaming') || lower.includes('desk') || icon === '🖥️';
  const isTable = lower.includes('table') || icon === '🍽️';
  const isShelf = lower.includes('kallax') || lower.includes('etag') || lower.includes('étag') || lower.includes('biblio') || icon === '📚' || icon === '📙';
  const isWardrobe = lower.includes('armoire') || lower.includes('dressing') || lower.includes('commode') || lower.includes('pax') || icon === '🚪';
  const isToilet = lower.includes('toilette') || lower.includes('wc') || icon === '🚽';
  const isSink = lower.includes('vasque') || lower.includes('lavabo') || icon === '🚰';

  // Hauteur réelle en mètres (personnalisable par meuble en cm !)
  let defaultCm = 80;
  if (isMezz) defaultCm = 205;
  else if (isWardrobe) defaultCm = lower.includes('commode') ? 85 : 205;
  else if (isShelf) defaultCm = (lower.includes('2×2') || lower.includes('2x2')) ? 77 : ((lower.includes('3×3') || lower.includes('3x3')) ? 112 : 150);
  else if (isDesk || isTable) defaultCm = 75;
  else if (isSofa) defaultCm = 82;
  else if (isBed) defaultCm = 100;
  else if (isSink) defaultCm = 85;
  else if (isToilet) defaultCm = 78;
  const H = Math.max(0.15, (Number(item.height) || defaultCm) * SCALE);

  const g = new THREE.Group();

  if (isToilet) {
    const tank = new THREE.Mesh(new THREE.BoxGeometry(isHoriz ? w * 0.28 : w * 0.9, H, isHoriz ? d * 0.9 : d * 0.28), m.whiteCeramic);
    tank.position.set(isHoriz ? -w * 0.36 : 0, H / 2, isHoriz ? 0 : -d * 0.36);
    g.add(tank);
    const bowlH = Math.min(0.42, H * 0.55);
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(Math.min(w, d) * 0.44, Math.min(w, d) * 0.34, bowlH, 18), m.whiteCeramic);
    bowl.position.set(isHoriz ? w * 0.14 : 0, bowlH / 2, isHoriz ? 0 : d * 0.14);
    g.add(bowl);
  } else if (isSink) {
    const cabH = Math.max(0.3, H - 0.03);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(w, cabH, d), colorMat);
    cab.position.y = cabH / 2;
    cab.castShadow = true;
    g.add(cab);
    const basin = new THREE.Mesh(new THREE.BoxGeometry(w * 0.76, 0.08, d * 0.68), m.whiteCeramic);
    basin.position.y = cabH + 0.02;
    g.add(basin);
    const tap = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.16, 10), m.chrome);
    tap.position.set(isHoriz ? 0 : -w * 0.36, cabH + 0.10, isHoriz ? -d * 0.36 : 0);
    g.add(tap);
  } else if (isBed || isMezz) {
    const baseY = isMezz ? Math.max(1.10, H - 0.43) : 0.0;
    const matH = 0.22;
    if (isMezz) {
      // 4 poteaux de hauteur H + garde-corps + échelle
      const postMat = new THREE.MeshStandardMaterial({ color: 0x6b21a8, roughness: 0.45 });
      [[-w/2+0.04, -d/2+0.04], [w/2-0.04, -d/2+0.04], [-w/2+0.04, d/2-0.04], [w/2-0.04, d/2-0.04]].forEach(([ox, oz]) => {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, H, 0.07), postMat);
        post.position.set(ox, H / 2, oz);
        post.castShadow = true;
        g.add(post);
      });
      // Garde-corps
      const railY = Math.max(baseY + 0.35, H - 0.05);
      const rail1 = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, 0.04), postMat);
      rail1.position.set(0, railY, -d / 2 + 0.04);
      g.add(rail1);
      const rail2 = new THREE.Mesh(new THREE.BoxGeometry(w * 0.75, 0.05, 0.04), postMat);
      rail2.position.set(-w * 0.12, railY, d / 2 - 0.04);
      g.add(rail2);
      // Échelle verticale adaptée à baseY
      const rungs = Math.max(3, Math.round(baseY / 0.32));
      for (let s = 0; s < rungs; s++) {
        const rung = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.03, 0.03), postMat);
        rung.position.set(w / 2 - 0.22, 0.28 + (s * (baseY - 0.25)) / Math.max(1, rungs - 1), d / 2 + 0.02);
        g.add(rung);
      }
    }
    // Sommier + matelas blanc
    const base = new THREE.Mesh(new THREE.BoxGeometry(w, 0.22, d), frameMat);
    base.position.y = baseY + 0.11;
    base.castShadow = true;
    g.add(base);
    const mattress = new THREE.Mesh(new THREE.BoxGeometry(w - 0.04, matH, d - 0.04), m.whiteCeramic);
    mattress.position.y = baseY + 0.22 + matH / 2;
    g.add(mattress);

    // Tête de lit à hauteur H (sauf mezzanine)
    if (!isMezz) {
      const hbH = Math.max(0.50, H);
      const hb = new THREE.Mesh(
        new THREE.BoxGeometry(isHoriz ? 0.09 : w, hbH, isHoriz ? d : 0.09),
        frameMat
      );
      hb.position.set(isHoriz ? -w / 2 + 0.045 : 0, hbH / 2, isHoriz ? 0 : -d / 2 + 0.045);
      hb.castShadow = true;
      g.add(hb);
    }

    // Couette 3D dans item.color
    const duvet = new THREE.Mesh(
      new THREE.BoxGeometry(isHoriz ? w * 0.66 : w - 0.02, 0.07, isHoriz ? d - 0.02 : d * 0.66),
      colorMat
    );
    duvet.position.set(isHoriz ? w * 0.16 : 0, baseY + 0.22 + matH + 0.02, isHoriz ? 0 : d * 0.16);
    g.add(duvet);

    // 2 oreillers blancs 3D
    const nb = (isHoriz ? d : w) >= 1.1 ? 2 : 1;
    for (let i = 0; i < nb; i++) {
      const offset = nb === 2 ? (i === 0 ? -0.32 : 0.32) : 0;
      const pil = new THREE.Mesh(
        new THREE.BoxGeometry(isHoriz ? 0.36 : 0.56, 0.11, isHoriz ? 0.56 : 0.36),
        m.whiteCeramic
      );
      pil.position.set(
        isHoriz ? -w / 2 + 0.32 : offset,
        baseY + 0.22 + matH + 0.055,
        isHoriz ? offset : -d / 2 + 0.32
      );
      g.add(pil);
    }
  } else if (isSofa) {
    const seatH = Math.min(0.45, H * 0.52);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(w, seatH, d), colorMat);
    seat.position.y = seatH / 2;
    seat.castShadow = true;
    g.add(seat);
    const back = new THREE.Mesh(
      new THREE.BoxGeometry(isHoriz ? w : 0.24, H, isHoriz ? 0.24 : d),
      colorMat
    );
    back.position.set(isHoriz ? 0 : -w / 2 + 0.12, H / 2, isHoriz ? -d / 2 + 0.12 : 0);
    back.castShadow = true;
    g.add(back);
  } else if (isDesk) {
    // Plateau à hauteur H + 4 pieds métal noir
    const legH = Math.max(0.2, H - 0.03);
    const top = new THREE.Mesh(new THREE.BoxGeometry(w, 0.04, d), colorMat);
    top.position.y = H - 0.02;
    top.castShadow = true;
    g.add(top);
    [[-w/2+0.05, -d/2+0.05], [w/2-0.05, -d/2+0.05], [-w/2+0.05, d/2-0.05], [w/2-0.05, d/2-0.05]].forEach(([ox, oz]) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, legH, 0.05), m.darkMetal);
      leg.position.set(ox, legH / 2, oz);
      g.add(leg);
    });
    // Double écran gaming posé sur H
    const mon1 = new THREE.Mesh(new THREE.BoxGeometry(isHoriz ? 0.52 : 0.04, 0.34, isHoriz ? 0.04 : 0.52), m.darkMetal);
    mon1.position.set(isHoriz ? -0.28 : -w * 0.28, H + 0.27, isHoriz ? -d * 0.28 : -0.28);
    g.add(mon1);
    const mon2 = new THREE.Mesh(new THREE.BoxGeometry(isHoriz ? 0.52 : 0.04, 0.34, isHoriz ? 0.04 : 0.52), m.darkMetal);
    mon2.position.set(isHoriz ? 0.28 : -w * 0.28, H + 0.27, isHoriz ? -d * 0.28 : 0.28);
    g.add(mon2);
    // Fauteuil gaming devant
    const chairSeat = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.1, 0.48), m.darkMetal);
    chairSeat.position.set(isHoriz ? 0 : w / 2 + 0.12, 0.45, isHoriz ? d / 2 + 0.12 : 0);
    g.add(chairSeat);
    const chairBack = new THREE.Mesh(new THREE.BoxGeometry(isHoriz ? 0.46 : 0.09, 0.72, isHoriz ? 0.09 : 0.46), new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.5 }));
    chairBack.position.set(isHoriz ? 0 : w / 2 + 0.34, 0.80, isHoriz ? d / 2 + 0.34 : 0);
    g.add(chairBack);
  } else if (isTable) {
    const legH = Math.max(0.2, H - 0.03);
    const top = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, d), colorMat);
    top.position.y = H - 0.025;
    top.castShadow = true;
    g.add(top);
    [[-w/2+0.06, -d/2+0.06], [w/2-0.06, -d/2+0.06], [-w/2+0.06, d/2-0.06], [w/2-0.06, d/2-0.06]].forEach(([ox, oz]) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, legH, 0.06), m.woodCounter);
      leg.position.set(ox, legH / 2, oz);
      g.add(leg);
    });
    // 4 chaises 3D autour (si table à manger haute >= 65cm)
    if (H >= 0.65) {
      const chMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.6 });
      const chairCoords = isHoriz
        ? [[-w*0.24, -d/2-0.18, 0], [w*0.24, -d/2-0.18, 0], [-w*0.24, d/2+0.18, Math.PI], [w*0.24, d/2+0.18, Math.PI]]
        : [[-w/2-0.18, -d*0.24, Math.PI/2], [-w/2-0.18, d*0.24, Math.PI/2], [w/2+0.18, -d*0.24, -Math.PI/2], [w/2+0.18, d*0.24, -Math.PI/2]];
      chairCoords.forEach(([cx, cz, ry]) => {
        const ch = new THREE.Group();
        ch.position.set(cx, 0, cz);
        ch.rotation.y = ry;
        const cs = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.05, 0.40), chMat);
        cs.position.y = 0.45;
        ch.add(cs);
        const cb = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.42, 0.05), m.woodCounter);
        cb.position.set(0, 0.66, -0.18);
        ch.add(cb);
        g.add(ch);
      });
    }
  } else if (isWardrobe || isShelf) {
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, H, d), colorMat);
    body.position.y = H / 2;
    body.castShadow = true;
    g.add(body);
  } else {
    const box = new THREE.Mesh(new THREE.BoxGeometry(w, H, d), colorMat);
    box.position.y = H / 2;
    box.castShadow = true;
    g.add(box);
  }

  // Positionnement exact au centre du meuble 2D (avec le décalage -0.65m sur le 4e étage)
  const zShift = item.floor === '4eme' ? -0.65 : 0;
  g.position.set(px(item.x + item.w / 2), 0, pz(item.y + item.h / 2) + zShift);
  g.rotation.y = -((item.rot || 0) * Math.PI) / 180;
  return g;
}

// ============================================================
// API PUBLIQUE DU VIEWER 3D
// ============================================================
function init3D() {
  if (isInitialized) return;
  containerEl = document.getElementById('viewer-3d-canvas');
  if (!containerEl) return;

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0xeef2f6);

  const w = containerEl.clientWidth || window.innerWidth;
  const h = containerEl.clientHeight || (window.innerHeight - 120);
  camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 100);
  camera.position.set(6.5, 9.5, 9.5);

  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setSize(w, h);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  containerEl.innerHTML = '';
  containerEl.appendChild(renderer.domElement);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI / 2 - 0.04;
  controls.minDistance = 2.5;
  controls.maxDistance = 24;
  controls.target.set(0, 1.4, 0);

  // Lumières architecturales chaleureuses
  const hemi = new THREE.HemisphereLight(0xffffff, 0xd6d3cd, 0.95);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfffbeb, 1.15);
  sun.position.set(7, 14, 9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 35;
  sun.shadow.camera.left = -9;
  sun.shadow.camera.right = 9;
  sun.shadow.camera.top = 9;
  sun.shadow.camera.bottom = -9;
  scene.add(sun);

  const fill = new THREE.DirectionalLight(0xe0f2fe, 0.45);
  fill.position.set(-8, 6, -6);
  scene.add(fill);

  // Construire les 2 étages
  floor3Group = buildFloor3();
  furniture3Group = new THREE.Group();
  floor3Group.add(furniture3Group);
  scene.add(floor3Group);

  floor4Group = buildFloor4();
  floor4Group.position.y = FLOOR_HEIGHT;
  furniture4Group = new THREE.Group();
  floor4Group.add(furniture4Group);
  scene.add(floor4Group);

  isInitialized = true;
  applyWallCutHeight();
  set3DFloorMode('duplex');
  syncFurniture3D();

  window.addEventListener('resize', onResize3D);

  // Contrôles souris/tactile pour tourner la tête en mode Visite 3D
  const dom = renderer.domElement;
  dom.addEventListener('pointerdown', (e) => {
    if (!walkMode) return;
    e.preventDefault();
    walkDragging = true;
    walkLastX = e.clientX;
    walkLastY = e.clientY;
    try { dom.setPointerCapture(e.pointerId); } catch (err) {}
  });
  dom.addEventListener('pointermove', (e) => {
    if (!walkMode || !walkDragging) return;
    e.preventDefault();
    const dx = e.clientX - walkLastX;
    const dy = e.clientY - walkLastY;
    walkLastX = e.clientX;
    walkLastY = e.clientY;
    walkYaw -= dx * 0.006;
    walkPitch = Math.max(-1.05, Math.min(1.05, walkPitch - dy * 0.005));
    updateWalkCameraLook();
  });
  dom.addEventListener('pointerup', (e) => {
    walkDragging = false;
    try { dom.releasePointerCapture(e.pointerId); } catch (err) {}
  });
  dom.addEventListener('pointercancel', () => { walkDragging = false; });

  // Contrôles clavier ZQSD / WASD / Flèches en mode Visite 3D
  window.addEventListener('keydown', (e) => {
    if (!walkMode || !isVisible) return;
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const k = e.key.toLowerCase();
    if (k === 'z' || k === 'w' || e.key === 'ArrowUp') walkKeys.fwd = true;
    if (k === 's' || e.key === 'ArrowDown') walkKeys.back = true;
    if (k === 'q' || k === 'a' || e.key === 'ArrowLeft') walkKeys.left = true;
    if (k === 'd' || e.key === 'ArrowRight') walkKeys.right = true;
  });
  window.addEventListener('keyup', (e) => {
    const k = e.key.toLowerCase();
    if (k === 'z' || k === 'w' || e.key === 'ArrowUp') walkKeys.fwd = false;
    if (k === 's' || e.key === 'ArrowDown') walkKeys.back = false;
    if (k === 'q' || k === 'a' || e.key === 'ArrowLeft') walkKeys.left = false;
    if (k === 'd' || e.key === 'ArrowRight') walkKeys.right = false;
  });

  animate3D();
}

function updateWalkCameraLook() {
  if (!camera) return;
  const tx = camera.position.x - Math.sin(walkYaw) * Math.cos(walkPitch);
  const ty = camera.position.y + Math.sin(walkPitch);
  const tz = camera.position.z - Math.cos(walkYaw) * Math.cos(walkPitch);
  camera.lookAt(tx, ty, tz);
}

function stepWalkMovement() {
  const speed = 0.065;
  const sinY = Math.sin(walkYaw);
  const cosY = Math.cos(walkYaw);
  let moved = false;
  if (walkKeys.fwd) {
    camera.position.x -= sinY * speed;
    camera.position.z -= cosY * speed;
    moved = true;
  }
  if (walkKeys.back) {
    camera.position.x += sinY * speed;
    camera.position.z += cosY * speed;
    moved = true;
  }
  if (walkKeys.left) {
    camera.position.x -= cosY * speed;
    camera.position.z += sinY * speed;
    moved = true;
  }
  if (walkKeys.right) {
    camera.position.x += cosY * speed;
    camera.position.z -= sinY * speed;
    moved = true;
  }
  if (moved) updateWalkCameraLook();
}

function onResize3D() {
  if (!isInitialized || !containerEl || !isVisible) return;
  const w = containerEl.clientWidth || window.innerWidth;
  const h = containerEl.clientHeight || (window.innerHeight - 120);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
}

function animate3D() {
  if (!isInitialized) return;
  animId = requestAnimationFrame(animate3D);
  if (!isVisible) return;
  if (walkMode) {
    stepWalkMovement();
  } else {
    controls.update();
  }
  renderer.render(scene, camera);
}

function applyWallCutHeight() {
  wallMeshes.forEach(mesh => {
    if (mesh.userData.hideOnCut) {
      mesh.visible = !wallCutMode;
      return;
    }
    const fullH = mesh.userData.fullHeight || 2.48;
    if (wallCutMode) {
      const cutH = Math.min(fullH, 1.32);
      mesh.scale.y = cutH / fullH;
      mesh.position.y = cutH / 2;
    } else {
      mesh.scale.y = 1;
      mesh.position.y = fullH / 2;
    }
  });
}

function set3DFloorMode(mode) {
  currentMode = mode;
  if (!isInitialized) return;
  if (mode === 'duplex') {
    floor3Group.visible = true;
    floor4Group.visible = true;
    floor4Group.position.y = FLOOR_HEIGHT + 0.35; // léger décalage visuel pour bien voir les 2 niveaux
    controls.target.set(0, 1.8, 0);
  } else if (mode === '3e') {
    floor3Group.visible = true;
    floor4Group.visible = false;
    controls.target.set(0, 0.5, 0);
  } else {
    floor3Group.visible = false;
    floor4Group.visible = true;
    floor4Group.position.y = 0;
    controls.target.set(0, 0.5, 0);
  }
  ['duplex', '3e', '4e'].forEach(id => {
    const btn = document.getElementById('btn-3d-' + id);
    if (btn) btn.classList.toggle('active', id === mode);
  });
}

function syncFurniture3D() {
  if (!isInitialized || typeof window.getFurnitureState !== 'function') return;
  furniture3Group.clear();
  furniture4Group.clear();
  furniture3Group.visible = showFurniture3D;
  furniture4Group.visible = showFurniture3D;
  const list = window.getFurnitureState() || [];
  list.forEach(item => {
    const mesh = createFurnitureMesh3D(item);
    if (item.floor === '3eme') furniture3Group.add(mesh);
    else furniture4Group.add(mesh);
  });
}

function enterWalkMode(spotKey = 'sejour') {
  if (!isInitialized) init3D();
  walkMode = true;
  controls.enabled = false;
  // Grand angle 70° pour une vraie sensation d'espace en visite intérieure !
  camera.fov = 70;
  camera.updateProjectionMatrix();
  // Murs pleine hauteur pour une vraie immersion intérieure !
  wallCutMode = false;
  applyWallCutHeight();
  const btnW = document.getElementById('btn-3d-walls');
  if (btnW) btnW.textContent = '🧱 Murs hauts';

  const walkBtn = document.getElementById('btn-3d-walk');
  if (walkBtn) walkBtn.classList.add('active');
  ['duplex', '3e', '4e'].forEach(id => {
    const b = document.getElementById('btn-3d-' + id);
    if (b) b.classList.remove('active');
  });

  const walkUi = document.getElementById('walk-3d-ui');
  if (walkUi) walkUi.style.display = 'block';
  const hint = document.getElementById('hint-3d-text');
  if (hint) hint.textContent = '🚶 Visite : Glisser pour regarder à 360° • ZQSD / Flèches ou pad pour marcher';

  teleportWalk(spotKey);
  syncFurniture3D();
}

function exitWalkMode() {
  walkMode = false;
  walkKeys.fwd = walkKeys.back = walkKeys.left = walkKeys.right = false;
  if (camera) {
    camera.fov = 45;
    camera.updateProjectionMatrix();
  }
  if (controls) controls.enabled = true;
  const walkBtn = document.getElementById('btn-3d-walk');
  if (walkBtn) walkBtn.classList.remove('active');
  const walkUi = document.getElementById('walk-3d-ui');
  if (walkUi) walkUi.style.display = 'none';
  const hint = document.getElementById('hint-3d-text');
  if (hint) hint.textContent = '👆 1 doigt / clic : tourner • 🤏 2 doigts / molette : zoomer';
}

function teleportWalk(spotKey) {
  const spot = WALK_SPOTS[spotKey] || WALK_SPOTS.sejour;
  walkFloor = spot.floor;
  if (spot.floor === '3e') {
    floor3Group.visible = true;
    floor4Group.visible = false;
    camera.position.set(px(spot.x), 1.62, pz(spot.y));
  } else {
    floor3Group.visible = false;
    floor4Group.visible = true;
    floor4Group.position.y = 0;
    camera.position.set(px(spot.x), 1.62, pz(spot.y) - 0.65);
  }
  walkYaw = spot.yaw;
  walkPitch = -0.08;
  updateWalkCameraLook();

  document.querySelectorAll('.walk-spot-btn').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-spot') === spotKey);
  });
}

window.open3DView = () => {
  isVisible = true;
  if (!isInitialized) init3D();
  else {
    onResize3D();
    syncFurniture3D();
  }
};

window.close3DView = () => {
  isVisible = false;
  walkKeys.fwd = walkKeys.back = walkKeys.left = walkKeys.right = false;
};

window.sync3DFurniture = () => {
  if (isInitialized) syncFurniture3D();
};

window.set3DMode = (mode) => {
  if (!isInitialized) init3D();
  if (walkMode) {
    exitWalkMode();
    wallCutMode = true;
    applyWallCutHeight();
    const btnW = document.getElementById('btn-3d-walls');
    if (btnW) btnW.textContent = '🧱 Murs bas';
  }
  set3DFloorMode(mode);
  window.reset3DCamera();
};

window.toggle3DWalkMode = () => {
  if (!isInitialized) init3D();
  if (walkMode) {
    window.set3DMode('duplex');
  } else {
    enterWalkMode(currentMode === '4e' ? 'degag4' : 'sejour');
  }
};

window.teleport3DWalk = (spotKey) => {
  if (!walkMode) enterWalkMode(spotKey);
  else teleportWalk(spotKey);
};

window.set3DWalkMove = (dir, active) => {
  walkKeys[dir] = active;
};

window.toggle3DFurniture = () => {
  showFurniture3D = !showFurniture3D;
  if (furniture3Group) furniture3Group.visible = showFurniture3D;
  if (furniture4Group) furniture4Group.visible = showFurniture3D;
  const btn = document.getElementById('btn-3d-furn');
  if (btn) {
    btn.classList.toggle('active', showFurniture3D);
    btn.textContent = showFurniture3D ? '🛋️ Meubles' : '🛋️ Vide';
  }
};

window.toggle3DWallCut = () => {
  wallCutMode = !wallCutMode;
  applyWallCutHeight();
  const btn = document.getElementById('btn-3d-walls');
  if (btn) btn.textContent = wallCutMode ? '🧱 Murs bas' : '🧱 Murs hauts';
};

window.reset3DCamera = () => {
  if (!isInitialized) return;
  if (walkMode) {
    teleportWalk(walkFloor === '4e' ? 'degag4' : 'sejour');
    return;
  }
  if (currentMode === 'duplex') {
    camera.position.set(6.5, 9.5, 9.5);
    controls.target.set(0, 1.8, 0);
  } else {
    camera.position.set(0.2, 8.2, 6.2);
    controls.target.set(0, 0.4, 0);
  }
  controls.update();
};
