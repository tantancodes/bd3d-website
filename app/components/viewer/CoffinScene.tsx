'use client';
import { memo, useEffect, useMemo, useRef, type RefObject } from 'react';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { ContactShadows, Html, OrbitControls } from '@react-three/drei';
import { Box3, Raycaster, Sphere, Vector2, Vector3, type Group, type Mesh } from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type { CoffinData, Region } from '@/lib/data/schema';
import { prepareDisplayModel } from '@/lib/scene/orientation';
import { findRegionAt, findRegionNear, regionCentroid } from '@/lib/scene/regions';
import { drapeSegment, type SurfacePoint } from '@/lib/scene/surface';
import type { SurfaceApi } from '../exhibit/useSurfaceEditor';
import EditorLayer, { surfaceHit, type EditorView } from './EditorLayer';
import { MAX_DISTANCE, MIN_DISTANCE, type CameraCommand } from '@/lib/scene/camera';
import type { LightingMode } from '@/lib/scene/lighting';
import RegionOverlay, { type RegionStates } from './RegionOverlay';
import StageLighting from './StageLighting';
import { useCameraFlight } from './useCameraFlight';

export type SceneProps = {
  data: CoffinData;
  /** Regions that respond to hover and click (filtered by the reading panel). */
  pickable: Region[];
  /** Regions to outline: pickable ones plus any highlighted elsewhere. */
  outlined: Region[];
  states: RegionStates;
  showRegions: boolean;
  /** Text shown next to the hovered region. */
  labelFor: (regionId: string) => string | undefined;
  focusSerial: number;
  command: CameraCommand;
  reduced: boolean;
  lighting: LightingMode;
  /** Anisotropic filtering requested for new textures (applied by the loader). */
  anisotropy: number;
  shadows: boolean;
  onSelect: (regionId: string) => void;
  onHover: (regionId: string | null) => void;
  /** Editor mode: clicks place surface points instead of selecting regions. */
  editor: EditorView | null;
  onSurfacePick: (pick: SurfacePoint, nearFirst: boolean) => void;
  /** Filled by the scene with surface operations once the model is displayed. */
  surfaceApiRef: RefObject<SurfaceApi | null>;
};

/** Screen distance (px) within which a click on the first point closes a region. */
const CLOSE_RADIUS = 14;

/** Pointer travel (px) beyond which a click is treated as the end of a drag. */
const CLICK_TOLERANCE = 5;

function CoffinScene({
  object,
  version,
  data,
  pickable,
  outlined,
  states,
  showRegions,
  labelFor,
  focusSerial,
  command,
  reduced,
  lighting,
  shadows,
  onSelect,
  onHover,
  editor,
  onSurfacePick,
  surfaceApiRef,
}: SceneProps & { object: Group; version: number }) {
  const { camera, gl, invalidate, size } = useThree();
  const display = useMemo(() => prepareDisplayModel(object, data.model), [object, data.model]);
  const bounds = useMemo(() => {
    const box = new Box3().setFromObject(display.scene);
    return { floor: box.min.y, radius: box.getBoundingSphere(new Sphere()).radius };
  }, [display]);

  // Surface operations for the editor: drape a segment onto the mesh by casting rays back
  // onto it along the interpolated normal. The search depth grows with the segment so a
  // long chord across a curved side still finds the surface beneath it.
  useEffect(() => {
    const raycaster = new Raycaster();
    surfaceApiRef.current = {
      matrix: display.matrix,
      orientation: display.orientation,
      drape: (a, b) => {
        const depth = Math.max(0.05, a.position.distanceTo(b.position) * 0.6);
        return drapeSegment(a, b, (point, normal) => {
          raycaster.set(point.clone().addScaledVector(normal, depth), normal.clone().negate());
          raycaster.far = depth * 2;
          let best: Vector3 | null = null;
          let distance = Infinity;
          for (const hit of raycaster.intersectObject(display.scene, true)) {
            const d = hit.point.distanceTo(point);
            if (d < distance) [best, distance] = [hit.point, d];
          }
          return best;
        });
      },
    };
    return () => {
      surfaceApiRef.current = null;
    };
  }, [display, surfaceApiRef]);

  // Shadow flags. Texture filtering is set when textures are created (see model-assets),
  // because changing it afterwards would re-upload every texture to the GPU.
  useEffect(() => {
    display.scene.traverse((child) => {
      const mesh = child as Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = shadows;
      mesh.receiveShadow = shadows;
    });
    invalidate();
  }, [display, version, shadows, invalidate]);

  const controls = useRef<OrbitControlsImpl>(null);
  const focus = data.areas.find((region) => region.id === states.selected);
  const flight = useCameraFlight({
    controls,
    display,
    focus,
    focusSerial,
    command,
    reducedMotion: reduced,
  });

  // Hover without raycasting the mesh on every pointer move: project region polygons.
  const editing = editor !== null;
  const latest = useRef({ pickable, onHover, showRegions, editing });
  useEffect(() => {
    latest.current = { pickable, onHover, showRegions, editing };
  });
  useEffect(() => {
    const element = gl.domElement;
    let frame = 0;
    let current: string | null = null;
    const report = (id: string | null) => {
      if (id === current) return;
      current = id;
      element.style.cursor = id ? 'pointer' : '';
      latest.current.onHover(id);
    };
    const move = (event: PointerEvent) => {
      if (event.buttons !== 0 || !latest.current.showRegions || latest.current.editing)
        return report(null);
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const rect = element.getBoundingClientRect();
        const pointer = new Vector2(
          ((event.clientX - rect.left) / rect.width) * 2 - 1,
          -((event.clientY - rect.top) / rect.height) * 2 + 1,
        );
        const hit = findRegionNear(
          latest.current.pickable,
          pointer,
          camera,
          display.matrix,
          display.orientation,
        );
        report(hit?.id ?? null);
      });
    };
    const leave = () => {
      cancelAnimationFrame(frame);
      report(null);
    };
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerleave', leave);
    return () => {
      cancelAnimationFrame(frame);
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerleave', leave);
    };
  }, [gl, camera, display]);

  // Entering the editor drops any region hover state.
  useEffect(() => {
    if (editing) onHover(null);
  }, [editing, onHover]);

  function place(event: ThreeEvent<MouseEvent>) {
    event.stopPropagation();
    const raycaster = new Raycaster();
    raycaster.setFromCamera(event.pointer, camera);
    const hit = surfaceHit(raycaster, display.scene, camera.position);
    if (!hit || !editor) return;
    const first = editor.picks[0]?.position;
    let nearFirst = false;
    if (first) {
      const a = first.clone().project(camera);
      const b = hit.position.clone().project(camera);
      const dx = ((a.x - b.x) * size.width) / 2;
      const dy = ((a.y - b.y) * size.height) / 2;
      nearFirst = Math.hypot(dx, dy) < CLOSE_RADIUS;
    }
    onSurfacePick(hit, nearFirst);
  }

  function pick(event: ThreeEvent<MouseEvent>) {
    if (event.delta > CLICK_TOLERANCE) return;
    if (editor) return place(event);
    if (!showRegions) return;
    const match = findRegionAt(
      pickable,
      event.pointer,
      event.point,
      camera,
      display.matrix,
      display.orientation,
    );
    if (match) {
      event.stopPropagation();
      onSelect(match.id);
    }
  }

  // Redraw when overlay state changes (rendering is on demand).
  useEffect(() => {
    invalidate();
  }, [states, showRegions, outlined, lighting, invalidate]);

  // Renderer statistics for tests and benchmarks: totals for the previous frame, including
  // shadow passes. (Default priority: a positive priority would disable automatic rendering.)
  useEffect(() => {
    // The renderer is a mutable three.js object; info counters are configured on it.
    // eslint-disable-next-line react-hooks/immutability
    gl.info.autoReset = false;
    return () => {
      gl.info.autoReset = true;
    };
  }, [gl]);
  // Marks when the first frame containing the model has been drawn (for benchmarks).
  const firstFrame = useRef(false);
  useFrame(({ gl: renderer }) => {
    if (!firstFrame.current) {
      firstFrame.current = true;
      requestAnimationFrame(() => {
        renderer.domElement.dataset.firstFrame = String(Math.round(performance.now()));
      });
    }
    renderer.domElement.dataset.drawCalls = String(renderer.info.render.calls);
    renderer.domElement.dataset.triangles = String(renderer.info.render.triangles);
    renderer.domElement.dataset.textures = String(renderer.info.memory.textures);
    renderer.info.reset();
  });

  const hoverRegion = states.hovered ? data.areas.find((r) => r.id === states.hovered) : undefined;
  const hoverLabel = hoverRegion && labelFor(hoverRegion.id);

  return (
    <>
      <StageLighting mode={lighting} radius={bounds.radius} shadows={shadows} />
      <primitive object={display.scene} onClick={pick} dispose={null} />
      <ContactShadows
        position={[0, bounds.floor - 0.02, 0]}
        scale={bounds.radius * 3.2}
        far={bounds.radius * 1.2}
        blur={2.6}
        opacity={0.6}
        resolution={512}
        frames={1}
        color="#000000"
      />
      <RegionOverlay
        regions={outlined}
        states={states}
        matrix={display.matrix}
        orientation={display.orientation}
        showIdle={showRegions}
      />
      {editor && <EditorLayer view={editor} target={display.scene} />}
      {!editor && hoverRegion && hoverLabel && (
        <Html
          position={regionCentroid(hoverRegion, display.matrix)}
          className="region-label"
          zIndexRange={[20, 10]}
          pointerEvents="none"
        >
          <span>{hoverLabel}</span>
        </Html>
      )}
      <OrbitControls
        ref={controls}
        makeDefault
        enableDamping
        dampingFactor={0.09}
        minDistance={MIN_DISTANCE}
        maxDistance={MAX_DISTANCE}
        onStart={flight.cancel}
      />
    </>
  );
}

/**
 * Memoized: the loader re-renders its parent on every progress tick, and re-rendering the
 * scene would re-apply props and request a new frame (including shadow passes) each time.
 */
export default memo(CoffinScene);
