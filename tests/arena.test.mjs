import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { Arena } from '../src/arena.ts';

test('wall and crater visuals stay matched to ray collisions, including after reset', async () => {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -19.5, z: 0 });
  try {
    const arena = new Arena(new THREE.Scene(), world);
    const wallRay = new RAPIER.Ray({ x: 0, y: 1.5, z: 2 }, { x: 0, y: 0, z: -1 });
    const peakRay = new RAPIER.Ray({ x: -49, y: 65, z: -57 }, { x: 0, y: -1, z: 0 });
    const wallDistance = () => world.castRay(wallRay, 28, true)?.timeOfImpact;
    const peakHeight = () => 65 - world.castRay(peakRay, 80, true).timeOfImpact;
    world.step();
    const originalWall = wallDistance();
    const originalPeak = peakHeight();
    assert.ok(originalWall >= 20 && originalWall < 28);

    arena.impact(new THREE.Vector3(0, 1.5, 2 - originalWall), 7.5, 78, 2.6, 100);
    for (let i = 0; i < 420; i++) {
      world.step();
      arena.tick(100 + i * 17);
    }
    assert.ok(arena.destroyed > 0);
    assert.ok(wallDistance() === undefined || wallDistance() > originalWall + 0.5);

    arena.impact(new THREE.Vector3(-49, originalPeak, -57), 7.5, 78, 2.6, 8000);
    world.step();
    assert.ok(peakHeight() < originalPeak - 1);
    assert.ok(Math.abs(peakHeight() - arena.terrain.heightAt(-49, -57)) < 0.001);

    arena.reset();
    world.step();
    assert.equal(arena.destroyed, 0);
    assert.equal(arena.craters, 0);
    assert.ok(Math.abs(wallDistance() - originalWall) < 0.001);
    assert.ok(Math.abs(peakHeight() - originalPeak) < 0.001);
  } finally {
    world.free();
  }
});

test('a directed slash opens the targeted wall and leaves the neighboring building intact', async () => {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -19.5, z: 0 });
  try {
    const arena = new Arena(new THREE.Scene(), world);
    const targetRay = new RAPIER.Ray({ x: 0, y: 1.5, z: 2 }, { x: 0, y: 0, z: -1 });
    const otherRay = new RAPIER.Ray({ x: 15, y: 1.5, z: 2 }, { x: 0, y: 0, z: -1 });
    world.step();
    const at = world.castRay(targetRay, 32, true).timeOfImpact;
    const other = world.castRay(otherRay, 36, true).timeOfImpact;
    arena.cut(new THREE.Vector3(0, 1.5, 2 - at), new THREE.Vector3(1, 0.22, 0).normalize(), 3.1, 1.05, 84, 0.8, 100);
    for (let index = 0; index < 420; index++) {
      world.step();
      arena.tick(index * 17 + 100);
    }
    assert.ok(arena.destroyed >= 3);
    assert.equal(world.castRay(targetRay, 25, true), null);
    assert.ok(Math.abs(world.castRay(otherRay, 36, true).timeOfImpact - other) < 0.001);
  } finally {
    world.free();
  }
});

test('the three challenge objectives respond to their own wall, tower, and terrain changes', async () => {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -19.5, z: 0 });
  try {
    const arena = new Arena(new THREE.Scene(), world);
    assert.deepEqual(arena.trialProgress(), [false, false, false]);

    arena.cut(new THREE.Vector3(0, 1.5, -21.9), new THREE.Vector3(1, 0.22, 0).normalize(), 3.1, 1.05, 84, 0.8, 100);
    assert.deepEqual(arena.trialProgress(), [true, false, false]);

    arena.impact(new THREE.Vector3(-14, arena.terrain.heightAt(-14, -25), -25), 7.5, 78, 2.6, 260);
    assert.deepEqual(arena.trialProgress(), [true, true, false]);

    const { x, z } = arena.craterTarget;
    arena.impact(new THREE.Vector3(x, arena.terrain.heightAt(x, z), z), 4, 82, 3.4, 450);
    assert.deepEqual(arena.trialProgress(), [true, true, true]);
    arena.reset();
    assert.deepEqual(arena.trialProgress(), [false, false, false]);
  } finally {
    world.free();
  }
});
