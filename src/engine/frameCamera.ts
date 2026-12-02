/** Resolve the camera for a frame and build view/projection matrices (pure, usable by tools). */
import { mat4 } from 'gl-matrix';
import { homePlaneDistance, fovYFromFocalLength } from '../core/camera';
import { cameraFromNode, computeViewProjection, identityView, type CameraState, type FrameSize, type ViewProjection, type ViewTransform } from './camera';
import type { EvaluatedScene } from './evaluate';

export function defaultCamera(frameH: number): CameraState {
  const world = mat4.fromTranslation(mat4.create(), [0, 0, homePlaneDistance(35, frameH)]);
  return { projection: 'perspective', world, fovY: fovYFromFocalLength(35), orthoHeight: frameH, near: 1, far: 100000 };
}

export function sceneCamera(scene: EvaluatedScene): CameraState {
  if (scene.camera) return cameraFromNode(scene.camera.node, scene.camera.world, scene.settings.height);
  return defaultCamera(scene.settings.height);
}

/**
 * The scene as seen through another render camera (a pane's "look through" choice): same content,
 * `camera` swapped, so everything that reads `scene.camera` (depth effects, depth sorting, view
 * bakes, ghosts, the image cache key) follows that camera. Unknown or non-camera ids return `scene`.
 */
export function sceneWithCamera(scene: EvaluatedScene, cameraId: string | undefined | null): EvaluatedScene {
  if (!cameraId || scene.camera?.node.id === cameraId) return scene;
  const node = scene.nodes.get(cameraId);
  const world = scene.worldMatrices.get(cameraId);
  if (!node || node.type !== 'camera' || !world) return scene;
  return { ...scene, camera: { node: node as NonNullable<EvaluatedScene['camera']>['node'], world: world as mat4 } };
}

export interface FrameView {
  camera: CameraState;
  size: FrameSize;
  vp: ViewProjection;
}

export function frameView(scene: EvaluatedScene, canvasW: number, canvasH: number, view: ViewTransform = identityView(), camera?: CameraState): FrameView {
  const cam = camera ?? sceneCamera(scene);
  const size: FrameSize = { frameW: scene.settings.width, frameH: scene.settings.height, canvasW: Math.max(1, canvasW), canvasH: Math.max(1, canvasH) };
  return { camera: cam, size, vp: computeViewProjection(cam, view, size) };
}
