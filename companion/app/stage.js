// The 3D side: your VRM model, its motion clips, face, eyes and camera. The model is
// drawn full length on a clear background, with its feet at the bottom of the canvas.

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
import { createWalkClip } from './walk.js';

const MOUTH = ['aa', 'ih', 'ou', 'ee', 'oh'];
const FPS = 30; // the chat model needs the processor more than the picture does
const SHORTEST_GESTURE = 2; // seconds
const DANCE_LENGTH = 5; // seconds
const PROFILE = THREE.MathUtils.degToRad(76); // how far it turns to walk sideways
const WALK = 'walk';
const between = (min, max) => min + Math.random() * (max - min);

export function createStage(canvas, body, { onFrame } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(20, 1, 0.1, 60);
  const halfView = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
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
  let walkSpeed = 0; // model units per second
  let baseYaw = 0;

  let state = 'idle';
  let gesture = null;
  let walking = 0; // -1 left, 1 right
  let heading = 0; // current turn, radians
  let idleClip = body.states.idle[0];
  let idleTimer = between(...body.quiet_time.change_idle_every_seconds);
  let mood = 'neutral';
  let mouthSource = () => null;

  const face = Object.fromEntries([...MOODS, ...MOUTH].map((name) => [name, 0]));
  let blinkIn = 2;
  let blink = 0;
  let glanceIn = 1;
  const glance = new THREE.Vector2();
  let cursor = null; // where the mouse is, in canvas pixels, and when it last moved
  let probe = null; // the pixel under the mouse, tested for "is that the character?"
  let probedAt = 0;
  let hit = false;
  let thinking = false; // the model is working: leave it more of the processor
  const view = { y: 0.9, distance: 5 };
  let rig = null; // heights measured on the current model

  function clipForState() {
    if (walking) return WALK;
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
      const fade = path === WALK || action.getClip() === clips.get(WALK) ? 0.3 : 0.5;
      action.fadeOut(fade);
      next.fadeIn(fade);
    }
    next.play();
    action = next;
  }

  async function loadMotions() {
    const paths = new Set([...Object.values(body.gestures), ...Object.values(body.states).flat()]);
    await Promise.all(
      [...paths]
        .filter((path) => path.endsWith('.vrma'))
        .map(async (path) => {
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
    const box = new THREE.Box3().setFromObject(vrm.scene);
    // The top of hair or a hat, without letting wings or a halo push the camera far back.
    const top = Math.min(box.max.y, head + unit);
    return { head, hips, unit, top, feet: Math.max(box.min.y, -0.05) };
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

  /** The whole body, feet just above the bottom edge. A dance gets more room. */
  function framing() {
    const height = rig.top - rig.feet;
    const bottom = rig.feet - height * 0.015;
    const top = rig.top + height * (gesture === 'dance' ? 0.16 : 0.035);
    return { y: (top + bottom) / 2, distance: (top - bottom) / 2 / halfView };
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
    baseYaw = vrm.scene.rotation.y;
    heading = 0;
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
    const walk = createWalkClip(vrm);
    clips.set(WALK, walk.clip);
    walkSpeed = walk.speed;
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

  const pixelsPerUnit = () => canvas.clientHeight / (2 * view.distance * halfView);

  function animateCamera(delta, now) {
    const goal = framing();
    const ease = Math.min(1, delta * 3);
    view.y += (goal.y - view.y) * ease;
    view.distance += (goal.distance - view.distance) * ease;
    camera.position.set(0, view.y, view.distance);
    camera.lookAt(0, view.y, 0);

    glanceIn -= delta;
    if (glanceIn <= 0) {
      glance.set(between(-0.12, 0.12), between(-0.06, 0.06));
      glanceIn = between(0.8, 3);
    }
    if (walking) {
      gazeTarget.position.set(walking * 3, rig.head - 0.1, 0.6); // where it is going
    } else if (cursor && now - cursor.at < 4000) {
      const unitPixels = pixelsPerUnit();
      const headY = canvas.clientHeight / 2 - (rig.head - view.y) * unitPixels;
      const x = THREE.MathUtils.clamp((cursor.x - canvas.clientWidth / 2) / unitPixels, -3, 3);
      const y = THREE.MathUtils.clamp((headY - cursor.y) / unitPixels, -2, 2);
      gazeTarget.position.set(x * 0.8, rig.head + y * 0.8, 1.8);
    } else {
      gazeTarget.position.set(glance.x * 3, view.y + (rig.head - view.y) + glance.y * 3, view.distance);
    }
  }

  function readProbe() {
    const gl = renderer.getContext();
    const ratio = renderer.getPixelRatio();
    const size = 5; // a few pixels of slack around thin arms and hair
    const pixels = new Uint8Array(size * size * 4);
    const x = Math.round(probe.x * ratio) - 2;
    const y = Math.round(canvas.height - probe.y * ratio) - 2;
    gl.readPixels(x, y, size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 20) return true;
    return false;
  }

  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const fps = state === 'sleep' ? FPS / 4 : thinking ? FPS / 2 : FPS;
    if (now - last < 1000 / fps - 2) return;
    const delta = Math.min((now - last) / 1000, 0.15);
    last = now;
    if (!vrm) return;

    if (state === 'idle' && !gesture && !walking) {
      idleTimer -= delta;
      if (idleTimer <= 0) {
        const others = body.states.idle.filter((path) => path !== idleClip);
        idleClip = others[Math.floor(Math.random() * others.length)] ?? idleClip;
        idleTimer = between(...body.quiet_time.change_idle_every_seconds);
        play(clipForState());
      }
    }
    heading += (walking * PROFILE - heading) * Math.min(1, delta * 9);
    vrm.scene.rotation.y = baseYaw + heading;
    mixer.update(delta);
    animateFace(delta);
    animateCamera(delta, now);
    vrm.update(delta);
    renderer.render(scene, camera);
    // Reading pixels back stalls the graphics card, so not on every frame.
    if (!probe) hit = false;
    else if (now - probedAt > 100) {
      hit = readProbe();
      probedAt = now;
    }
    onFrame?.({ delta, hit });
  }

  function resize() {
    const { clientWidth, clientHeight } = canvas;
    if (!clientWidth || !clientHeight) return;
    renderer.setSize(clientWidth, clientHeight, false);
    camera.aspect = clientWidth / clientHeight;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  requestAnimationFrame(frame);

  return {
    loadMotions,
    setModel,
    get hasModel() {
      return vrm !== null;
    },
    get busy() {
      return gesture !== null || walking !== 0;
    },
    setState(next) {
      if (state === next) return;
      state = next;
      if (!gesture) play(clipForState());
    },
    playGesture(name) {
      if (walking || !clips.has(body.gestures[name])) return;
      gesture = name;
      play(body.gestures[name], true);
    },
    /** -1 walks to the left, 1 to the right, 0 stops. */
    setWalking(direction) {
      if (walking === direction || !vrm) return;
      walking = direction;
      if (direction) gesture = null;
      play(clipForState());
    },
    /** How fast the feet cover the ground, in screen pixels per second. */
    walkPixelsPerSecond() {
      return rig ? walkSpeed * pixelsPerUnit() : 0;
    },
    setThinking(value) {
      thinking = value;
    },
    setMood(name) {
      mood = MOODS.includes(name) ? name : 'neutral';
    },
    setMouthSource(source) {
      mouthSource = source;
    },
    /** The mouse, in canvas pixels: the eyes follow it and clicks are tested against it. */
    setPointer(x, y) {
      const inside = x >= 0 && y >= 0 && x < canvas.clientWidth && y < canvas.clientHeight;
      if (inside && (!probe || probe.x !== x || probe.y !== y)) probedAt = 0;
      probe = inside ? { x, y } : null;
      if (!cursor || Math.hypot(x - cursor.x, y - cursor.y) > 3) cursor = { x, y, at: performance.now() };
    },
  };
}
