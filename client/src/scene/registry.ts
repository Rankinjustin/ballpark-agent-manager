import type { Object3D } from 'three';

/** Live player root objects by player id, so the camera can find and follow them. */
export const playerObjects = new Map<string, Object3D>();
