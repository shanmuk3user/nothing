// A walk cycle worked out from the model's own skeleton, so no animation file is needed.
// Angles are for a model facing +Z with its left side towards +X (VRM's standard pose).

import { THREE } from './vendor/stage.bundle.js';

const PERIOD = 1.25; // seconds for a left and a right step
const FRAMES = 24;
const HIP = THREE.MathUtils.degToRad(23); // how far each leg swings
const KNEE = THREE.MathUtils.degToRad(52);
const ARM = THREE.MathUtils.degToRad(17);
const ARM_DOWN = THREE.MathUtils.degToRad(74); // from the T pose to the sides

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const turn = (axis, angle) => new THREE.Quaternion().setFromAxisAngle(axis, angle);
const chain = (...rotations) => rotations.reduce((all, next) => all.multiply(next), new THREE.Quaternion());

/** One leg at phase p (0 to 1). p = 0 is the middle of its swing forwards. */
function leg(p) {
  const swing = Math.sin(2 * Math.PI * p); // +1: furthest forward
  const lift = Math.max(0, Math.cos(2 * Math.PI * p)); // only while moving forward
  const hip = -HIP * swing;
  const knee = KNEE * (0.08 + 0.92 * lift ** 1.6);
  return { hip, knee, foot: -(hip + knee) * 0.75 };
}

/**
 * @returns {{ clip: THREE.AnimationClip, speed: number }} speed is in model units per second,
 * which is how fast the ground passes under the feet.
 */
export function createWalkClip(vrm) {
  const bone = (name) => vrm.humanoid.getNormalizedBoneNode(name);
  const flip = vrm.meta?.metaVersion === '0' ? -1 : 1; // VRM 0 models face the other way
  const times = Array.from({ length: FRAMES + 1 }, (_, i) => (i / FRAMES) * PERIOD);
  const phases = times.map((t) => t / PERIOD);

  vrm.scene.updateMatrixWorld(true);
  const height = (name) => bone(name)?.getWorldPosition(new THREE.Vector3()).y ?? 0;
  const legLength = Math.max(0.2, height('leftUpperLeg') - height('leftFoot'));

  const tracks = [];
  const rotate = (name, at) => {
    const node = bone(name);
    if (!node) return;
    const values = phases.flatMap((p) => {
      const q = at(p);
      return [q.x * flip, q.y, q.z * flip, q.w];
    });
    tracks.push(new THREE.QuaternionKeyframeTrack(`${node.name}.quaternion`, times, values));
  };

  for (const [side, offset, sign] of [['left', 0, 1], ['right', 0.5, -1]]) {
    const at = (p) => leg((p + offset) % 1);
    rotate(`${side}UpperLeg`, (p) => turn(X, at(p).hip));
    rotate(`${side}LowerLeg`, (p) => turn(X, at(p).knee));
    rotate(`${side}Foot`, (p) => turn(X, at(p).foot));
    // Arms swing against the leg on the same side.
    const swing = (p) => Math.sin(2 * Math.PI * (p + offset));
    rotate(`${side}Shoulder`, () => new THREE.Quaternion());
    rotate(`${side}UpperArm`, (p) => chain(turn(X, ARM * swing(p)), turn(Z, -sign * ARM_DOWN)));
    rotate(`${side}LowerArm`, (p) => turn(Y, -sign * (0.22 + 0.2 * Math.max(0, -swing(p)))));
    rotate(`${side}Hand`, () => turn(Z, -sign * 0.08));
  }
  rotate('hips', (p) => turn(Y, 0.07 * Math.sin(2 * Math.PI * p)));
  rotate('spine', (p) => chain(turn(Y, -0.07 * Math.sin(2 * Math.PI * p)), turn(X, 0.03)));
  for (const name of ['chest', 'upperChest', 'neck']) rotate(name, () => new THREE.Quaternion());
  rotate('head', () => turn(X, -0.02));

  // The hips drop as the legs spread, so the feet stay near the floor.
  const hips = bone('hips');
  const rest = hips.position;
  tracks.push(
    new THREE.VectorKeyframeTrack(
      `${hips.name}.position`,
      times,
      phases.flatMap((p) => {
        const spread = Math.abs(Math.sin(2 * Math.PI * p));
        return [rest.x, rest.y - legLength * (1 - Math.cos(HIP * spread)), rest.z];
      }),
    ),
  );

  const stride = 2 * legLength * Math.sin(HIP); // one step
  return { clip: new THREE.AnimationClip('walk', PERIOD, tracks), speed: (2 * stride) / PERIOD };
}
