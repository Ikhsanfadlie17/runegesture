import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Arena } from './arena.ts';
import { spells } from './rules.ts';
import type { Casting, Spell } from './rules.ts';

export type Aim = { origin: THREE.Vector3; forward: THREE.Vector3; right: THREE.Vector3; up: THREE.Vector3 };
export type CastSource = { castId: number; source: 'webcam' | 'keyboard' };
type Shot = 'ember' | 'wave' | 'rain';
type Impact = Exclude<Spell, 'shield' | 'slash'>;
type Projectile = { spell: Shot; mesh: THREE.Group; direction: THREE.Vector3; remaining: number; speed: number; power: number; source: CastSource };
type Effect = { object: THREE.Object3D; started: number; duration: number; paint: (progress: number) => void; dispose: () => void };

const orb = new THREE.IcosahedronGeometry(1, 1);
const tail = new THREE.ConeGeometry(1, 1, 9);
const up = new THREE.Vector3(0, 1, 0);
const speeds = { ember: 55, wave: 71, rain: 39 };

export class SpellEffects {
  private readonly scene: THREE.Scene;
  private readonly arena: Arena;
  private readonly player: RAPIER.Collider;
  private readonly onImpact: (spell: Impact | 'slash', source: CastSource, now: number) => void;
  private readonly projectiles: Projectile[] = [];
  private readonly effects: Effect[] = [];
  private readonly shotMaterials = new Map<Shot, { core: THREE.MeshBasicMaterial; trail: THREE.MeshBasicMaterial }>();

  constructor(scene: THREE.Scene, arena: Arena, player: RAPIER.Collider, onImpact: (spell: Impact | 'slash', source: CastSource, now: number) => void) {
    this.scene = scene;
    this.arena = arena;
    this.player = player;
    this.onImpact = onImpact;
  }

  cast(cast: Casting, aim: Aim, power: number, now: number, source: CastSource) {
    const { spell } = cast;
    if (spell === 'shield') return;
    if (spell === 'ember' || spell === 'wave') {
      this.shoot(spell, aim.origin.clone().addScaledVector(aim.forward, 0.16), aim.forward, 105, power, source);
      return;
    }
    const hit = this.arena.raycast(aim.origin, aim.forward, spell === 'slash' ? 58 : 62, this.player);
    const point = aim.origin.clone().addScaledVector(aim.forward, hit?.timeOfImpact ?? 28);
    if (spell === 'slash') {
      const axis = aim.right.clone().addScaledVector(aim.up, 0.38 * cast.direction).normalize();
      this.crescent(aim.origin.clone().addScaledVector(aim.forward, 2.25), axis, aim.forward, 1.9, cast.direction, now, 360);
      if (hit) {
        const { radius, damage, crater } = spells.slash;
        this.arena.cut(point, axis, 3.35, radius, damage * power, crater, now);
        this.onImpact(spell, source, now);
        this.crescent(point.clone().addScaledVector(aim.forward, -0.16), axis, aim.forward, 3.5, cast.direction, now, 500);
      }
      return;
    }
    if (!hit || spell === 'stone') {
      point.x = THREE.MathUtils.clamp(point.x, -106, 106);
      point.z = THREE.MathUtils.clamp(point.z, -106, 106);
      point.y = this.arena.terrain.heightAt(point.x, point.z);
    }
    if (spell === 'rain') {
      for (const [index, offset] of [-2.1, 0, 2.1].entries()) {
        const fall = point.clone().addScaledVector(aim.right, offset).addScaledVector(aim.forward, index === 1 ? -0.5 : 0.7);
        const height = Math.max(fall.y, this.arena.terrain.heightAt(fall.x, fall.z));
        fall.y = height + 17 + index * 4;
        fall.x -= 3;
        this.shoot('rain', fall, new THREE.Vector3(0.16, -1, 0).normalize(), 37, power, source);
      }
      return;
    }
    this.hit(point, spell, power, now, source);
  }

  private shoot(spell: Shot, origin: THREE.Vector3, direction: THREE.Vector3, remaining: number, power: number, source: CastSource) {
    let material = this.shotMaterials.get(spell);
    if (!material) {
      const color = spells[spell].color;
      material = {
        core: new THREE.MeshBasicMaterial({ color }),
        trail: new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.57, depthWrite: false, blending: THREE.AdditiveBlending }),
      };
      this.shotMaterials.set(spell, material);
    }
    const group = new THREE.Group();
    const core = new THREE.Mesh(orb, material.core);
    const glow = new THREE.Mesh(tail, material.trail);
    const size = spell === 'rain' ? 0.5 : spell === 'wave' ? 0.32 : 0.23;
    core.scale.setScalar(size);
    glow.rotation.x = Math.PI;
    glow.position.y = -size * 0.95;
    glow.scale.set(size * 0.95, size * 3.6, size * 0.95);
    group.add(core, glow, new THREE.PointLight(spells[spell].color, 9, 6));
    group.position.copy(origin);
    group.quaternion.setFromUnitVectors(up, direction);
    this.scene.add(group);
    this.projectiles.push({ spell, mesh: group, direction, remaining, speed: speeds[spell], power, source });
  }

  private hit(point: THREE.Vector3, spell: Impact, power: number, now: number, source: CastSource) {
    const { radius, damage, crater, color } = spells[spell];
    this.arena.impact(point, radius, damage * power, crater, now);
    this.onImpact(spell, source, now);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.87, 1, 40), new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(point).addScaledVector(up, 0.14);
    ring.scale.setScalar(0.35);
    this.scene.add(ring);
    const group = new THREE.Group();
    group.position.copy(point);
    this.scene.add(group);
    const geometry = new THREE.BufferGeometry();
    const velocities: THREE.Vector3[] = [];
    for (let index = 0; index < (spell === 'wave' || spell === 'frost' ? 42 : 27); index++) {
      const angle = index * 2.39996;
      const force = 1.4 + Math.random() * 3.5;
      velocities.push(new THREE.Vector3(Math.cos(angle) * force, 1.5 + Math.random() * 5.5, Math.sin(angle) * force));
    }
    const position = new THREE.BufferAttribute(new Float32Array(velocities.length * 3), 3);
    geometry.setAttribute('position', position);
    const material = new THREE.PointsMaterial({
      color, size: spell === 'rain' ? 0.31 : 0.23, transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const particles = new THREE.Points(geometry, material);
    particles.frustumCulled = false;
    group.add(particles);

    const columns: THREE.Mesh[] = [];
    const columnGeometry = new THREE.ConeGeometry(1, 1, spell === 'stone' ? 5 : 4);
    const columnMaterial = new THREE.MeshStandardMaterial({
      color, emissive: color, emissiveIntensity: spell === 'frost' ? 0.4 : 0.15, roughness: 0.6, flatShading: true,
    });
    if (spell === 'stone' || spell === 'frost') {
      const amount = spell === 'stone' ? 6 : 10;
      for (let index = 0; index < amount; index++) {
        const angle = index * (2 * Math.PI / amount);
        const column = new THREE.Mesh(columnGeometry, columnMaterial);
        column.position.set(Math.cos(angle) * radius * 0.57, 0, Math.sin(angle) * radius * 0.57);
        column.rotation.set(Math.sin(angle) * 0.23, angle, Math.cos(angle) * 0.23);
        column.scale.set(0.21 + Math.random() * 0.45, 0, 0.21 + Math.random() * 0.34);
        columns.push(column);
        group.add(column);
      }
    }
    const duration = columns.length ? 880 : spell === 'wave' ? 640 : 490;
    this.effects.push({
      object: group, started: now, duration,
      paint(progress) {
        ring.scale.setScalar(0.35 + radius * (1 - (1 - progress) ** 2));
        ring.material.opacity = (1 - progress) * 0.7;
        material.opacity = 1 - progress;
        const seconds = progress * duration / 1000;
        for (let index = 0; index < velocities.length; index++) {
          const velocity = velocities[index];
          position.setXYZ(index, velocity.x * seconds, velocity.y * seconds - 4 * seconds ** 2, velocity.z * seconds);
        }
        position.needsUpdate = true;
        for (const [index, column] of columns.entries()) {
          const height = Math.min(progress * 7, (1 - progress) * 2.3, 1) * (0.85 + (index % 4) * 0.39);
          column.scale.y = height;
          column.position.y = height * 0.48;
        }
      },
      dispose() {
        ring.removeFromParent();
        ring.geometry.dispose();
        ring.material.dispose();
        geometry.dispose();
        material.dispose();
        columnGeometry.dispose();
        columnMaterial.dispose();
      },
    });
  }

  private crescent(center: THREE.Vector3, axis: THREE.Vector3, forward: THREE.Vector3, width: number,
    direction: number, now: number, duration: number) {
    const rise = new THREE.Vector3().crossVectors(axis, forward).normalize();
    const geometry = new THREE.BufferGeometry();
    const positions = [];
    const indices = [];
    const shade = [];
    const base = new THREE.Color(spells.slash.color);
    const edge = new THREE.Color(0x7c5930);
    const segments = 28;
    for (let index = 0; index <= segments; index++) {
      const t = index / segments;
      const face = Math.sin(t * Math.PI);
      const x = (t * 2 - 1) * width * direction;
      for (let strip = 0; strip <= 2; strip++) {
        const curl = (face - 0.56) * width * 0.34 + (strip - 1) * face * width * 0.104;
        const point = center.clone().addScaledVector(axis, x).addScaledVector(rise, curl);
        const color = strip === 1 ? base : edge;
        positions.push(point.x, point.y, point.z);
        shade.push(color.r, color.g, color.b);
      }
      if (index === segments) continue;
      const a = index * 3;
      indices.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5);
    }
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(shade, 3));
    geometry.setIndex(indices);
    geometry.setDrawRange(0, 12);
    const material = new THREE.MeshBasicMaterial({
      vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.83, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const ribbon = new THREE.Mesh(geometry, material);
    this.scene.add(ribbon);
    this.effects.push({
      object: ribbon, started: now, duration,
      paint(progress) {
        geometry.setDrawRange(0, Math.ceil(THREE.MathUtils.clamp(progress * 2.65 + 0.08, 0, 1) * segments) * 12);
        material.opacity = Math.min(0.93, (1 - progress) * 1.8);
      },
      dispose() { geometry.dispose(); material.dispose(); },
    });
  }

  tick(dt: number, now: number, playing: boolean) {
    if (playing) {
      for (let index = this.projectiles.length - 1; index >= 0; index--) {
        const shot = this.projectiles[index];
        const distance = Math.min(shot.remaining, dt * shot.speed);
        const hit = this.arena.raycast(shot.mesh.position, shot.direction, distance, this.player);
        if (hit) {
          this.hit(shot.mesh.position.clone().addScaledVector(shot.direction, hit.timeOfImpact), shot.spell, shot.power, now, shot.source);
          this.removeShot(index);
        } else {
          shot.mesh.position.addScaledVector(shot.direction, distance);
          shot.remaining -= distance;
          if (shot.remaining <= 0) this.removeShot(index);
        }
      }
    }
    for (let index = this.effects.length - 1; index >= 0; index--) {
      const effect = this.effects[index];
      const progress = (now - effect.started) / effect.duration;
      if (progress >= 1) this.removeEffect(index);
      else effect.paint(progress);
    }
  }

  clear() {
    while (this.projectiles.length) this.removeShot(this.projectiles.length - 1);
    while (this.effects.length) this.removeEffect(this.effects.length - 1);
  }

  private removeShot(index: number) {
    this.projectiles[index].mesh.removeFromParent();
    this.projectiles.splice(index, 1);
  }

  private removeEffect(index: number) {
    const [effect] = this.effects.splice(index, 1);
    effect.object.removeFromParent();
    effect.dispose();
  }
}
