import type { NodeBuildState } from './node-visual';
import type { G3DPalette } from './palette';
import type { G3DNodeInput } from './types';

import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { PICK_RADIUS_MIN } from './camera';
import { buildNodeVisual } from './node-visual';

// 真 SpriteText 要 canvas 2D 上下文（jsdom 没有）：换成只记录入参的替身。
vi.mock('three-spritetext', async () => {
  const three = await import('three');
  class FakeSpriteText extends three.Object3D {
    backgroundColor: string | undefined;
    borderColor: string | undefined;
    borderRadius: number | undefined;
    borderWidth: number | undefined;
    color: string;
    fontFace: string | undefined;
    fontSize: number | undefined;
    fontWeight: string | undefined;
    readonly isFakeLabel = true;
    padding: number[] | undefined;
    text: string;
    textHeight: number;
    constructor(text: string, textHeight: number, color: string) {
      super();
      this.text = text;
      this.textHeight = textHeight;
      this.color = color;
    }
  }
  return { default: FakeSpriteText };
});

interface FakeLabel extends THREE.Object3D {
  backgroundColor: string;
  borderColor: string;
  borderRadius: number;
  borderWidth: number;
  color: string;
  fontFace: string;
  fontSize: number;
  fontWeight: string;
  isFakeLabel: true;
  padding: number[];
  text: string;
  textHeight: number;
}

const palette: G3DPalette = {
  surface: '#ffffff',
  label: '#292522',
  labelBackground: '#fffdfb',
  labelBorder: '#ffc58f',
  root: '#ff7f16',
  active: '#d9650b',
  muted: '#c7bfb8',
  isDark: false,
};

function createState(over: Partial<NodeBuildState> = {}): NodeBuildState {
  return {
    palette,
    colorFor: () => '#3366cc',
    isRoot: () => false,
    isDirect: () => false,
    degree: new Map(),
    nodeCount: 10,
    labelSet: new Set(),
    ...over,
  };
}

const node = (over: Partial<G3DNodeInput> = {}): G3DNodeInput => ({
  id: 'n1',
  name: 'notes.md',
  ...over,
});

function labelOf(obj: THREE.Group): FakeLabel | undefined {
  return obj.children.find(
    (c) => (c as Partial<FakeLabel>).isFakeLabel === true,
  ) as FakeLabel | undefined;
}

function sphereParams(mesh: THREE.Object3D | undefined) {
  return ((mesh as THREE.Mesh).geometry as THREE.SphereGeometry).parameters;
}

describe('buildNodeVisual', () => {
  it('普通节点：核心球 + 拾取球 + 隐藏的轨道环与光晕，无标签', () => {
    const { obj, visual } = buildNodeVisual(node(), createState());
    expect(obj).toBeInstanceOf(THREE.Group);
    expect(obj.children).toHaveLength(4);

    expect(sphereParams(obj.children[0])).toMatchObject({
      radius: 2.7,
      widthSegments: 24,
      heightSegments: 18,
    });
    expect(visual.coreMat.color.getHexString()).toBe('3366cc');
    expect(visual.coreMat.emissive.getHexString()).toBe('3366cc');
    expect(visual.coreMat.emissiveIntensity).toBe(0.03);
    expect(visual.coreMat.metalness).toBe(0.035);
    expect(visual.coreMat.roughness).toBe(0.58);
    expect(visual.coreMat.opacity).toBe(1);
    expect(visual.coreMat.transparent).toBe(false);
    expect(visual.coreMat.wireframe).toBe(false);

    expect(visual.orbit.visible).toBe(false);
    expect(visual.orbitMat.opacity).toBe(0);
    expect(visual.orbitMat.color.getHexString()).toBe('ff7f16');
    expect(visual.glow.visible).toBe(false);
    expect(visual.glowMat.opacity).toBe(0);
    expect(visual.glowMat.side).toBe(THREE.BackSide);
    expect(visual.glowMat.color.getHexString()).toBe('d9650b');

    expect(visual).toMatchObject({
      baseColor: '#3366cc',
      isDirect: false,
      isRoot: false,
      isVirtual: false,
    });
  });

  it('拾取球：单位球、不渲染、初始半径取下限，并带节点 id 供点击层反查', () => {
    const { obj, visual } = buildNodeVisual(node({ id: 'abc' }), createState());
    expect(obj.children[1]).toBe(visual.pick);
    expect(sphereParams(visual.pick)).toMatchObject({
      radius: 1,
      widthSegments: 10,
      heightSegments: 7,
    });
    expect((visual.pick.material as THREE.Material).visible).toBe(false);
    expect(visual.pick.scale.toArray()).toEqual([
      PICK_RADIUS_MIN,
      PICK_RADIUS_MIN,
      PICK_RADIUS_MIN,
    ]);
    expect(visual.pick.userData.nodeId).toBe('abc');
  });

  it('root：半径 4.8、轨道环可见、材质参数取 root 档', () => {
    const { obj, visual } = buildNodeVisual(
      node(),
      createState({ isRoot: () => true }),
    );
    expect(sphereParams(obj.children[0]).radius).toBe(4.8);
    expect(visual.coreMat.emissiveIntensity).toBe(0.14);
    expect(visual.coreMat.metalness).toBe(0.08);
    expect(visual.coreMat.roughness).toBe(0.38);
    expect(visual.orbit.visible).toBe(true);
    expect(visual.orbitMat.opacity).toBe(0.42);
    const torus = (visual.orbit.geometry as THREE.TorusGeometry).parameters;
    expect(torus.radius).toBeCloseTo(4.8 * 1.43, 10);
    expect(torus.tube).toBeCloseTo(4.8 * 0.035, 10);
    expect(sphereParams(visual.glow).radius).toBeCloseTo(4.8 * 1.28, 10);
    expect(visual.isRoot).toBe(true);
  });

  it('direct：半径 3.55、材质参数取 direct 档', () => {
    const { obj, visual } = buildNodeVisual(
      node(),
      createState({ isDirect: () => true }),
    );
    expect(sphereParams(obj.children[0]).radius).toBe(3.55);
    expect(visual.coreMat.emissiveIntensity).toBe(0.07);
    expect(visual.coreMat.metalness).toBe(0.08);
    expect(visual.coreMat.roughness).toBe(0.46);
    expect(visual.orbit.visible).toBe(false);
    expect(visual.isDirect).toBe(true);
  });

  it('virtual：半透明线框；virtual 的 root 不用线框', () => {
    const plain = buildNodeVisual(node({ virtual: true }), createState());
    expect(plain.visual.coreMat.opacity).toBe(0.74);
    expect(plain.visual.coreMat.transparent).toBe(true);
    expect(plain.visual.coreMat.wireframe).toBe(true);
    expect(plain.visual.isVirtual).toBe(true);

    const root = buildNodeVisual(
      node({ virtual: true }),
      createState({ isRoot: () => true }),
    );
    expect(root.visual.coreMat.wireframe).toBe(false);
    expect(root.visual.coreMat.transparent).toBe(true);
  });

  it('半径随度数增长；节点数超过 220 时降低球面分段', () => {
    const { obj } = buildNodeVisual(
      node(),
      createState({ degree: new Map([['n1', 4]]), nodeCount: 221 }),
    );
    expect(sphereParams(obj.children[0])).toMatchObject({
      widthSegments: 14,
      heightSegments: 10,
    });
    expect(sphereParams(obj.children[0]).radius).toBeCloseTo(3.18, 10);
  });

  it('在标签集合里的节点挂标签，位置在球下方', () => {
    const { obj } = buildNodeVisual(
      node(),
      createState({ labelSet: new Set(['n1']) }),
    );
    expect(obj.children).toHaveLength(5);
    const label = labelOf(obj);
    expect(label).toMatchObject({
      text: 'notes.md',
      textHeight: 3.7,
      color: '#292522',
      backgroundColor: 'transparent',
      borderColor: '#ffc58f',
      borderRadius: 1.1,
      borderWidth: 0,
      fontFace: 'Geist, Inter, ui-sans-serif, system-ui, sans-serif',
      fontSize: 76,
      fontWeight: '560',
      padding: [0.32, 0.1],
      renderOrder: 4,
    });
    expect(label?.position.toArray()).toEqual([0, -(2.7 + 3.6), 0]);
  });

  it('root 标签：更大、带底色与边框', () => {
    const { obj } = buildNodeVisual(
      node(),
      createState({ isRoot: () => true, labelSet: new Set(['n1']) }),
    );
    expect(labelOf(obj)).toMatchObject({
      textHeight: 4.3,
      backgroundColor: '#fffdfb',
      borderWidth: 0.14,
      fontWeight: '650',
      padding: [1.05, 0.68],
    });
  });

  it('标签超过 22 字截到 21 字加省略号，正好 22 字不截', () => {
    const exact = 'a'.repeat(22);
    const long = 'b'.repeat(23);
    const state = createState({ labelSet: new Set(['n1']) });
    expect(
      labelOf(buildNodeVisual(node({ name: exact }), state).obj)?.text,
    ).toBe(exact);
    expect(
      labelOf(buildNodeVisual(node({ name: long }), state).obj)?.text,
    ).toBe(`${'b'.repeat(21)}…`);
  });
});
