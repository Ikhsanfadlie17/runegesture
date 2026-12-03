import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { findUnsupported, Terrain } from './rules.ts';

const groundMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.96 });
const cube = new THREE.BoxGeometry(1, 1, 1);
const rockGeometry = new THREE.IcosahedronGeometry(1, 0);
const foliageGeometry = new THREE.ConeGeometry(1, 1, 5);
const palette = {
  sand: 0xc9ab79, brick: 0x9f7857, roof: 0xa55d46, beam: 0x5b4334,
  tower: 0xa79c89, stone: 0x888984, trunk: 0x624630, leaf: 0x3b6850,
  leafLight: 0x669171,
};

type Piece = {
  id: string;
  anchored: boolean;
  links: string[];
  object: THREE.Object3D;
  body: RAPIER.RigidBody;
  hp: number;
  size: THREE.Vector3;
  color: number;
  base: number;
  detachedAt?: number;
};

type Rubble = { mesh: THREE.Mesh; body: RAPIER.RigidBody; expires: number };
type Tile = { column: number; row: number; mesh: THREE.Mesh; collider: RAPIER.Collider };
type Segment = { axis: THREE.Vector3; halfLength: number };
const cellsPerTile = 28;
const dirt = new THREE.Color(0x836d54);
const grass = new THREE.Color(0x75834c);
const ridge = new THREE.Color(0x7e8273);
const summit = new THREE.Color(0xc4c5b1);

export class Arena {
  readonly terrain = new Terrain();
  readonly container = new THREE.Group();
  readonly craterTarget = { x: 10, z: -12 };
  private targetHeight = 0;
  private targetWall = '';
  private targetTower = '';
  private readonly world: RAPIER.World;
  private readonly tiles: Tile[] = [];
  private readonly pieces = new Map<string, Piece>();
  private readonly activePieces = new Set<Piece>();
  private readonly rubble: Rubble[] = [];
  private readonly materials = new Map<number, THREE.MeshStandardMaterial>();
  private serial = 0;
  private seed = 318;
  destroyed = 0;
  craters = 0;

  constructor(scene: THREE.Scene, world: RAPIER.World) {
    this.world = world;
    scene.add(this.container);
    for (let row = 0; row < this.terrain.cells; row += cellsPerTile) {
      for (let column = 0; column < this.terrain.cells; column += cellsPerTile) {
        const geometry = this.tileGeometry(column, row);
        const mesh = new THREE.Mesh(geometry, groundMaterial);
        mesh.receiveShadow = true;
        this.container.add(mesh);
        const collider = world.createCollider(new RAPIER.ColliderDesc(this.tileShape(geometry)));
        this.tiles.push({ column, row, mesh, collider });
      }
    }
    this.populate();
  }

  private tileGeometry(columnStart: number, rowStart: number) {
    const positions = [];
    const colors = [];
    const indices = [];
    const color = new THREE.Color();
    const width = cellsPerTile + 1;
    for (let row = 0; row < width; row++) {
      for (let column = 0; column < width; column++) {
        const x = this.terrain.coordinate(columnStart + column);
        const z = this.terrain.coordinate(rowStart + row);
        const y = this.terrain.heights[this.terrain.index(columnStart + column, rowStart + row)];
        positions.push(x, y, z);
        const mottling = (Math.sin(x * 0.28 + z * 0.35) * Math.cos(z * 0.19) + 1) * 0.5;
        color.copy(grass).lerp(dirt, 0.2 + mottling * 0.22);
        color.lerp(ridge, THREE.MathUtils.smoothstep(y, 4, 19));
        color.lerp(summit, THREE.MathUtils.smoothstep(y, 18, 29));
        if (y < -0.45) color.lerp(dirt, THREE.MathUtils.clamp((-0.45 - y) / 2.5, 0, 1));
        colors.push(color.r, color.g, color.b);
        if (row === cellsPerTile || column === cellsPerTile) continue;
        const index = row * width + column;
        indices.push(index, index + width, index + 1, index + 1, index + width, index + width + 1);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
  }

  private tileShape(geometry: THREE.BufferGeometry) {
    return new RAPIER.TriMesh(
      Float32Array.from(geometry.attributes.position.array),
      Uint32Array.from(geometry.index!.array),
      RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES,
    );
  }

  private refreshTile(tile: Tile) {
    const geometry = this.tileGeometry(tile.column, tile.row);
    tile.mesh.geometry.dispose();
    tile.mesh.geometry = geometry;
    tile.collider.setShape(this.tileShape(geometry));
  }

  private random() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private material(color: number) {
    let material = this.materials.get(color);
    if (!material) {
      material = new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true });
      this.materials.set(color, material);
    }
    return material;
  }

  private box(size: THREE.Vector3, color: number) {
    const mesh = new THREE.Mesh(cube, this.material(color));
    mesh.scale.copy(size);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  private piece(x: number, y: number, z: number, size: THREE.Vector3, color: number, hp: number, anchored: boolean, model?: THREE.Object3D) {
    const object = model ?? this.box(size, color);
    object.position.set(x, y, z);
    this.container.add(object);
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z));
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2).setFriction(0.82),
      body,
    );
    const id = 'p' + ++this.serial;
    const piece: Piece = { id, anchored, links: [], object, body, hp, size, color, base: this.terrain.heightAt(x, z) };
    this.pieces.set(id, piece);
    return piece;
  }

  private connect(a: Piece, b: Piece) {
    a.links.push(b.id);
    b.links.push(a.id);
  }

  private building(x: number, z: number, height: number, tone: number) {
    const base = this.terrain.heightAt(x, z);
    const width = 6;
    const depth = 4.8;
    const pillars: Piece[] = [];
    for (const dx of [-2.7, 2.7]) {
      for (const dz of [-2.1, 2.1]) {
        const bottom = this.terrain.heightAt(x + dx, z + dz) - 0.12;
        const top = base + height;
        const pillar = this.piece(x + dx, (bottom + top) / 2, z + dz, new THREE.Vector3(0.68, top - bottom, 0.68), tone, 51, true);
        pillars.push(pillar);
      }
    }
    const roof = [];
    for (let index = 0; index < 3; index++) {
      const panel = this.piece(x + (index - 1) * 2.02, base + height + 0.27, z, new THREE.Vector3(2.02, 0.54, depth + 0.32), palette.roof, 44, false);
      if (index > 0) this.connect(panel, roof[index - 1]);
      roof.push(panel);
    }
    for (let index = 0; index < pillars.length; index++) this.connect(pillars[index], roof[index < 2 ? 0 : 2]);
    const wallColors = [palette.sand, tone, palette.brick];
    const backWalls: Piece[] = [];
    for (let index = 0; index < 3; index++) {
      const back = this.piece(x + (index - 1) * 1.72, base + height * 0.42, z - 2.1, new THREE.Vector3(1.68, height * 0.84, 0.43), wallColors[index], 35, true);
      backWalls.push(back);
      this.connect(back, roof[index]);
      if (index !== 1) {
        this.piece(x + (index - 1) * 1.72, base + height * 0.43, z + 2.1, new THREE.Vector3(1.55, height * 0.86, 0.43), tone, 34, true);
      }
    }
    for (const side of [-1, 1]) {
      for (const offset of [-1.15, 1.15]) {
        this.piece(x + side * 2.7, base + height * 0.42, z + offset, new THREE.Vector3(0.46, height * 0.84, 1.72), tone, 37, true);
      }
    }
    const lintel = this.piece(x, base + height - 0.27, z + 2.1, new THREE.Vector3(width - 0.5, 0.34, 0.56), palette.beam, 36, false);
    this.connect(lintel, roof[1]);
    return backWalls[1].id;
  }

  private tower(x: number, z: number) {
    const base = this.terrain.heightAt(x, z);
    const legs = [];
    for (const sideX of [-1, 1]) {
      for (const sideZ of [-1, 1]) {
        legs.push(this.piece(x + sideX * 1.48, base + 2.2, z + sideZ * 1.48, new THREE.Vector3(0.75, 4.4, 0.75), palette.tower, 60, true));
      }
    }
    const platform = this.piece(x, base + 4.66, z, new THREE.Vector3(4.4, 0.52, 4.4), palette.beam, 70, false);
    for (const leg of legs) this.connect(leg, platform);
    for (let index = -1; index <= 1; index++) {
      const block = this.piece(x + index * 1.28, base + 5.28, z, new THREE.Vector3(0.9, 0.82, 3.2), palette.sand, 40, false);
      this.connect(block, platform);
    }
    return platform.id;
  }

  private tree(x: number, z: number, size: number) {
    const tree = new THREE.Group();
    const trunk = this.box(new THREE.Vector3(size * 0.23, size * 0.72, size * 0.23), palette.trunk);
    trunk.position.y = -size * 0.29;
    tree.add(trunk);
    for (let index = 0; index < 3; index++) {
      const foliage = new THREE.Mesh(foliageGeometry, this.material(index === 2 ? palette.leafLight : palette.leaf));
      foliage.scale.set(size * (0.55 - index * 0.09), size * 0.68, size * (0.55 - index * 0.09));
      foliage.position.y = size * (index * 0.29 - 0.08);
      foliage.rotation.y = index * 0.31;
      foliage.castShadow = true;
      tree.add(foliage);
    }
    this.piece(x, this.terrain.heightAt(x, z) + size * 0.61, z, new THREE.Vector3(size * 0.56, size * 1.24, size * 0.56), palette.leaf, 29, true, tree);
  }

  private rock(x: number, z: number, size: number) {
    const group = new THREE.Group();
    const rock = new THREE.Mesh(rockGeometry, this.material(palette.stone));
    rock.scale.set(size * 0.62, size * 0.42, size * 0.53);
    rock.rotation.set(this.random() * 0.8, this.random() * Math.PI * 2, 0.25);
    rock.castShadow = true;
    rock.receiveShadow = true;
    group.add(rock);
    this.piece(x, this.terrain.heightAt(x, z) + size * 0.3, z, new THREE.Vector3(size, size * 0.66, size * 0.84), palette.stone, 49, true, group);
  }

  private populate() {
    this.targetWall = this.building(0, -20, 3.8, palette.sand);
    this.building(15, -26, 4.3, palette.brick);
    this.targetTower = this.tower(-14, -25);
    this.targetHeight = this.terrain.heightAt(this.craterTarget.x, this.craterTarget.z);
    this.building(-25, 16, 3.6, palette.tower);
    for (const [x, z, size] of [[-6, -15, 2.1], [8, -17, 1.6], [-23, -9, 2.9], [26, 3, 2], [-43, -40, 2.7]]) {
      this.rock(x, z, size);
    }
    for (let index = 0; index < 36; index++) {
      const angle = this.random() * Math.PI * 2;
      const radius = 31 + this.random() * 49;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      if (this.terrain.heightAt(x, z) < 12) this.tree(x, z, 2.8 + this.random() * 2.2);
    }
    for (let index = 0; index < 22; index++) {
      const x = (this.random() - 0.5) * 146;
      const z = (this.random() - 0.5) * 146;
      if (Math.hypot(x, z) > 26) this.rock(x, z, 0.7 + this.random() * 2.3);
    }
  }

  trialProgress() {
    const removed = (id: string) => {
      const piece = this.pieces.get(id);
      return !piece || piece.detachedAt !== undefined;
    };
    return [
      removed(this.targetWall),
      removed(this.targetTower),
      this.targetHeight - this.terrain.heightAt(this.craterTarget.x, this.craterTarget.z) >= 0.38,
    ];
  }

  private addRubble(piece: Piece, now: number, origin: THREE.Vector3) {
    for (let index = 0; index < 5; index++) {
      const size = new THREE.Vector3(
        Math.min(piece.size.x, 1.3) * (0.3 + this.random() * 0.35),
        Math.min(piece.size.y, 1.4) * (0.3 + this.random() * 0.35),
        Math.min(piece.size.z, 1.3) * (0.3 + this.random() * 0.35),
      );
      const mesh = this.box(size, piece.color);
      mesh.position.copy(piece.object.position).add(new THREE.Vector3(this.random() - 0.5, this.random() * 0.55, this.random() - 0.5));
      this.container.add(mesh);
      const { x, y, z } = mesh.position;
      const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z));
      this.world.createCollider(RAPIER.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2).setFriction(0.85), body);
      body.setLinvel({ x: (x - origin.x) * 1.2 + (this.random() - 0.5) * 4, y: 2 + this.random() * 3, z: (z - origin.z) * 1.2 + (this.random() - 0.5) * 4 }, true);
      body.setAngvel({ x: this.random() * 5, y: this.random() * 4, z: this.random() * 4 }, true);
      this.rubble.push({ mesh, body, expires: now + 6500 });
      if (this.rubble.length > 75) this.removeRubble(0);
    }
  }

  private removeRubble(index: number) {
    const [rubble] = this.rubble.splice(index, 1);
    this.world.removeRigidBody(rubble.body);
    rubble.mesh.removeFromParent();
  }

  private removePiece(piece: Piece) {
    this.pieces.delete(piece.id);
    this.activePieces.delete(piece);
    this.world.removeRigidBody(piece.body);
    piece.object.removeFromParent();
  }

  private detach(piece: Piece, now: number, origin: THREE.Vector3) {
    piece.detachedAt = now;
    piece.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    piece.body.setLinvel({ x: (piece.object.position.x - origin.x) * 0.45, y: 0.5, z: (piece.object.position.z - origin.z) * 0.45 }, true);
    piece.body.setAngvel({ x: 0.4, y: 0.2, z: 0.45 }, true);
    this.activePieces.add(piece);
    this.destroyed++;
  }

  impact(point: THREE.Vector3, radius: number, damage: number, craterDepth: number, now: number) {
    const piecesChanged = this.damagePieces(point, radius, damage, now);
    const groundChanged = this.sculpt(point, Math.max(this.terrain.step * 1.25, radius * 0.88), radius * 0.55, craterDepth);
    if (piecesChanged || groundChanged) this.dropUnsupported(point, now);
  }

  cut(point: THREE.Vector3, axis: THREE.Vector3, halfLength: number, width: number, damage: number, depth: number, now: number) {
    const segment = { axis, halfLength };
    const piecesChanged = this.damagePieces(point, width, damage, now, segment);
    const groundChanged = this.sculpt(point, Math.max(this.terrain.step, width), 0.8, depth, segment);
    if (piecesChanged || groundChanged) this.dropUnsupported(point, now);
  }

  private damagePieces(point: THREE.Vector3, radius: number, damage: number, now: number, segment?: Segment) {
    let changed = false;
    const radiusSq = radius * radius;
    const sample = new THREE.Vector3();
    for (const piece of this.pieces.values()) {
      const half = piece.size;
      const position = piece.object.position;
      if (segment) {
        const distance = sample.subVectors(position, point).dot(segment.axis);
        sample.copy(point).addScaledVector(segment.axis, THREE.MathUtils.clamp(distance, -segment.halfLength, segment.halfLength));
      } else sample.copy(point);
      const dx = Math.max(0, Math.abs(sample.x - position.x) - half.x / 2);
      const dy = Math.max(0, Math.abs(sample.y - position.y) - half.y / 2);
      const dz = Math.max(0, Math.abs(sample.z - position.z) - half.z / 2);
      const distanceSq = dx * dx + dy * dy + dz * dz;
      if (distanceSq > radiusSq) continue;
      piece.hp -= damage * (1 - Math.sqrt(distanceSq) / radius * 0.68);
      if (piece.hp > 0) continue;
      this.addRubble(piece, now, point);
      if (piece.detachedAt === undefined) this.destroyed++;
      this.removePiece(piece);
      changed = true;
    }
    return changed;
  }

  private sculpt(point: THREE.Vector3, radius: number, verticalReach: number, depth: number, segment?: Segment) {
    if (point.y - this.terrain.heightAt(point.x, point.z) >= verticalReach) return false;
    const count = segment ? 5 : 1;
    let changed = false;
    for (let index = 0; index < count; index++) {
      const offset = segment ? (index / (count - 1) * 2 - 1) * segment.halfLength : 0;
      const x = point.x + (segment?.axis.x ?? 0) * offset;
      const z = point.z + (segment?.axis.z ?? 0) * offset;
      const carved = this.terrain.crater(x, z, radius, depth);
      changed ||= carved;
    }
    if (!changed) return false;
    this.craters++;
    const reach = radius + (segment?.halfLength ?? 0);
    for (const tile of this.tiles) {
      const minX = this.terrain.coordinate(tile.column);
      const minZ = this.terrain.coordinate(tile.row);
      const size = cellsPerTile * this.terrain.step;
      if (point.x + reach < minX || point.x - reach > minX + size ||
          point.z + reach < minZ || point.z - reach > minZ + size) continue;
      this.refreshTile(tile);
    }
    for (const piece of this.pieces.values()) {
      if (piece.anchored && piece.detachedAt === undefined &&
          piece.base - this.terrain.heightAt(piece.object.position.x, piece.object.position.z) > 0.65) {
        piece.anchored = false;
      }
    }
    return true;
  }

  private dropUnsupported(point: THREE.Vector3, now: number) {
    const standing = [...this.pieces.values()].filter((piece) => piece.detachedAt === undefined);
    for (const id of findUnsupported(standing)) this.detach(this.pieces.get(id)!, now, point);
  }

  tick(now: number) {
    let changed = false;
    for (const piece of this.activePieces) {
      changed ||= !piece.body.isSleeping();
      piece.object.position.copy(piece.body.translation());
      piece.object.quaternion.copy(piece.body.rotation());
    }
    for (let index = this.rubble.length - 1; index >= 0; index--) {
      const item = this.rubble[index];
      if (now > item.expires) {
        this.removeRubble(index);
        changed = true;
      } else {
        changed ||= !item.body.isSleeping();
        item.mesh.position.copy(item.body.translation());
        item.mesh.quaternion.copy(item.body.rotation());
      }
    }
    return changed;
  }

  raycast(origin: THREE.Vector3, direction: THREE.Vector3, distance: number, exclude: RAPIER.Collider) {
    return this.world.castRay(new RAPIER.Ray(origin, direction), distance, true, undefined, undefined, exclude);
  }

  reset() {
    for (const piece of this.pieces.values()) this.removePiece(piece);
    while (this.rubble.length > 0) this.removeRubble(this.rubble.length - 1);
    this.destroyed = 0;
    this.craters = 0;
    this.seed = 318;
    this.serial = 0;
    this.terrain.reset();
    for (const tile of this.tiles) this.refreshTile(tile);
    this.populate();
  }
}
