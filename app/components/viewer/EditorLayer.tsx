'use client';
import { useEffect, useMemo, useState } from 'react';
import { useThree } from '@react-three/fiber';
import { Html, Line } from '@react-three/drei';
import { Raycaster, Vector2, Vector3, type Object3D } from 'three';
import { outwardNormal, type SurfacePoint } from '@/lib/scene/surface';

export type EditorView = {
  tool: 'region' | 'measure';
  picks: SurfacePoint[];
  path: Vector3[];
  finished: boolean;
  /** Formats a display-space length with the current calibration. */
  format: (units: number) => string;
};

const LIFT = 0.006;
const ACCENT = '#ffb52e';

/** Finds the first visible surface hit, with a normal that faces the camera. */
export function surfaceHit(
  raycaster: Raycaster,
  target: Object3D,
  cameraPosition: Vector3,
): SurfacePoint | null {
  const hit = raycaster.intersectObject(target, true)[0];
  if (!hit?.face) return null;
  const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
  if (normal.dot(cameraPosition.clone().sub(hit.point)) < 0) normal.negate();
  return { position: hit.point.clone(), normal };
}

/**
 * Editor overlay drawn in the scene: the draped path, pick markers, a live preview
 * segment to the pointer and a running length label. Hover raycasting runs only here,
 * only while editing, and at most once per animation frame.
 */
export default function EditorLayer({ view, target }: { view: EditorView; target: Object3D }) {
  const { camera, gl, invalidate } = useThree();
  const [hover, setHover] = useState<Vector3 | null>(null);
  const raycaster = useMemo(() => new Raycaster(), []);

  useEffect(() => {
    const element = gl.domElement;
    let frame = 0;
    const move = (event: PointerEvent) => {
      if (event.buttons !== 0) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const rect = element.getBoundingClientRect();
        raycaster.setFromCamera(
          new Vector2(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1,
          ),
          camera,
        );
        setHover(surfaceHit(raycaster, target, camera.position)?.position ?? null);
      });
    };
    const leave = () => {
      cancelAnimationFrame(frame);
      setHover(null);
    };
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerleave', leave);
    return () => {
      cancelAnimationFrame(frame);
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerleave', leave);
    };
  }, [gl, camera, raycaster, target]);

  useEffect(() => {
    invalidate();
  }, [view, hover, invalidate]);

  const lift = useMemo(
    () => (view.picks.length ? outwardNormal(view.picks).multiplyScalar(LIFT) : new Vector3()),
    [view.picks],
  );
  const lifted = useMemo(() => view.path.map((p) => p.clone().add(lift)), [view.path, lift]);

  const last = view.picks[view.picks.length - 1]?.position;
  const preview =
    !view.finished && last && hover ? [last.clone().add(lift), hover.clone().add(lift)] : null;
  const committed = lifted.reduce((sum, p, i) => (i ? sum + p.distanceTo(lifted[i - 1]) : 0), 0);
  const live = preview ? committed + preview[0].distanceTo(preview[1]) : committed;
  const labelAt = (preview?.[1] ?? lifted[lifted.length - 1]) as Vector3 | undefined;
  const measuring = view.tool === 'measure';
  const closable = view.tool === 'region' && !view.finished && view.picks.length >= 3;

  return (
    <group renderOrder={3}>
      {lifted.length >= 2 && (
        <Line
          points={lifted}
          color={ACCENT}
          lineWidth={measuring ? 2.4 : 3}
          dashed={measuring}
          dashSize={0.03}
          gapSize={0.018}
          renderOrder={3}
        />
      )}
      {preview && (
        <Line
          points={preview}
          color="#ffffff"
          lineWidth={1.4}
          dashed
          dashSize={0.02}
          gapSize={0.015}
          transparent
          opacity={0.75}
          renderOrder={3}
        />
      )}
      {view.picks.map((pick, i) => (
        <mesh key={i} position={pick.position.clone().add(lift)} renderOrder={4}>
          <sphereGeometry args={[i === 0 && closable ? 0.02 : 0.011, 16, 12]} />
          <meshBasicMaterial color={i === 0 && closable ? '#ffffff' : ACCENT} />
        </mesh>
      ))}
      {measuring && labelAt && view.picks.length > 0 && (
        <Html
          position={labelAt}
          className="measure-label"
          pointerEvents="none"
          zIndexRange={[20, 10]}
        >
          <span>
            {view.finished ? '' : '≈ '}
            {view.format(live)}
          </span>
        </Html>
      )}
    </group>
  );
}
