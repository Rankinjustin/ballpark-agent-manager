// The sky: a photo as background and as light from all sides, and one sun. A plain sky light stands in until the photo is there.
import { useEffect, useState } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';

const SUN = new THREE.Vector3(-45, 160, -25);
/** Turns the photo so that its sun is behind home plate, like ours. */
const TURN = 2.2;
/** The photo's own sun would count twice: nothing in it is brighter than this. */
const BRIGHTEST = THREE.DataUtils.toHalfFloat(6);

export function SkyLight() {
  const { gl, scene, invalidate } = useThree();
  const [lit, setLit] = useState(false);

  useEffect(() => {
    // Only things that stand still cast shadows, so the shadow map is drawn once. Figures have a spot under their feet.
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    invalidate();
    // After a crash of the graphics driver everything that was drawn once is gone.
    const restored = () => window.location.reload();
    gl.domElement.addEventListener('webglcontextrestored', restored);
    return () => gl.domElement.removeEventListener('webglcontextrestored', restored);
  }, [gl, invalidate]);

  useEffect(() => {
    scene.backgroundRotation.y = scene.environmentRotation.y = TURN;
    scene.environmentIntensity = 0.9;
    new THREE.TextureLoader().load('/look/sky.jpg', (t) => {
      t.mapping = THREE.EquirectangularReflectionMapping;
      t.colorSpace = THREE.SRGBColorSpace;
      scene.background = t;
      invalidate();
    });
    new RGBELoader().load('/look/sky-light.hdr', (t) => {
      const px = t.image.data as unknown as Uint16Array;
      for (let i = 0; i < px.length; i++) if (i % 4 !== 3 && px[i]! > BRIGHTEST) px[i] = BRIGHTEST;
      const maker = new THREE.PMREMGenerator(gl);
      scene.environment = maker.fromEquirectangular(t).texture;
      maker.dispose();
      t.dispose();
      setLit(true);
    });
  }, [gl, scene, invalidate]);

  return (
    <>
      <color attach="background" args={['#8fb0d6']} />
      <fog attach="fog" args={['#b4c0cf', 420, 2200]} />
      <hemisphereLight args={['#dbe8ff', '#4d6b3a', 1.4]} visible={!lit} />
      <directionalLight position={SUN} intensity={3} color="#fff0d8" castShadow
        shadow-mapSize={[4096, 4096]} shadow-bias={-0.0004} shadow-normalBias={0.04}
        shadow-camera-left={-160} shadow-camera-right={160} shadow-camera-top={170} shadow-camera-bottom={-120}
        shadow-camera-near={10} shadow-camera-far={420} />
    </>
  );
}
