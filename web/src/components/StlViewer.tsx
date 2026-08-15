import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { buildScene, parseStl } from '../lib/three-scene';

/** Interaktive 3D-Vorschau einer STL. Lädt die Datei über den Download-Endpunkt. */
export default function StlViewer({ fileId }: { fileId: number }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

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

    (async () => {
      try {
        const response = await fetch(`/api/files/${fileId}/download`, { credentials: 'same-origin' });
        if (!response.ok) throw new Error('Datei konnte nicht geladen werden');
        const buffer = await response.arrayBuffer();
        if (disposed) return;

        geometry = parseStl(buffer);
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
        if (!disposed) {
          setError((err as Error).message);
          setLoading(false);
        }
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
  }, [fileId]);

  return (
    <div className="viewer" ref={hostRef}>
      {loading && (
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }} className="faint">
          3D-Vorschau wird geladen …
        </div>
      )}
      {error && (
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }} className="faint">
          {error}
        </div>
      )}
      {!loading && !error && <div className="viewer-hint">Ziehen zum Drehen · Scrollen zum Zoomen</div>}
    </div>
  );
}
