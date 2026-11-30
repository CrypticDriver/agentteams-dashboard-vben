import type { G3DNodeInput, NodeVisual } from './types';

import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { attachSelfClickLayer } from './click-layer';

/** 200×200 的容器，相机在 z=100 正对原点；节点 a 的拾取球在原点（半径 12），
 * 节点 b 的在右侧 x=60。屏幕中心 (100,100) 命中 a。 */
function setup() {
  const el = document.createElement('div');
  document.body.append(el);
  el.getBoundingClientRect = () =>
    ({ height: 200, left: 0, top: 0, width: 200 }) as DOMRect;

  const camera = new THREE.PerspectiveCamera(44, 1, 0.1, 1000);
  camera.position.set(0, 0, 100);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();

  const makePick = (id: string, x: number): NodeVisual => {
    const pick = new THREE.Mesh(
      new THREE.SphereGeometry(1, 10, 7),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    pick.scale.setScalar(12);
    pick.position.set(x, 0, 0);
    pick.userData.nodeId = id;
    pick.updateMatrixWorld();
    return { pick } as NodeVisual;
  };

  const nodes: G3DNodeInput[] = [
    { id: 'a', name: 'A' },
    { id: 'b', name: 'B' },
  ];
  const refs = {
    graphDataRef: { current: { nodes } },
    graphRef: {
      current: { camera: () => camera } as null | { camera?: () => unknown },
    },
    libClickRef: { current: { id: '', t: -10_000 } },
    nodeVisualsRef: {
      current: new Map<string, NodeVisual>([
        ['a', makePick('a', 0)],
        ['b', makePick('b', 60)],
      ]),
    },
  };
  const onActivate = vi.fn();
  const detach = attachSelfClickLayer(el, refs, onActivate);
  return { detach, el, nodes, onActivate, refs };
}

function pointer(
  el: HTMLElement,
  type: 'pointerdown' | 'pointerup',
  x: number,
  y: number,
  init: { button?: number; pointerId?: number } = {},
): void {
  const event = new MouseEvent(type, {
    bubbles: true,
    button: init.button ?? 0,
    clientX: x,
    clientY: y,
  });
  Object.defineProperty(event, 'pointerId', { value: init.pointerId ?? 1 });
  el.dispatchEvent(event);
}

let now = 0;

beforeEach(() => {
  now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('attachSelfClickLayer', () => {
  it('原地点击命中拾取球 → 激活对应节点', () => {
    const { el, nodes, onActivate } = setup();
    pointer(el, 'pointerdown', 100, 100);
    now += 80;
    pointer(el, 'pointerup', 100, 100);
    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(onActivate).toHaveBeenCalledWith(nodes[0]);
  });

  it('5px 以内的手抖仍算点击', () => {
    const { el, onActivate } = setup();
    pointer(el, 'pointerdown', 100, 100);
    pointer(el, 'pointerup', 103, 104);
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it('位移超过 5px 视为拖拽，不激活', () => {
    const { el, onActivate } = setup();
    pointer(el, 'pointerdown', 100, 100);
    pointer(el, 'pointerup', 104, 104);
    expect(onActivate).not.toHaveBeenCalled();
  });

  it('按住超过 500ms 视为长按，不激活', () => {
    const { el, onActivate } = setup();
    pointer(el, 'pointerdown', 100, 100);
    now += 501;
    pointer(el, 'pointerup', 100, 100);
    expect(onActivate).not.toHaveBeenCalled();
  });

  it('库刚派发过点击（200ms 内）则跳过，避免重复激活', () => {
    const { el, onActivate, refs } = setup();
    pointer(el, 'pointerdown', 100, 100);
    now += 50;
    refs.libClickRef.current = { id: 'a', t: now - 10 };
    pointer(el, 'pointerup', 100, 100);
    expect(onActivate).not.toHaveBeenCalled();

    // 超出去重窗口后恢复补位
    now += 500;
    pointer(el, 'pointerdown', 100, 100);
    pointer(el, 'pointerup', 100, 100);
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it('非左键按下不记录；pointerId 对不上的抬起被忽略', () => {
    const { el, onActivate } = setup();
    pointer(el, 'pointerdown', 100, 100, { button: 2 });
    pointer(el, 'pointerup', 100, 100, { button: 2 });
    expect(onActivate).not.toHaveBeenCalled();

    pointer(el, 'pointerdown', 100, 100, { pointerId: 1 });
    pointer(el, 'pointerup', 100, 100, { pointerId: 2 });
    expect(onActivate).not.toHaveBeenCalled();
    // 原按压仍在，等到同一指针抬起才结算
    pointer(el, 'pointerup', 100, 100, { pointerId: 1 });
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it('没有按下记录的抬起被忽略；一次按下只结算一次', () => {
    const { el, onActivate } = setup();
    pointer(el, 'pointerup', 100, 100);
    expect(onActivate).not.toHaveBeenCalled();
    pointer(el, 'pointerdown', 100, 100);
    pointer(el, 'pointerup', 100, 100);
    pointer(el, 'pointerup', 100, 100);
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it('点在空白处不激活；点到另一个拾取球激活另一个节点', () => {
    const { el, nodes, onActivate } = setup();
    pointer(el, 'pointerdown', 10, 10);
    pointer(el, 'pointerup', 10, 10);
    expect(onActivate).not.toHaveBeenCalled();

    // x=60 的世界坐标投到屏幕：ndc = 60 / (100·tan(22°))
    const ndcX = 60 / (100 * Math.tan((22 * Math.PI) / 180));
    const screenX = ((ndcX + 1) / 2) * 200;
    pointer(el, 'pointerdown', screenX, 100);
    pointer(el, 'pointerup', screenX, 100);
    expect(onActivate).toHaveBeenCalledWith(nodes[1]);
  });

  it('图实例或相机不可用时不激活', () => {
    const { el, onActivate, refs } = setup();
    refs.graphRef.current = null;
    pointer(el, 'pointerdown', 100, 100);
    pointer(el, 'pointerup', 100, 100);
    refs.graphRef.current = {};
    pointer(el, 'pointerdown', 100, 100);
    pointer(el, 'pointerup', 100, 100);
    expect(onActivate).not.toHaveBeenCalled();
  });

  it('命中的 id 在当前数据里查不到时不激活', () => {
    const { el, onActivate, refs } = setup();
    refs.graphDataRef.current = { nodes: [{ id: 'b', name: 'B' }] };
    pointer(el, 'pointerdown', 100, 100);
    pointer(el, 'pointerup', 100, 100);
    expect(onActivate).not.toHaveBeenCalled();
  });

  it('清理函数移除两个监听', () => {
    const { detach, el, onActivate } = setup();
    detach();
    pointer(el, 'pointerdown', 100, 100);
    pointer(el, 'pointerup', 100, 100);
    expect(onActivate).not.toHaveBeenCalled();
  });
});
