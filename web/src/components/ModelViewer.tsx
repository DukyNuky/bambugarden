import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { buildScene, decodeMesh } from '../lib/three-scene';

/**
 * Interaktive 3D-Vorschau für STL und 3MF. Die Geometrie kommt fertig
 * aufbereitet vom Server — Bambus 3MFs lagern Objekte in eigene Dateien aus,
 * was der 3MF-Loader von three.js nicht auflösen kann.
 */
export default function ModelViewer({
  fileId,
  onUnavailable,
}: {
  fileId: number;
  /** Wird gerufen, wenn keine Geometrie ermittelt werden konnte. */
  onUnavailable?: (reason: string) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [triangles, setTriangles] = useState(0);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let disposed = false;
    let frame = 0;
    let renderer: THREE.WebGLRenderer | undefined;
    let controls: OrbitControls | undefined;
    let geometry: THREE.BufferGeometry | undefined;
    let material: THREE.Material | undefined;
    let observer: ResizeObserver | undefined;

    setLoading(true);
    setError('');

    (async () => {
      try {
        // ?v= folgt MESH_CACHE_VERSION im Server (lib/storage.ts): Der Browser
        // hält Netze einen Tag vor und soll nach einer Korrektur neu laden.
        const response = await fetch(`/api/files/${fileId}/mesh?v=2`, { credentials: 'same-origin' });
        if (!response.ok) {
          const detail = await response.json().catch(() => ({}));
          throw new Error(detail?.error ?? 'Die 3D-Daten konnten nicht geladen werden');
        }

        geometry = decodeMesh(await response.arrayBuffer());
        if (disposed) {
          geometry.dispose();
          return;
        }

        setTriangles(geometry.getAttribute('position').count / 3);

        const width = host.clientWidth || 600;
        const height = host.clientHeight || 450;
        const built = buildScene(geometry, width / height);
        material = built.material;

        renderer = new THREE.WebGLRenderer({ antialias: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.setSize(width, height);
        host.appendChild(renderer.domElement);

        controls = new OrbitControls(built.camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.08;
        controls.autoRotate = true;
        controls.autoRotateSpeed = 0.9;
        // Beim ersten Anfassen soll sich das Modell nicht mehr selbst drehen.
        controls.addEventListener('start', () => {
          if (controls) controls.autoRotate = false;
        });

        const animate = () => {
          frame = requestAnimationFrame(animate);
          controls?.update();
          renderer?.render(built.scene, built.camera);
        };
        animate();

        observer = new ResizeObserver(() => {
          const w = host.clientWidth;
          const h = host.clientHeight;
          if (!w || !h || !renderer) return;
          renderer.setSize(w, h);
          built.camera.aspect = w / h;
          built.camera.updateProjectionMatrix();
        });
        observer.observe(host);

        setLoading(false);
      } catch (err) {
        if (disposed) return;
        const message = (err as Error).message;
        setError(message);
        setLoading(false);
        onUnavailable?.(message);
      }
    })();

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer?.disconnect();
      controls?.dispose();
      geometry?.dispose();
      material?.dispose();
      renderer?.dispose();
      renderer?.domElement.remove();
    };
    // onUnavailable absichtlich nicht in den Abhängigkeiten: eine neue
    // Funktionsreferenz soll die Szene nicht neu aufbauen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileId]);

  return (
    <div className="viewer" ref={hostRef}>
      {loading && (
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }} className="faint">
          3D-Vorschau wird geladen …
        </div>
      )}
      {error && (
        <div
          style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', padding: 20, textAlign: 'center' }}
          className="faint"
        >
          {error}
        </div>
      )}
      {!loading && !error && (
        <div className="viewer-hint">
          Ziehen zum Drehen · Scrollen zum Zoomen
          {triangles > 0 && ` · ${Math.round(triangles).toLocaleString('de-DE')} Dreiecke`}
        </div>
      )}
    </div>
  );
}
