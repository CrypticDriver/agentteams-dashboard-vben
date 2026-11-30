import type { ForceGraph3DInstance } from '3d-force-graph';

import type { G3DNodeInput } from './types';

import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import {
  applyGraphZoomLimits,
  fitGraphModel,
  GRAPH_ZOOM_MAX_DISTANCE_CEILING,
  GRAPH_ZOOM_MIN_DISTANCE_FLOOR,
  nodeRadius,
  PICK_RADIUS_COEF,
  PICK_RADIUS_MAX,
  PICK_RADIUS_MIN,
} from './camera';

interface Coords {
  x: number;
  y: number;
  z: number;
}

/** 只实现 camera.ts 用到的那几个引擎方法。 */
function createGraph(initialPos?: Coords) {
  const cameraPos = initialPos ?? { x: 0, y: 0, z: 100 };
  const camera = new THREE.PerspectiveCamera(44, 1, 0.1, 100);
  const controls = { maxDistance: 0, minDistance: 0 };
  const moves: Array<{ duration?: number; lookAt?: Coords; pos: Coords }> = [];
  const zoomToFit = vi.fn();
  const graph = {
    camera: () => camera,
    cameraPosition: (pos?: Coords, lookAt?: Coords, duration?: number) => {
      if (!pos) return cameraPos;
      moves.push({ duration, lookAt, pos });
      return graph;
    },
    controls: () => controls,
    zoomToFit,
  };
  return {
    camera,
    controls,
    graph: graph as unknown as ForceGraph3DInstance,
    moves,
    zoomToFit,
  };
}

const node = (
  id: string,
  x?: number,
  y?: number,
  z?: number,
): G3DNodeInput => ({
  id,
  name: id,
  x,
  y,
  z,
});

describe('nodeRadius', () => {
  it('root / direct / virtual 取固定半径，优先级依次降低', () => {
    const n = node('a');
    expect(nodeRadius(n, true, true, 99)).toBe(4.8);
    expect(nodeRadius(n, false, true, 99)).toBe(3.55);
    expect(nodeRadius({ ...n, virtual: true }, false, false, 99)).toBe(2.55);
  });

  it('普通节点按度数开方增长，封顶 3.35', () => {
    const n = node('a');
    expect(nodeRadius(n, false, false, 0)).toBe(2.7);
    expect(nodeRadius(n, false, false, 4)).toBeCloseTo(3.18, 10);
    expect(nodeRadius(n, false, false, 100)).toBe(3.35);
  });
});

describe('拾取球常量', () => {
  it('与原版一致', () => {
    expect(PICK_RADIUS_COEF).toBe(0.055);
    expect(PICK_RADIUS_MIN).toBe(12);
    expect(PICK_RADIUS_MAX).toBe(34);
    expect(GRAPH_ZOOM_MIN_DISTANCE_FLOOR).toBe(78);
    expect(GRAPH_ZOOM_MAX_DISTANCE_CEILING).toBe(3600);
  });
});

describe('applyGraphZoomLimits', () => {
  it('小图：近景取下限 78，远景取下限 420，far 平面被推到 maxDistance×1.6', () => {
    const { camera, controls, graph } = createGraph();
    const spy = vi.spyOn(camera, 'updateProjectionMatrix');
    applyGraphZoomLimits(graph, 100);
    expect(controls.minDistance).toBe(78);
    expect(controls.maxDistance).toBe(420);
    expect(camera.far).toBeCloseTo(672, 10);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('中图：近景 = fit×0.72，远景 = fit×1.8', () => {
    const { controls, graph } = createGraph();
    applyGraphZoomLimits(graph, 300);
    expect(controls.minDistance).toBeCloseTo(216, 10);
    expect(controls.maxDistance).toBeCloseTo(540, 10);
  });

  it('大图：近景封顶 240，远景封顶 3600', () => {
    const { controls, graph } = createGraph();
    applyGraphZoomLimits(graph, 2500);
    expect(controls.minDistance).toBe(240);
    expect(controls.maxDistance).toBe(3600);
  });

  it('fit 距离超过上限时远景跟随 fit 距离', () => {
    const { controls, graph } = createGraph();
    applyGraphZoomLimits(graph, 5000);
    expect(controls.maxDistance).toBe(5000);
  });

  it('far 平面已够远时不动相机', () => {
    const { camera, graph } = createGraph();
    camera.far = 10_000;
    const spy = vi.spyOn(camera, 'updateProjectionMatrix');
    applyGraphZoomLimits(graph, 100);
    expect(camera.far).toBe(10_000);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('fitGraphModel', () => {
  it('有坐标的节点不足 2 个：清空 fit 中心并退回 zoomToFit', () => {
    const { controls, graph, moves, zoomToFit } = createGraph();
    const target = { current: { x: 1, y: 2, z: 3 } as Coords | null };
    fitGraphModel(graph, [node('a', 0, 0, 0), node('b')], 220, target);
    expect(target.current).toBeNull();
    expect(zoomToFit).toHaveBeenCalledWith(220, 64);
    expect(moves).toHaveLength(0);
    // 节点总数 ≥2 时不改 zoom 上下限
    expect(controls.minDistance).toBe(0);
  });

  it('节点总数不足 2 个：按下限距离收紧 zoom 再 zoomToFit', () => {
    const { controls, graph, zoomToFit } = createGraph();
    fitGraphModel(graph, [node('a', 0, 0, 0)], 0);
    expect(controls.minDistance).toBeCloseTo(78, 10);
    expect(controls.maxDistance).toBe(420);
    expect(zoomToFit).toHaveBeenCalledWith(0, 64);
  });

  it('NaN / Infinity 坐标不算已定位', () => {
    const { graph, moves, zoomToFit } = createGraph();
    fitGraphModel(
      graph,
      [node('a', 0, 0, 0), node('b', Number.NaN, 0, 0), node('c', 1, 1)],
      0,
    );
    expect(zoomToFit).toHaveBeenCalledTimes(1);
    expect(moves).toHaveLength(0);
  });

  it('沿当前视线方向把相机移到 fit 距离并看向包围盒中心', () => {
    const { camera, controls, graph, moves } = createGraph({
      x: 0,
      y: 0,
      z: 500,
    });
    const target = { current: null as Coords | null };
    const nodes = [node('a', -100, 0, 0), node('b', 100, 40, 0)];
    fitGraphModel(graph, nodes, 480, target);

    expect(target.current).toEqual({ x: 0, y: 20, z: 0 });
    const viewRadius = Math.hypot(100, 20, 0);
    const distance =
      (viewRadius / Math.tan((camera.fov * Math.PI) / 360)) * 0.92;
    expect(moves).toHaveLength(1);
    const move = moves[0];
    expect(move?.duration).toBe(480);
    expect(move?.lookAt).toEqual({ x: 0, y: 20, z: 0 });
    // 相机→中心的距离等于 fit 距离，方向与原视线一致
    const offset = { x: 0, y: -20, z: 500 };
    const len = Math.hypot(offset.x, offset.y, offset.z);
    expect(move?.pos.x).toBeCloseTo(0, 8);
    expect(move?.pos.y).toBeCloseTo(20 + (offset.y / len) * distance, 8);
    expect(move?.pos.z).toBeCloseTo((offset.z / len) * distance, 8);
    expect(controls.minDistance).toBeCloseTo(
      Math.max(78, Math.min(distance * 0.72, 240)),
      8,
    );
  });

  it('视角半径下限 30；相机与中心重合时偏移长度按 1 处理', () => {
    const { camera, graph, moves } = createGraph({ x: 5, y: 5, z: 5 });
    fitGraphModel(graph, [node('a', 4, 5, 5), node('b', 6, 5, 5)], 0);
    const distance = (30 / Math.tan((camera.fov * Math.PI) / 360)) * 0.92;
    expect(distance).toBeGreaterThan(30);
    // 偏移为 0 → 相机落在中心上（原版同款：不除以 0）
    expect(moves[0]?.pos).toEqual({ x: 5, y: 5, z: 5 });
    expect(moves[0]?.lookAt).toEqual({ x: 5, y: 5, z: 5 });
  });

  it('不传 targetRef 也能 fit', () => {
    const { graph, moves } = createGraph();
    fitGraphModel(graph, [node('a', 0, 0, 0), node('b', 10, 0, 0)], 650);
    expect(moves[0]?.duration).toBe(650);
  });
});
