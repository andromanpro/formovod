import {
  ACESFilmicToneMapping, BoxGeometry, CylinderGeometry, DirectionalLight, Group,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, OrthographicCamera, PMREMGenerator,
  Scene, SphereGeometry, TorusGeometry, Vector3, WebGLRenderer,
} from 'three';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';

const metal = (color, roughness) => new MeshStandardMaterial({color, roughness, metalness: .94});
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

globalThis.createFormovodTurret = canvas => {
  const renderer = new WebGLRenderer({canvas, alpha: true, antialias: true, powerPreference: 'low-power'});
  const scene = new Scene();
  const env = new RoomEnvironment();
  const pmrem = new PMREMGenerator(renderer);
  const reflections = pmrem.fromScene(env, .04);
  scene.environment = reflections.texture;
  scene.environmentIntensity = 1.25;
  env.dispose();
  pmrem.dispose();
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.22;
  const camera = new OrthographicCamera(-2.05, 2.05, 2.05, -2.05, .1, 35);
  camera.position.set(-5.8, 3.65, 7.4);
  camera.lookAt(-.16, 1.27, 0);
  camera.updateMatrixWorld();
  const key = new DirectionalLight(0xffdb9e, 2.55);
  key.position.set(-3.2, 5, 2.5);
  const rim = new DirectionalLight(0x8bc8ff, 1.8);
  rim.position.set(3, 2, -2);
  scene.add(key, rim);

  const graphite = metal(0x282b2e, .4), satin = metal(0x4b5058, .48);
  const brass = metal(0xc88a37, .29), gilt = metal(0xf4bc65, .34);
  const inset = metal(0x121618, .31), face = metal(0x133447, .22);
  const glass = new MeshStandardMaterial({color: 0x127a91, emissive: 0x0fbce2,
    emissiveIntensity: .35, metalness: .48, roughness: .18});
  const focus = new MeshBasicMaterial({color: 0x85ebff});
  const pan = new Group(), head = new Group();
  head.position.y = 1.76;
  scene.add(pan);
  pan.add(head);

  function part(parent, geometry, material, x, y, z = 0) {
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }
  function cylinder(parent, material, x, y, z, radius, depth, nextRadius=radius, axis='y') {
    const mesh = part(parent, new CylinderGeometry(radius, nextRadius, depth, 64), material, x, y, z);
    if (axis === 'x') mesh.rotation.z = Math.PI / 2;
    if (axis === 'z') mesh.rotation.x = Math.PI / 2;
    return mesh;
  }
  cylinder(scene, graphite, 0, .2, 0, 1.29, .29, 1.41);
  cylinder(scene, satin, 0, .346, 0, 1.27, .07, 1.32);
  cylinder(scene, inset, 0, .39, 0, 1.23, .06);
  cylinder(scene, brass, 0, .48, 0, 1.19, .14, 1.24);
  cylinder(scene, gilt, 0, .565, 0, 1.18, .035);
  cylinder(pan, graphite, 0, .62, 0, 1.08, .10, 1.14);
  cylinder(pan, satin, 0, .70, 0, .93, .10, 1.08);
  cylinder(pan, brass, .14, .79, 0, .76, .13, .85);
  cylinder(pan, inset, .14, .90, 0, .59, .18, .73);
  const notch = new BoxGeometry(.025, .055, .018);
  for (let i = 0; i < 64; i++) {
    const azimuth = i / 64 * 2 * Math.PI;
    const mark = part(scene, notch, i % 4 === 0 ? inset : gilt,
      1.209 * Math.sin(azimuth), .485, 1.209 * Math.cos(azimuth));
    mark.rotation.y = azimuth;
    if (i % 4) mark.scale.y = .55;
  }
  const screw = new CylinderGeometry(.055, .064, .045, 18);
  for (let i = 0; i < 6; i++) {
    const azimuth = i * Math.PI / 3;
    part(pan, screw, satin, .93 * Math.sin(azimuth), .688, .93 * Math.cos(azimuth));
  }

  for (const side of [-1, 1]) {
    const z = side * .63;
    const arm = new Group();
    arm.position.set(.40, 1.25, z);
    arm.rotation.z = -.18;
    pan.add(arm);
    part(arm, new BoxGeometry(.30, 1.02, .22, 2, 2), brass, 0, 0);
    cylinder(arm, brass, 0, -.49, 0, .153, .22, .153, 'z');
    cylinder(pan, brass, .31, 1.76, z, .29, .25, .29, 'z');
    cylinder(pan, inset, .31, 1.76, z + side * .145, .22, .07, .22, 'z');
    cylinder(pan, satin, .31, 1.76, z + side * .186, .132, .025, .135, 'z');
  }
  cylinder(head, graphite, .13, 0, 0, .58, 1.44, .49, 'x');
  cylinder(head, brass, .82, 0, 0, .47, .11, .45, 'x');
  cylinder(head, satin, .88, 0, 0, .42, .05, .35, 'x');
  for (const x of [-.18, .25, .64]) cylinder(head, satin, x, 0, 0, .56 - x*.095, .028, .56 - x*.095, 'x');
  cylinder(head, brass, -.68, 0, 0, .66, .27, .57, 'x');
  cylinder(head, gilt, -.833, 0, 0, .66, .046, .64, 'x');
  cylinder(head, inset, -.861, 0, 0, .585, .035, .585, 'x');
  cylinder(head, face, -.881, 0, 0, .49, .012, .49, 'x');
  for (const [r, x] of [[.48, -.900], [.392, -.937], [.274, -.971]]) {
    const ring = part(head, new TorusGeometry(r, .013, 10, 64), r < .3 ? glass : satin, x, 0);
    ring.rotation.y = Math.PI / 2;
  }
  const lens = part(head, new SphereGeometry(.439, 48, 24), glass, -.884, 0);
  lens.scale.x = .29;
  const dot = part(head, new SphereGeometry(.089, 24, 16), focus, -1.01, 0);
  dot.scale.x = .25;

  const origin = new Vector3(-1.027, 0, 0);
  const ahead = new Vector3(-2.027, 0, 0);
  const hinge = new Vector3();
  const viewDepth = .62;
  const screenLength = Math.sqrt(1 - viewDepth * viewDepth);
  let oldWidth=0, oldHeight=0, oldInk=null, yaw=0, pitch=0, locked=false;

  function screen(point, bounds) {
    return {x: bounds.left+(point.x+1)*bounds.width/2, y: bounds.top+(1-point.y)*bounds.height/2};
  }

  function update(target, ink, instant, frozen, elapsed) {
    const bounds = canvas.getBoundingClientRect();
    const {width, height} = bounds;
    if (!width || !height) return null;
    const resized = width !== oldWidth || height !== oldHeight;
    if (resized) {
      oldWidth=width;oldHeight=height;
      renderer.setSize(Math.round(width),Math.round(height),false);
      camera.left=-2.05*width/height;camera.right=-camera.left;
      camera.updateProjectionMatrix();
      hinge.set(0,head.position.y,0).project(camera);
    }
    let nextYaw=0, nextPitch=0;
    if (target) {
      const pivot = screen(hinge,bounds);
      // Keep the lens visible from the camera while matching the target's screen direction.
      const direction = new Vector3(target.x-pivot.x,pivot.y-target.y,0).normalize().multiplyScalar(screenLength);
      direction.z=viewDepth;
      direction.applyQuaternion(camera.quaternion);
      nextYaw=Math.atan2(direction.z,-direction.x);
      nextPitch=Math.atan2(-direction.y,Math.hypot(direction.x,direction.z));
    }

    const deltaYaw=Math.atan2(Math.sin(nextYaw-yaw),Math.cos(nextYaw-yaw));
    const deltaPitch=nextPitch-pitch;
    const distance=Math.hypot(deltaYaw,deltaPitch);
    const turn=frozen || !distance ? 0 : instant ? 1 : Math.min(1,elapsed*.016/distance);
    yaw+=deltaYaw*turn;
    pitch+=deltaPitch*turn;
    pan.rotation.y=yaw;
    head.rotation.z=pitch;

    const start=screen(head.localToWorld(origin.clone()).project(camera),bounds);
    let beam=null;
    if (target) {
      const axis=screen(head.localToWorld(ahead.clone()).project(camera),bounds);
      const vx=axis.x-start.x, vy=axis.y-start.y;
      const length=Math.hypot(vx,vy);
      const dx=target.x-start.x, dy=target.y-start.y;
      const reach=dx*vx+dy*vy;
      // During the turn the lens can glow, but the beam only appears on its optical axis.
      if (length && reach>0 && Math.abs(dx*vy-dy*vx)<=.75*length) {
        const scale=reach/(length*length);
        beam={x:start.x+vx*scale,y:start.y+vy*scale};
      }
    }
    const aimed=Boolean(beam);
    if (resized || turn || oldInk!==ink || locked!==aimed) {
      glass.emissive.set(target ? ink : 0x0fbce2);
      glass.emissiveIntensity=aimed ? .48 : .29;
      focus.color.set(target ? ink : 0x85ebff);
      oldInk=ink;locked=aimed;
      renderer.render(scene,camera);
    }
    return {...start, beam, moving: !frozen && distance*(1-turn)>.0001};
  }

  function dispose() {
    const materials = new Set();
    scene.traverse(object => {
      object.geometry?.dispose();
      if (object.material) materials.add(object.material);
    });
    for (const material of materials) material.dispose();
    reflections.dispose();
    renderer.dispose();
  }
  return {update, dispose};
};
