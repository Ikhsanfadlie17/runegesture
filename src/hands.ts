import * as THREE from 'three';
import { spells } from './rules.ts';
import type { Casting, Spell } from './rules.ts';

type Fingers = readonly [number, number, number, number, number];
export type TrackedHand = { side: 'left' | 'right'; roll: number; x: number; y: number; curls: Fingers };
export type CastAnimation = Casting & { side: 'left' | 'right'; releasedAt?: number };

const relaxed: Fingers = [0.31, 0.34, 0.42, 0.49, 0.58];
const poses: Record<Spell, Fingers> = {
  ember: [0.2, 0.04, 0.07, 0.1, 0.16],
  wave: [0.55, 0.05, 0.8, 0.9, 1],
  shield: [0.2, 0.04, 0.04, 0.85, 0.95],
  slash: [0.7, 1, 1, 1, 1],
  stone: [0.05, 0.9, 1, 1, 1],
  rain: [0.2, 0.75, 0.85, 0.94, 0.96],
  frost: [0.04, 0.06, 0.94, 0.94, 0.04],
};

const fabric = new THREE.MeshStandardMaterial({ color: 0x293c39, roughness: 0.91, flatShading: true });
const leather = new THREE.MeshStandardMaterial({ color: 0x514137, roughness: 0.83, flatShading: true });
const trim = new THREE.MeshStandardMaterial({ color: 0xbda17b, roughness: 0.48, metalness: 0.43, flatShading: true });
const skin = new THREE.MeshStandardMaterial({ color: 0xbb845f, roughness: 0.84, flatShading: true });
const nail = new THREE.MeshStandardMaterial({ color: 0xe4b396, roughness: 0.58 });
const jointGeometry = new THREE.SphereGeometry(1, 8, 6);

function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D) {
  const piece = new THREE.Mesh(geometry, material);
  parent.add(piece);
  return piece;
}

class Hand {
  readonly root = new THREE.Group();
  private readonly side: -1 | 1;
  private readonly fingers: THREE.Group[][] = [];
  private readonly marker: THREE.Mesh<THREE.OctahedronGeometry, THREE.MeshStandardMaterial>;
  private readonly energy: THREE.Mesh<THREE.IcosahedronGeometry, THREE.MeshBasicMaterial>;
  private readonly orbit: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
  private readonly light: THREE.PointLight;

  constructor(side: -1 | 1) {
    this.side = side;
    this.root.scale.x = side;
    const sleeve = mesh(new THREE.CylinderGeometry(0.132, 0.197, 0.59, 8), fabric, this.root);
    sleeve.position.set(0, -0.54, -0.005);
    sleeve.scale.z = 0.72;
    const bracer = mesh(new THREE.CylinderGeometry(0.147, 0.162, 0.22, 8), leather, this.root);
    bracer.position.y = -0.31;
    bracer.scale.z = 0.7;
    for (const y of [-0.4, -0.217]) {
      const edge = mesh(new THREE.CylinderGeometry(0.153, 0.155, 0.025, 8), trim, this.root);
      edge.position.y = y;
      edge.scale.z = 0.73;
    }
    const palm = mesh(new THREE.CapsuleGeometry(0.145, 0.18, 5, 9), leather, this.root);
    palm.scale.set(1.11, 0.96, 0.52);
    palm.position.set(0.005, -0.025, 0);
    const plate = mesh(new THREE.CapsuleGeometry(0.1, 0.11, 4, 7), fabric, this.root);
    plate.scale.z = 0.26;
    plate.rotation.z = -0.12;
    plate.position.set(0.013, -0.024, 0.074);
    const frame = mesh(new THREE.TorusGeometry(0.065, 0.011, 5, 6), trim, this.root);
    frame.position.set(0.012, -0.038, 0.103);
    frame.rotation.z = Math.PI / 6;
    this.marker = new THREE.Mesh(new THREE.OctahedronGeometry(0.046), new THREE.MeshStandardMaterial({
      color: 0x719887, emissive: 0x3e7662, emissiveIntensity: 0.55, roughness: 0.35, metalness: 0.3,
    }));
    this.marker.position.set(0.012, -0.038, 0.115);
    this.marker.scale.z = 0.48;
    this.root.add(this.marker);

    this.finger(-0.13, -0.044, [0.128, 0.11], -0.87, 0.052);
    this.finger(-0.109, 0.116, [0.116, 0.079, 0.071], -0.105, 0.038);
    this.finger(-0.025, 0.143, [0.134, 0.094, 0.069], -0.035, 0.041);
    this.finger(0.062, 0.131, [0.119, 0.083, 0.066], 0.052, 0.037);
    this.finger(0.127, 0.109, [0.092, 0.062, 0.052], 0.15, 0.033);

    this.energy = new THREE.Mesh(new THREE.IcosahedronGeometry(0.142, 1), new THREE.MeshBasicMaterial({
      color: 0xf5df91, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.energy.position.set(-0.028, 0.245, -0.14);
    this.root.add(this.energy);
    this.orbit = new THREE.Mesh(new THREE.TorusGeometry(0.195, 0.008, 6, 32), new THREE.MeshBasicMaterial({
      color: 0xf5df91, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.orbit.position.copy(this.energy.position);
    this.root.add(this.orbit);
    this.light = new THREE.PointLight(0xf5df91, 0, 1.4, 1.6);
    this.light.position.copy(this.energy.position);
    this.root.add(this.light);
  }

  private finger(x: number, y: number, lengths: number[], spread: number, radius: number) {
    const bones: THREE.Group[] = [];
    let parent: THREE.Object3D = this.root;
    for (let index = 0; index < lengths.length; index++) {
      const bone = new THREE.Group();
      parent.add(bone);
      if (index === 0) {
        bone.position.set(x, y, 0);
        bone.rotation.z = spread;
      } else bone.position.y = lengths[index - 1];
      const r = radius * (1 - index * 0.14);
      const segment = mesh(new THREE.CapsuleGeometry(r, Math.max(0.005, lengths[index] - r), 4, 8),
        index === 0 ? leather : skin, bone);
      segment.position.y = lengths[index] * 0.52;
      if (index === lengths.length - 1) {
        const fingernail = mesh(jointGeometry, nail, bone);
        fingernail.scale.set(r * 0.55, r * 0.58, r * 0.16);
        fingernail.position.set(0, lengths[index] * 0.73, r * 0.86);
      }
      bones.push(bone);
      parent = bone;
    }
    this.fingers.push(bones);
  }

  update(now: number, blend: number, aspect: number, tracked: TrackedHand | undefined, charged: boolean,
    animation: CastAnimation | undefined, moving: boolean, main: boolean) {
    const idle = Math.sin(now * 0.0035 + this.side) * 0.012;
    const sway = moving ? Math.sin(now * 0.011 + this.side) * 0.028 : 0;
    const baseX = this.side * Math.min(0.77, Math.max(0.2, aspect * 0.34 + 0.06));
    let x = baseX + (tracked?.x ?? 0) * 0.16;
    let y = -0.555 + idle + sway - (tracked?.y ?? 0) * 0.14;
    let z = -1.67;
    let pitch = -0.44;
    let yaw = this.side * 0.19;
    let roll = this.side * 0.21 + THREE.MathUtils.clamp(tracked?.roll ?? 0, -1.0, 1.0) * 0.63;
    let curls = tracked?.curls ?? relaxed;
    let intensity = charged ? 0.52 : 0;
    const spell = animation?.spell;
    if (animation && spell) {
      const phase = animation.releasedAt === undefined
        ? THREE.MathUtils.clamp((now - animation.started) / spells[spell].windup, 0, 1) : 1;
      const anticipation = main ? 1 : 0.53;
      if (animation.releasedAt === undefined) {
        x += this.side * phase * (spell === 'slash' && main ? 0.22 : -0.14) * anticipation;
        y += phase * 0.16 * anticipation;
        z += phase * 0.2 * anticipation;
        pitch -= phase * 0.33;
        roll += (spell === 'slash' ? animation.direction * -0.65 : this.side * 0.3) * phase * anticipation;
        intensity = 0.32 + phase * 0.62 * anticipation;
        curls = spell === 'ember' && phase < 0.75 ? poses.slash : poses[spell];
      } else {
        const elapsed = (now - animation.releasedAt) / 530;
        const strike = elapsed < 0.27 ? 0.58 + elapsed * 1.55 : Math.max(0, (1 - elapsed) / 0.73);
        const flick = strike * anticipation;
        z -= 0.45 * flick;
        y += 0.23 * flick;
        pitch += 0.43 * flick;
        yaw += this.side * 0.35 * flick;
        if (spell === 'slash' && main) {
          x -= animation.direction * 0.63 * flick;
          y -= 0.11 * flick;
          roll += animation.direction * 1.08 * flick;
        } else if (spell === 'rain' || spell === 'stone') pitch -= 0.53 * flick;
        intensity = Math.max(0, (1 - elapsed) * 0.46);
        curls = poses[spell];
      }
    }
    this.root.position.x += (x - this.root.position.x) * blend;
    this.root.position.y += (y - this.root.position.y) * blend;
    this.root.position.z += (z - this.root.position.z) * blend;
    this.root.rotation.x += (pitch - this.root.rotation.x) * blend;
    this.root.rotation.y += (yaw - this.root.rotation.y) * blend;
    this.root.rotation.z += (roll - this.root.rotation.z) * blend;
    for (let digit = 0; digit < this.fingers.length; digit++) {
      for (let index = 0; index < this.fingers[digit].length; index++) {
        const bone = this.fingers[digit][index];
        const angle = -(digit === 0 ? 0.12 : 0.055) - curls[digit] * (index === 0 ? 1.12 : 1.3);
        bone.rotation.x += (angle - bone.rotation.x) * blend;
      }
    }
    const spellColor = spell ? spells[spell].color : 0xf5df91;
    this.marker.material.emissive.setHex(intensity > 0 ? spellColor : 0x3e7662);
    this.marker.material.emissiveIntensity = 0.45 + intensity * 2;
    this.energy.visible = this.orbit.visible = intensity > 0.02;
    if (this.energy.visible) {
      this.energy.material.color.setHex(spellColor);
      this.orbit.material.color.setHex(spellColor);
      this.energy.material.opacity = intensity * (main ? 0.48 : 0.24);
      this.orbit.material.opacity = intensity * 0.72;
      this.energy.scale.setScalar(0.34 + intensity * 0.72);
      this.energy.rotation.set(now * 0.002, now * 0.003, 0);
      this.orbit.rotation.set(0.8 + now * 0.002, now * 0.0026, 0.18);
      this.orbit.scale.setScalar(0.56 + intensity * 0.64);
    }
    this.light.color.setHex(spellColor);
    this.light.intensity = intensity * 1.8;
  }
}

export class FirstPersonHands {
  readonly scene = new THREE.Scene();
  readonly lens = new THREE.PerspectiveCamera(51, 1, 0.02, 12);
  private readonly right = new Hand(1);
  private readonly left = new Hand(-1);

  constructor() {
    this.scene.add(this.right.root, this.left.root, new THREE.HemisphereLight(0xffedd7, 0x504340, 2.65));
    const light = new THREE.DirectionalLight(0xffddaa, 2.3);
    light.position.set(2, 4, 3);
    this.scene.add(light);
    this.update(0, 0.3, undefined, false, undefined, false);
  }

  resize(aspect: number) {
    this.lens.aspect = aspect;
    this.lens.updateProjectionMatrix();
  }

  update(now: number, dt: number, tracked: TrackedHand | undefined, charged: boolean,
    animation: CastAnimation | undefined, moving: boolean) {
    const blend = 1 - Math.exp(-dt * 16);
    const leftMain = (animation?.side ?? tracked?.side) === 'left';
    this.left.update(now, blend, this.lens.aspect, tracked?.side === 'left' ? tracked : undefined, charged && leftMain, animation, moving, leftMain);
    this.right.update(now, blend, this.lens.aspect, tracked?.side === 'right' ? tracked : undefined, charged && !leftMain, animation, moving, !leftMain);
  }
}
