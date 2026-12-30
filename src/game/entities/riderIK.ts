import * as THREE from 'three';

/** World-space contact points the rider's body must reach. */
export interface MotoRiderTargets {
  hips: THREE.Vector3;
  leftHand: THREE.Vector3;
  rightHand: THREE.Vector3;
  leftFoot: THREE.Vector3;
  rightFoot: THREE.Vector3;
  /** Where the left foot rests on the road when stopped. */
  leftGround: THREE.Vector3;
  /** Bike orientation, used to aim elbows and knees. */
  quat: THREE.Quaternion;
}

export function createMotoRiderTargets(): MotoRiderTargets {
  return {
    hips: new THREE.Vector3(),
    leftHand: new THREE.Vector3(),
    rightHand: new THREE.Vector3(),
    leftFoot: new THREE.Vector3(),
    rightFoot: new THREE.Vector3(),
    leftGround: new THREE.Vector3(),
    quat: new THREE.Quaternion(),
  };
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _u = new THREE.Vector3();
const _p = new THREE.Vector3();
const _from = new THREE.Vector3();
const _to = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _swing = new THREE.Quaternion();
const _parent = new THREE.Quaternion();
const _world = new THREE.Quaternion();
const _rootStart = new THREE.Quaternion();
const _midStart = new THREE.Quaternion();
const _solved = new THREE.Quaternion();

/** Rotates a bone so the world direction `from` points along `to`. */
function swingBone(bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3): void {
  if (!bone.parent) return;
  const fromLenSq = from.lengthSq();
  const toLenSq = to.lengthSq();
  if (fromLenSq < 1e-8 || toLenSq < 1e-8) return;
  _from.copy(from).multiplyScalar(1 / Math.sqrt(fromLenSq));
  _to.copy(to).multiplyScalar(1 / Math.sqrt(toLenSq));
  _swing.setFromUnitVectors(_from, _to);
  bone.parent.getWorldQuaternion(_parent).invert();
  bone.getWorldQuaternion(_world).premultiply(_swing).premultiply(_parent);
  if (
    !Number.isFinite(_world.x) ||
    !Number.isFinite(_world.y) ||
    !Number.isFinite(_world.z) ||
    !Number.isFinite(_world.w)
  ) {
    return;
  }
  bone.quaternion.copy(_world);
  bone.updateMatrixWorld(true);
}

/** Total length of a two-bone limb in world units. */
export function limbLength(root: THREE.Object3D, mid: THREE.Object3D, end: THREE.Object3D): number {
  root.getWorldPosition(_a);
  mid.getWorldPosition(_b);
  end.getWorldPosition(_c);
  return _a.distanceTo(_b) + _b.distanceTo(_c);
}

/** Analytic two-bone IK: places `end` on `target`, bending the joint toward `pole`. */
export function solveLimb(
  root: THREE.Object3D,
  mid: THREE.Object3D,
  end: THREE.Object3D,
  target: THREE.Vector3,
  pole: THREE.Vector3,
  weight: number
): void {
  if (weight <= 0.001) return;
  _rootStart.copy(root.quaternion);
  _midStart.copy(mid.quaternion);
  root.getWorldPosition(_a);
  mid.getWorldPosition(_b);
  end.getWorldPosition(_c);
  const upper = _a.distanceTo(_b);
  const lower = _b.distanceTo(_c);
  if (!Number.isFinite(upper) || !Number.isFinite(lower) || upper < 1e-4 || lower < 1e-4) return;

  _u.copy(target).sub(_a);
  const rawLen = _u.length();
  if (!Number.isFinite(rawLen) || rawLen < 1e-4) return;
  const dist = THREE.MathUtils.clamp(rawLen, Math.abs(upper - lower) + 0.001, upper + lower - 0.001);
  _u.multiplyScalar(1 / rawLen);

  // Project pole perpendicular to limb axis; fall back to an orthogonal axis if collinear
  _p.copy(pole).addScaledVector(_u, -pole.dot(_u));
  if (_p.lengthSq() < 1e-6) {
    _p.set(Math.abs(_u.x) < 0.9 ? 1 : 0, 0, Math.abs(_u.x) < 0.9 ? 0 : 1);
    _p.addScaledVector(_u, -_p.dot(_u));
  }
  const pLen = _p.length();
  if (pLen < 1e-6) return;
  _p.multiplyScalar(1 / pLen);

  const cos = THREE.MathUtils.clamp((upper * upper + dist * dist - lower * lower) / (2 * upper * dist), -1, 1);
  const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
  _mid.copy(_a).addScaledVector(_u, upper * cos).addScaledVector(_p, upper * sin);

  swingBone(root, _from.copy(_b).sub(_a), _to.copy(_mid).sub(_a));
  mid.getWorldPosition(_b);
  end.getWorldPosition(_c);
  _to.copy(_a).addScaledVector(_u, dist).sub(_b);
  swingBone(mid, _from.copy(_c).sub(_b), _to);

  if (weight < 1) {
    _solved.copy(root.quaternion);
    root.quaternion.copy(_rootStart).slerp(_solved, weight);
    _solved.copy(mid.quaternion);
    mid.quaternion.copy(_midStart).slerp(_solved, weight);
    root.updateMatrixWorld(true);
  }
}
