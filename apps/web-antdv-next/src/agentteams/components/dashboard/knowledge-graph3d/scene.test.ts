import type { ForceGraph3DInstance } from '3d-force-graph';

import type { G3DPalette } from './palette';

import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { configureGraphScene } from './scene';

const light: G3DPalette = {
  surface: '#ffffff',
  label: '#292522',
  labelBackground: '#fffdfb',
  labelBorder: '#ffc58f',
  root: '#ff7f16',
  active: '#d9650b',
  muted: '#c7bfb8',
  isDark: false,
};
const dark: G3DPalette = { ...light, isDark: true, surface: '#141414' };

function createGraph(forces = true) {
  const camera = new THREE.PerspectiveCamera();
  const scene = new THREE.Scene();
  const renderer = { toneMappingExposure: 1 };
  const controls = {
    addEventListener: vi.fn(),
    autoRotate: false,
    maxDistance: 0,
    minDistance: 0,
    target: { x: 0, y: 0, z: 0 },
  };
  const charge = { strength: vi.fn() };
  const link = { distance: vi.fn(), strength: vi.fn() };
  const graph = {
    camera: () => camera,
    controls: () => controls,
    d3Force: (name: string) =>
      forces ? (name === 'charge' ? charge : link) : undefined,
    renderer: () => renderer,
    scene: () => scene,
  };
  return {
    camera,
    charge,
    controls,
    graph: graph as unknown as ForceGraph3DInstance,
    link,
    renderer,
    scene,
  };
}

describe('configureGraphScene', () => {
  it('相机取官方原值，zoom 上下限取初值，并把拾取球联动挂到 controls change', () => {
    const { camera, controls, graph } = createGraph();
    const spy = vi.spyOn(camera, 'updateProjectionMatrix');
    const updatePickScales = vi.fn();
    configureGraphScene(graph, light, updatePickScales);
    expect(camera.fov).toBe(44);
    expect(camera.near).toBe(0.1);
    expect(camera.far).toBe(3600 * 1.6);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(controls.minDistance).toBe(78);
    expect(controls.maxDistance).toBe(3600);
    expect(controls.addEventListener).toHaveBeenCalledTimes(1);
    expect(controls.addEventListener).toHaveBeenCalledWith(
      'change',
      updatePickScales,
    );
  });

  it('浅色：雾密度 0.0016、四灯强度与曝光取浅色档', () => {
    const { graph, renderer, scene } = createGraph();
    configureGraphScene(graph, light, vi.fn());
    const fog = scene.fog as THREE.FogExp2;
    expect(fog).toBeInstanceOf(THREE.FogExp2);
    expect(fog.density).toBe(0.0016);
    expect(fog.color.getHexString()).toBe('ffffff');

    const lights = scene.children as THREE.Light[];
    expect(lights).toHaveLength(4);
    expect(lights[0]).toBeInstanceOf(THREE.AmbientLight);
    expect(lights[1]).toBeInstanceOf(THREE.HemisphereLight);
    expect(lights[2]).toBeInstanceOf(THREE.DirectionalLight);
    expect(lights[3]).toBeInstanceOf(THREE.DirectionalLight);
    expect(lights.map((l) => l.intensity)).toEqual([1.25, 1.05, 2.3, 0.82]);
    expect(lights[2]?.position.toArray()).toEqual([110, 150, 190]);
    expect(lights[3]?.position.toArray()).toEqual([-120, -55, -90]);
    expect(
      (lights[1] as THREE.HemisphereLight).groundColor.getHexString(),
    ).toBe('8899bb');
    expect(renderer.toneMappingExposure).toBe(0.98);
  });

  it('深色：雾密度 0.00085、四灯强度与曝光取深色档', () => {
    const { graph, renderer, scene } = createGraph();
    configureGraphScene(graph, dark, vi.fn());
    const fog = scene.fog as THREE.FogExp2;
    expect(fog.density).toBe(0.00085);
    expect(fog.color.getHexString()).toBe('141414');
    expect((scene.children as THREE.Light[]).map((l) => l.intensity)).toEqual([
      1.45, 1.22, 2.7, 1.08,
    ]);
    expect(renderer.toneMappingExposure).toBe(1.1);
  });

  it('物理力：charge -50、link 距离 38 / 强度 0.52；力不存在时不报错', () => {
    const { charge, graph, link } = createGraph();
    configureGraphScene(graph, light, vi.fn());
    expect(charge.strength).toHaveBeenCalledWith(-50);
    expect(link.distance).toHaveBeenCalledWith(38);
    expect(link.strength).toHaveBeenCalledWith(0.52);

    const bare = createGraph(false);
    expect(() => configureGraphScene(bare.graph, light, vi.fn())).not.toThrow();
  });
});
