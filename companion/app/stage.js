// The 3D side: your VRM model, its motion clips, face, eyes and camera.

import {
  THREE,
  GLTFLoader,
  VRMLoaderPlugin,
  VRMUtils,
  VRMAnimationLoaderPlugin,
  VRMLookAtQuaternionProxy,
  createVRMAnimationClip,
} from './vendor/stage.bundle.js';
import { MOODS } from './reply.js';

const MOUTH = ['aa', 'ih', 'ou', 'ee', 'oh'];
const FPS = 30; // the chat model needs the processor more than the picture does
const SHORTEST_GESTURE = 2; // seconds
const DANCE_LENGTH = 5; // seconds
const between = (min, max) => min + Math.random() * (max - min);

export function createStage(canvas, body) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(24, 1, 0.1, 40);
  const sun = new THREE.DirectionalLight(0xffffff, Math.PI * 0.85);
  sun.position.set(0.6, 1.2, 1.6);
  scene.add(sun, new THREE.AmbientLight(0xffffff, 0.55));
  const gazeTarget = new THREE.Object3D();
  scene.add(gazeTarget);

  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  loader.register((parser) => new VRMAnimationLoaderPlugin(parser));

  const motions = new Map(); // path -> loaded .vrma, reused for every model
  let clips = new Map(); // path -> clip fitted to the current model
  let vrm = null;
  let mixer = null;
  let action = null;

  let state = 'idle';
  let gesture = null;
  let idleClip = body.states.idle[0];
  let idleTimer = between(...body.quiet_time.change_idle_every_seconds);
  let mood = 'neutral';
  let mouthSource = () => null;

  const face = Object.fromEntries([...MOODS, ...MOUTH].map((name) => [name, 0]));
  let blinkIn = 2;
  let blink = 0;
  let glanceIn = 1;
  const glance = new THREE.Vector2();
  let yaw = 0;
  let zoom = 1;
  const view = { y: 1.2, distance: 3 };
  let rig = null; // heights measured on the current model

  function clipForState() {
    if (gesture) return body.gestures[gesture];
    if (state === 'speaking') return body.states.speaking[0];
    if (state === 'working') return body.states.working[0];
    if (state === 'sleep') return body.states.idle[0];
    return idleClip;
  }

  function play(path, once = false) {
    const clip = clips.get(path);
    if (!clip || !mixer) return;
    const next = mixer.clipAction(clip);
    if (next === action && !once) return;
    next.reset();
    // A gesture plays once; a very short one (a dance step) repeats until it has lasted a few seconds.
    next.setLoop(THREE.LoopRepeat, once ? Math.max(1, Math.round((gesture === 'dance' ? DANCE_LENGTH : SHORTEST_GESTURE) / clip.duration)) : Infinity);
    next.clampWhenFinished = once;
    if (action && action !== next) {
      action.fadeOut(0.5);
      next.fadeIn(0.5);
    }
    next.play();
    action = next;
  }

  async function loadMotions() {
    const paths = new Set([...Object.values(body.gestures), ...Object.values(body.states).flat()]);
    await Promise.all(
      [...paths].map(async (path) => {
        try {
          const gltf = await loader.loadAsync(path);
          motions.set(path, gltf.userData.vrmAnimations[0]);
        } catch (error) {
          console.warn(`Could not load ${path}`, error);
        }
      }),
    );
  }

  function measure() {
    const at = (bone) => vrm.humanoid.getNormalizedBoneNode(bone).getWorldPosition(new THREE.Vector3()).y;
    vrm.scene.updateMatrixWorld(true);
    const head = at('head');
    const hips = at('hips');
    const unit = head - hips;
    // The top of hair or a hat, without letting wings or a halo push the camera far back.
    const top = Math.min(new THREE.Box3().setFromObject(vrm.scene).max.y, head + unit);
    return { head, hips, unit, top };
  }

  /** Some clips stand off to one side. Start each where the model stands, keeping its movement. */
  function fit(motion, rest) {
    const clip = createVRMAnimationClip(motion, vrm);
    const hips = vrm.humanoid.getNormalizedBoneNode('hips');
    const track = clip.tracks.find((candidate) => candidate.name === `${hips.name}.position`);
    if (track) {
      const [dx, dz] = [track.values[0] - rest.x, track.values[2] - rest.z];
      for (let i = 0; i < track.values.length; i += 3) {
        track.values[i] -= dx;
        track.values[i + 2] -= dz;
      }
    }
    return clip;
  }

  /** Where the camera should be: head and torso, or the whole body while dancing. */
  function framing() {
    const full = gesture === 'dance';
    const top = rig.top + rig.unit * 0.12;
    const bottom = full ? -rig.unit * 0.25 : rig.hips - rig.unit * 0.1;
    const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const byHeight = (top - bottom) / 2 / half;
    const byWidth = (rig.unit * (full ? 1.5 : 1.2)) / 2 / half / camera.aspect;
    return { y: (top + bottom) / 2, distance: Math.max(byHeight, byWidth) * 1.05 };
  }

  async function setModel(buffer) {
    const gltf = await loader.parseAsync(buffer, '');
    const loaded = gltf.userData.vrm;
    if (!loaded) throw new Error('This file is a 3D model without VRM data.');
    VRMUtils.removeUnnecessaryVertices(gltf.scene);
    VRMUtils.combineSkeletons(gltf.scene);
    VRMUtils.rotateVRM0(loaded);
    loaded.scene.traverse((object) => (object.frustumCulled = false));

    if (vrm) {
      mixer.stopAllAction();
      scene.remove(vrm.scene);
      VRMUtils.deepDispose(vrm.scene);
    }
    vrm = loaded;
    scene.add(vrm.scene);
    rig = measure();
    if (vrm.lookAt) {
      vrm.lookAt.target = gazeTarget;
      const proxy = new VRMLookAtQuaternionProxy(vrm.lookAt);
      proxy.name = 'lookAtQuaternionProxy';
      vrm.scene.add(proxy);
    }
    const rest = vrm.humanoid.getNormalizedBoneNode('hips').position.clone();
    clips = new Map([...motions].map(([path, motion]) => [path, fit(motion, rest)]));
    mixer = new THREE.AnimationMixer(vrm.scene);
    mixer.addEventListener('finished', () => {
      gesture = null;
      play(clipForState());
    });
    action = null;
    play(clipForState());
    mixer.update(0);
    Object.assign(view, framing());
  }

  function animateFace(delta) {
    const expressions = vrm.expressionManager;
    if (!expressions) return;
    const mouth = mouthSource();
    const asleep = state === 'sleep';
    const shown = asleep ? 'relaxed' : mood;
    for (const name of MOODS) {
      if (name === 'neutral') continue;
      const target = name === shown ? (mouth ? 0.6 : 0.9) : 0;
      face[name] += (target - face[name]) * Math.min(1, delta * 6);
      expressions.setValue(name, face[name]);
    }
    for (const name of MOUTH) {
      face[name] += ((mouth?.[name] ?? 0) - face[name]) * Math.min(1, delta * 22);
      expressions.setValue(name, face[name]);
    }
    blinkIn -= delta;
    if (blinkIn <= 0) {
      blink = 0.16;
      blinkIn = between(2, 6);
    }
    blink = Math.max(0, blink - delta);
    // A wide smile already closes the eyes on many models; blinking on top distorts them.
    const lids = asleep ? 1 : face.happy > 0.5 ? 0 : Math.sin((blink / 0.16) * Math.PI);
    expressions.setValue('blink', lids);
  }

  function animateCamera(delta) {
    const goal = framing();
    const ease = Math.min(1, delta * 2.5);
    view.y += (goal.y - view.y) * ease;
    view.distance += (goal.distance - view.distance) * ease;
    const distance = view.distance * zoom;
    camera.position.set(Math.sin(yaw) * distance, view.y, Math.cos(yaw) * distance);
    camera.lookAt(0, view.y, 0);

    glanceIn -= delta;
    if (glanceIn <= 0) {
      glance.set(between(-0.12, 0.12), between(-0.06, 0.06));
      glanceIn = between(0.8, 3);
    }
    gazeTarget.position.set(camera.position.x + glance.x, camera.position.y + glance.y, camera.position.z);
  }

  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    if (now - last < 1000 / FPS - 2) return;
    const delta = Math.min((now - last) / 1000, 0.1);
    last = now;
    if (!vrm) return;

    if (state === 'idle' && !gesture) {
      idleTimer -= delta;
      if (idleTimer <= 0) {
        const others = body.states.idle.filter((path) => path !== idleClip);
        idleClip = others[Math.floor(Math.random() * others.length)] ?? idleClip;
        idleTimer = between(...body.quiet_time.change_idle_every_seconds);
        play(clipForState());
      }
    }
    mixer.update(delta);
    animateFace(delta);
    animateCamera(delta);
    vrm.update(delta);
    renderer.render(scene, camera);
  }

  function resize() {
    const { clientWidth, clientHeight } = canvas.parentElement;
    if (!clientWidth || !clientHeight) return;
    renderer.setSize(clientWidth, clientHeight, false);
    camera.aspect = clientWidth / clientHeight;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas.parentElement);
  resize();

  // Drag to turn around the model, scroll to move closer.
  let dragFrom = null;
  canvas.addEventListener('pointerdown', (event) => {
    dragFrom = event.clientX - yaw * 200;
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (dragFrom !== null) yaw = Math.max(-1.4, Math.min(1.4, (event.clientX - dragFrom) / 200));
  });
  canvas.addEventListener('pointerup', () => (dragFrom = null));
  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      zoom = Math.max(0.5, Math.min(2.2, zoom * (event.deltaY > 0 ? 1.08 : 0.93)));
    },
    { passive: false },
  );

  requestAnimationFrame(frame);

  return {
    loadMotions,
    setModel,
    get hasModel() {
      return vrm !== null;
    },
    setState(next) {
      if (state === next) return;
      state = next;
      if (!gesture) play(clipForState());
    },
    playGesture(name) {
      if (!clips.has(body.gestures[name])) return;
      gesture = name;
      play(body.gestures[name], true);
    },
    setMood(name) {
      mood = MOODS.includes(name) ? name : 'neutral';
    },
    setMouthSource(source) {
      mouthSource = source;
    },
  };
}
