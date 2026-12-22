import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRM, VRMLoaderPlugin, VRMUtils, VRMExpressionPresetName } from '@pixiv/three-vrm';
import { EmotionType, VisemeType, CharacterPreset, CustomizationSettings, OSStagePose } from '../types';
import { audioEngine } from '../services/audioEngine';
import { loadVrmBufferCached, isValidGlbBuffer } from '../services/vrmCache';
import { FacialActionType } from '../services/liveReactionEngine';
import {
  Upload,
  RotateCcw,
  Sparkles,
  RefreshCw,
  ZoomIn,
  ZoomOut,
  Maximize2,
  AlertCircle,
} from 'lucide-react';

interface VRMCharacterCanvasProps {
  character: CharacterPreset;
  customization?: CustomizationSettings;
  emotion: EmotionType;
  viseme: VisemeType;
  visemeOpenness: number;
  isTalking: boolean;
  isListening: boolean;
  isThinking: boolean;
  isPlayingMusic?: boolean;
  isDancing?: boolean;
  showFloorProjector?: boolean;
  isLightStudio?: boolean;
  externalAction?: { type: FacialActionType; id: number; silent?: boolean } | null;
  externalCameraResetId?: number;
  externalCameraFraming?: 'full' | 'portrait';
  customVrmUrl?: string | null;
  activeStance?: StanceMode;
  onSelectStance?: (stance: StanceMode) => void;
  onHeadPat: () => void;
  onCheekPoke: () => void;
  onUploadVrmFile?: (file: File) => void;
  osStageMode?: boolean;
  osStagePose?: OSStagePose | null;
  overlayWalkDir?: -1 | 0 | 1;
  overlayPose?: 'none' | 'sit' | 'stretch' | 'bounce' | 'sleepy' | 'shy_hand' | 'hair_touch' | 'curious_lean' | 'curtsy';
}

type StanceMode = 'idol' | 'shy' | 'playful' | 'curious';

interface FloatingReactionParticle {
  id: number;
  x: number;
  y: number;
  icon: string;
  color: string;
}

const DEFAULT_VRM_PATH = '/avatar_c.vrm';
const PARSE_TIMEOUT_MS = 25000;

THREE.Cache.enabled = true;

const nextAnimationFrame = (): Promise<void> =>
  new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl2') as WebGL2RenderingContext | null) ||
      (canvas.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function parseGlbAsync(arrayBuffer: ArrayBuffer, resourcePath: string): Promise<GLTF> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timeoutId = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('3D VRM parser timed out.'));
      }
    }, PARSE_TIMEOUT_MS);

    try {
      const loader = new GLTFLoader();
      loader.crossOrigin = 'anonymous';
      loader.register((parser) => new VRMLoaderPlugin(parser));

      loader.parse(
        arrayBuffer,
        resourcePath,
        (gltf) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeoutId);
          resolve(gltf);
        },
        (parseErr) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeoutId);
          reject(parseErr instanceof Error ? parseErr : new Error(String(parseErr || 'Failed to parse VRM')));
        }
      );
    } catch (syncErr) {
      if (!settled) {
        settled = true;
        clearTimeout(timeoutId);
        reject(syncErr);
      }
    }
  });
}

type FaceNuanceKey =
  | 'brwAngry'
  | 'brwFun'
  | 'brwJoy'
  | 'brwSorrow'
  | 'brwSurprised'
  | 'eyeJoy'
  | 'eyeAngry'
  | 'eyeSorrow'
  | 'eyeSurprised'
  | 'eyeExtra'
  | 'eyeZitome'
  | 'eyeV'
  | 'shockPlane'
  | 'cheekPop'
  | 'cheekBlush'
  | 'mthUp'
  | 'mthDown'
  | 'mthAngry'
  | 'mthFun'
  | 'mthSorrow'
  | 'mthSurprised'
  | 'mthSmall'
  | 'lipW';

interface FaceMorphBinding {
  mesh: THREE.Mesh;
  index: number;
}

type FaceMorphMap = Partial<Record<FaceNuanceKey, FaceMorphBinding[]>>;

interface CheekBlushHandle {
  group: THREE.Group;
  glowMat: THREE.MeshBasicMaterial;
  linesMat: THREE.MeshBasicMaterial;
  bridgeMat: THREE.MeshBasicMaterial;
  geometries: THREE.BufferGeometry[];
  textures: THREE.Texture[];
}

function createBlushGlowTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 512, 512);
    ctx.save();
    ctx.translate(256, 256);
    // Wide, soft standard-anime elliptical cheek gradient (gentle peachy-rose fade with zero harsh edge)
    ctx.scale(1.0, 0.56);
    const grad = ctx.createRadialGradient(0, 0, 10, 0, 0, 236);
    grad.addColorStop(0.0, 'rgba(255, 104, 134, 0.78)');
    grad.addColorStop(0.28, 'rgba(255, 118, 146, 0.62)');
    grad.addColorStop(0.56, 'rgba(255, 144, 168, 0.32)');
    grad.addColorStop(0.80, 'rgba(255, 174, 192, 0.10)');
    grad.addColorStop(1.0, 'rgba(255, 190, 205, 0.0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, 240, 0, Math.PI * 2);
    ctx.fill();

    // Subtle classic anime glossy cheek dot highlight (softened radial speck)
    const hiGrad = ctx.createRadialGradient(-44, -22, 1, -44, -22, 22);
    hiGrad.addColorStop(0.0, 'rgba(255, 245, 248, 0.36)');
    hiGrad.addColorStop(1.0, 'rgba(255, 245, 248, 0.0)');
    ctx.fillStyle = hiGrad;
    ctx.beginPath();
    ctx.arc(-44, -22, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  tex.needsUpdate = true;
  return tex;
}

function createBlushLinesTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  // Match ~1.9:1 cheek geometry aspect ratio so strokes render cleanly at true 45-degree anime angles
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 512, 256);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = 7;
    // 4 delicate tapered anime //// wisps across the cheek bloom
    const offsets = [-135, -45, 45, 135];
    for (const dx of offsets) {
      const x0 = 256 + dx - 34;
      const y0 = 204;
      const x1 = 256 + dx + 34;
      const y1 = 52;
      const strokeGrad = ctx.createLinearGradient(x0, y0, x1, y1);
      strokeGrad.addColorStop(0.0, 'rgba(244, 68, 108, 0.0)');
      strokeGrad.addColorStop(0.25, 'rgba(244, 68, 108, 0.62)');
      strokeGrad.addColorStop(0.75, 'rgba(244, 68, 108, 0.62)');
      strokeGrad.addColorStop(1.0, 'rgba(244, 68, 108, 0.0)');
      ctx.strokeStyle = strokeGrad;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  tex.needsUpdate = true;
  return tex;
}

function createNoseBridgeBlushTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 512, 256);
    ctx.save();
    ctx.translate(256, 128);
    ctx.scale(1.0, 0.38);
    // Soft luminous anime nose-bridge flush for deeply flustered/embarrassed moments
    const grad = ctx.createRadialGradient(0, 0, 8, 0, 0, 236);
    grad.addColorStop(0.0, 'rgba(255, 110, 140, 0.45)');
    grad.addColorStop(0.55, 'rgba(255, 134, 160, 0.24)');
    grad.addColorStop(1.0, 'rgba(255, 165, 185, 0.0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, 240, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  tex.needsUpdate = true;
  return tex;
}

function createCurvedCheekGeometry(width: number, height: number): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(width, height, 12, 6);
  const pos = geo.attributes.position;
  const halfW = Math.max(0.001, width * 0.5);
  const halfH = Math.max(0.001, height * 0.5);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const nx = x / halfW;
    const ny = y / halfH;
    const zCurve = -(nx * nx) * (width * 0.20) - (ny * ny) * (height * 0.10);
    pos.setZ(i, zCurve);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function indexFaceMorphTargets(root: THREE.Object3D): FaceMorphMap {
  const map: FaceMorphMap = {};
  const patterns: Array<[FaceNuanceKey, RegExp]> = [
    ['brwAngry', /Fcl_BRW_Angry$|eye_brow_down$/i],
    ['brwFun', /Fcl_BRW_Fun$|eye_brow_up$/i],
    ['brwJoy', /Fcl_BRW_Joy$/i],
    ['brwSorrow', /Fcl_BRW_Sorrow$/i],
    ['brwSurprised', /Fcl_BRW_Surprised$/i],
    ['eyeJoy', /Fcl_EYE_Joy$|eye_smile$/i],
    ['eyeSorrow', /Fcl_EYE_Sorrow$/i],
    // Note: Do NOT bind Fcl_EYE_Extra / EyeExtra_On / Fcl_EYE_Angry — on VRoid avatars Fcl_EYE_Extra hides irises and Fcl_EYE_Angry crushes eyes
    ['eyeExtra', /^eye_star$/i],
    ['eyeZitome', /eye_zitome$/i],
    ['eyeV', /eye_V$/i],
    ['shockPlane', /shock_plane$/i],
    ['cheekPop', /cheek_pop$/i],
    ['cheekBlush', /^cheek$|^blush$|tereru|照れ/i],
    ['mthUp', /Fcl_MTH_Up$|lip_up$/i],
    ['mthDown', /Fcl_MTH_Down$|lip_down$/i],
    ['mthAngry', /Fcl_MTH_Angry$/i],
    ['mthFun', /Fcl_MTH_Fun$/i],
    ['mthSorrow', /Fcl_MTH_Sorrow$/i],
    ['mthSurprised', /Fcl_MTH_Surprised$/i],
    ['mthSmall', /Fcl_MTH_Small$|mouth_short$/i],
    ['lipW', /lip_w$/i],
  ];

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.morphTargetDictionary || !mesh.morphTargetInfluences) return;
    const dict = mesh.morphTargetDictionary;
    for (const rawKey of Object.keys(dict)) {
      const idx = dict[rawKey];
      if (typeof idx !== 'number') continue;
      for (const [nuanceKey, regex] of patterns) {
        if (regex.test(rawKey)) {
          if (!map[nuanceKey]) map[nuanceKey] = [];
          map[nuanceKey]!.push({ mesh, index: idx });
        }
      }
    }
  });
  return map;
}

function attachCheekOverlaysToVRM(
  vrm: VRM | undefined,
  modelRoot: THREE.Object3D,
  maxAnisotropy: number
): CheekBlushHandle | null {
  try {
    modelRoot.updateMatrixWorld(true);

    let headNode: THREE.Object3D | null = vrm?.humanoid?.getRawBoneNode('head') || null;
    if (!headNode) {
      modelRoot.traverse((obj) => {
        if (!headNode && /head/i.test(obj.name) && (obj as THREE.Bone).isBone) {
          headNode = obj;
        }
      });
    }
    if (!headNode) return null;

    // Pick primary face mesh (most morph targets) for raycasting cheek contours
    let faceMesh: THREE.Mesh | null = null;
    let bestMorphCount = -1;
    modelRoot.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh) return;
      const count = m.morphTargetInfluences?.length ?? 0;
      if (count > bestMorphCount) {
        bestMorphCount = count;
        faceMesh = m;
      }
    });

    if (faceMesh && (faceMesh as THREE.SkinnedMesh).isSkinnedMesh) {
      (faceMesh as THREE.SkinnedMesh).skeleton?.update();
    }

    const headWorldPos = new THREE.Vector3();
    headNode.getWorldPosition(headWorldPos);

    const leftEyeNode = vrm?.humanoid?.getRawBoneNode('leftEye') || null;
    const rightEyeNode = vrm?.humanoid?.getRawBoneNode('rightEye') || null;
    const faceBox = faceMesh ? new THREE.Box3().setFromObject(faceMesh) : new THREE.Box3();
    const hasFiniteFaceBox =
      !faceBox.isEmpty() &&
      Number.isFinite(faceBox.min.x) &&
      Number.isFinite(faceBox.max.x) &&
      Number.isFinite(faceBox.min.y) &&
      Number.isFinite(faceBox.max.y) &&
      Number.isFinite(faceBox.max.z);

    let leftCheekWorldX: number;
    let rightCheekWorldX: number;
    let midCheekWorldX: number;
    let cheekWorldY: number;
    let cheekWidth: number;
    let cheekHeight: number;
    let eyeSpanVal = 0.044;

    if (leftEyeNode && rightEyeNode) {
      const pL = new THREE.Vector3();
      const pR = new THREE.Vector3();
      leftEyeNode.getWorldPosition(pL);
      rightEyeNode.getWorldPosition(pR);
      const eyeSpan = pL.distanceTo(pR);
      if (eyeSpan > 0.02 && Number.isFinite(eyeSpan)) {
        eyeSpanVal = eyeSpan;
        const midX = (pL.x + pR.x) * 0.5;
        const eyeY = (pL.y + pR.y) * 0.5;
        // True anime cheek apple center: comfortably below bottom eyelashes, spanning outer cheekbone softly
        midCheekWorldX = midX;
        leftCheekWorldX = midX + eyeSpan * 0.78;
        rightCheekWorldX = midX - eyeSpan * 0.78;
        cheekWorldY = eyeY - eyeSpan * 0.86;
        cheekWidth = eyeSpan * 0.90;
        cheekHeight = eyeSpan * 0.48;
      } else {
        midCheekWorldX = headWorldPos.x;
        leftCheekWorldX = headWorldPos.x + 0.035;
        rightCheekWorldX = headWorldPos.x - 0.035;
        cheekWorldY = headWorldPos.y + 0.008;
        cheekWidth = 0.038;
        cheekHeight = 0.021;
      }
    } else if (hasFiniteFaceBox) {
      const fSize = faceBox.getSize(new THREE.Vector3());
      const fCenter = faceBox.getCenter(new THREE.Vector3());
      midCheekWorldX = fCenter.x;
      leftCheekWorldX = fCenter.x + fSize.x * 0.28;
      rightCheekWorldX = fCenter.x - fSize.x * 0.28;
      cheekWorldY = fCenter.y - fSize.y * 0.22;
      cheekWidth = fSize.x * 0.32;
      cheekHeight = fSize.x * 0.17;
    } else {
      midCheekWorldX = headWorldPos.x;
      leftCheekWorldX = headWorldPos.x + 0.035;
      rightCheekWorldX = headWorldPos.x - 0.035;
      cheekWorldY = headWorldPos.y + 0.008;
      cheekWidth = 0.038;
      cheekHeight = 0.021;
    }

    const rayOriginZ = (hasFiniteFaceBox ? faceBox.max.z : headWorldPos.z + 0.15) + 0.45;
    const raycaster = new THREE.Raycaster();
    const rayDir = new THREE.Vector3(0, 0, -1);

    const glowTex = createBlushGlowTexture(maxAnisotropy);
    const linesTex = createBlushLinesTexture(maxAnisotropy);
    const bridgeTex = createNoseBridgeBlushTexture(maxAnisotropy);

    const isOverlayEnv =
      typeof window !== 'undefined' &&
      (document.documentElement.classList.contains('android-overlay-transparent') ||
        new URLSearchParams(window.location.search).get('overlay') === 'true');
    const overlayBlendProps = isOverlayEnv
      ? {
          blending: THREE.CustomBlending,
          blendEquation: THREE.AddEquation,
          blendSrc: THREE.SrcAlphaFactor,
          blendDst: THREE.OneMinusSrcAlphaFactor,
          blendEquationAlpha: THREE.AddEquation,
          blendSrcAlpha: THREE.OneFactor,
          blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
        }
      : {};

    const glowMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.FrontSide,
      ...overlayBlendProps,
    });
    const linesMat = new THREE.MeshBasicMaterial({
      map: linesTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: true,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
      side: THREE.FrontSide,
      ...overlayBlendProps,
    });
    const bridgeMat = new THREE.MeshBasicMaterial({
      map: bridgeTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.FrontSide,
      ...overlayBlendProps,
    });

    const createdGeometries: THREE.BufferGeometry[] = [];
    const group = new THREE.Group();
    group.name = 'CheekBlushOverlayGroup';
    headNode.add(group);
    group.updateMatrixWorld(true);

    // Helper: create a vertex-conformed geometry hugged 0.9mm–1.5mm in front of the actual 3D face mesh!
    const buildSkinConformedPatch = (
      centerX: number,
      centerY: number,
      width: number,
      height: number,
      normalBiasX: number,
      surfaceOffset: number
    ): { geometry: THREE.BufferGeometry; localPos: THREE.Vector3; localQuat: THREE.Quaternion } => {
      let centerWorld = new THREE.Vector3(
        centerX,
        centerY,
        hasFiniteFaceBox ? faceBox.max.z - 0.015 : headWorldPos.z + 0.088
      );
      let centerNormal = new THREE.Vector3(normalBiasX, -0.08, 0.96).normalize();

      if (faceMesh) {
        raycaster.set(new THREE.Vector3(centerX, centerY, rayOriginZ), rayDir);
        const hits = raycaster.intersectObject(faceMesh, false);
        for (const hit of hits) {
          if (!hit.face) continue;
          const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize();
          if (n.z > 0.25) {
            centerWorld.copy(hit.point);
            centerNormal.copy(n);
            break;
          }
        }
      }

      const geo = createCurvedCheekGeometry(width, height);
      const worldOrient = new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 0, 1),
        centerNormal
      );

      // Snap every vertex directly onto faceMesh surface so blush wraps cheeks seamlessly from every angle
      if (faceMesh) {
        const pos = geo.attributes.position;
        const rayBack = centerNormal.clone().negate();
        const anchorMatrix = new THREE.Matrix4().compose(
          centerWorld,
          worldOrient,
          new THREE.Vector3(1, 1, 1)
        );
        const anchorMatrixInv = anchorMatrix.clone().invert();
        const vWorld = new THREE.Vector3();

        for (let i = 0; i < pos.count; i++) {
          vWorld.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(anchorMatrix);
          const origin = vWorld.clone().addScaledVector(centerNormal, 0.12);
          raycaster.set(origin, rayBack);
          const vHits = raycaster.intersectObject(faceMesh, false);
          let snapped = false;
          for (const h of vHits) {
            if (!h.face) continue;
            const hn = h.face.normal.clone().transformDirection(h.object.matrixWorld).normalize();
            if (hn.z > 0.2) {
              vWorld.copy(h.point).addScaledVector(hn, surfaceOffset);
              snapped = true;
              break;
            }
          }
          if (!snapped) {
            vWorld.addScaledVector(centerNormal, surfaceOffset);
          }
          vWorld.applyMatrix4(anchorMatrixInv);
          pos.setXYZ(i, vWorld.x, vWorld.y, vWorld.z);
        }
        pos.needsUpdate = true;
        geo.computeVertexNormals();
      } else {
        centerWorld.addScaledVector(centerNormal, surfaceOffset);
      }

      const headWorldQuat = new THREE.Quaternion();
      headNode!.getWorldQuaternion(headWorldQuat);
      const headWorldQuatInv = headWorldQuat.clone().invert();
      const localPos = headNode!.worldToLocal(centerWorld.clone());
      const localQuat = headWorldQuatInv.clone().multiply(worldOrient);
      createdGeometries.push(geo);
      return { geometry: geo, localPos, localQuat };
    };

    const headWorldScale = new THREE.Vector3();
    headNode.getWorldScale(headWorldScale);
    const invScale = 1 / Math.max(0.2, headWorldScale.x || 1);

    const addCheekSide = (targetX: number, sideSign: 1 | -1) => {
      const glowPatch = buildSkinConformedPatch(
        targetX,
        cheekWorldY,
        cheekWidth,
        cheekHeight,
        sideSign * 0.28,
        0.0010
      );
      const glowMesh = new THREE.Mesh(glowPatch.geometry, glowMat);
      glowMesh.position.copy(glowPatch.localPos);
      glowMesh.quaternion.copy(glowPatch.localQuat);
      glowMesh.scale.setScalar(invScale);
      glowMesh.renderOrder = 6;
      glowMesh.frustumCulled = false;

      const linesPatch = buildSkinConformedPatch(
        targetX,
        cheekWorldY - cheekHeight * 0.04,
        cheekWidth * 0.72,
        cheekHeight * 0.72,
        sideSign * 0.28,
        0.0014
      );
      const linesMesh = new THREE.Mesh(linesPatch.geometry, linesMat);
      linesMesh.position.copy(linesPatch.localPos);
      linesMesh.quaternion.copy(linesPatch.localQuat);
      linesMesh.scale.setScalar(invScale);
      linesMesh.renderOrder = 7;
      linesMesh.frustumCulled = false;

      group.add(glowMesh);
      group.add(linesMesh);
    };

    addCheekSide(leftCheekWorldX, 1);
    addCheekSide(rightCheekWorldX, -1);

    // Subtle soft anime nose-bridge blush flush for deeply embarrassed reactions
    const bridgePatch = buildSkinConformedPatch(
      midCheekWorldX,
      cheekWorldY + eyeSpanVal * 0.08,
      eyeSpanVal * 1.45,
      eyeSpanVal * 0.34,
      0,
      0.0009
    );
    const bridgeMesh = new THREE.Mesh(bridgePatch.geometry, bridgeMat);
    bridgeMesh.position.copy(bridgePatch.localPos);
    bridgeMesh.quaternion.copy(bridgePatch.localQuat);
    bridgeMesh.scale.setScalar(invScale);
    bridgeMesh.renderOrder = 5;
    bridgeMesh.frustumCulled = false;
    group.add(bridgeMesh);

    return {
      group,
      glowMat,
      linesMat,
      bridgeMat,
      geometries: createdGeometries,
      textures: [glowTex, linesTex, bridgeTex],
    };
  } catch (err) {
    console.warn('[CheekBlush] Non-fatal overlay setup notice:', err);
    return null;
  }
}

export const VRMCharacterCanvas: React.FC<VRMCharacterCanvasProps> = ({
  character,
  emotion,
  viseme,
  visemeOpenness,
  isTalking,
  isListening,
  isThinking,
  isPlayingMusic = false,
  isDancing = false,
  showFloorProjector = true,
  isLightStudio = false,
  externalAction,
  externalCameraResetId,
  externalCameraFraming,
  customVrmUrl,
  activeStance: propActiveStance,
  onSelectStance,
  onHeadPat,
  onCheekPoke,
  onUploadVrmFile,
  osStageMode = false,
  osStagePose = null,
  overlayWalkDir = 0,
  overlayPose = 'none',
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const osHitBoxRef = useRef<HTMLDivElement | null>(null);
  const osDragRef = useRef<{ active: boolean; startX: number; startRotY: number }>({
    active: false,
    startX: 0,
    startRotY: 0,
  });

  // Loading & Model States
  const [isLoadingModel, setIsLoadingModel] = useState<boolean>(true);
  const [loadingProgress, setLoadingProgress] = useState<number>(10);
  const [modelLoaded, setModelLoaded] = useState<boolean>(false);
  const [isCustomVRM, setIsCustomVRM] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [modelInfo, setModelInfo] = useState<{ name: string; author?: string; version?: string } | null>({
    name: 'Anime 3D Avatar',
    author: 'VRoid Studio / VRM',
    version: 'VRM 1.0',
  });

  // User Model Height & Scale Fine-tuning Adjustments
  const [userHeightOffset, setUserHeightOffset] = useState<number>(0);
  const [userScaleMultiplier, setUserScaleMultiplier] = useState<number>(1.0);

  // Keep latest parent callbacks in refs so triggerPhysicalReaction maintains stable identity
  const onHeadPatRef = useRef(onHeadPat);
  const onCheekPokeRef = useRef(onCheekPoke);
  const onSelectStanceRef = useRef(onSelectStance);
  onHeadPatRef.current = onHeadPat;
  onCheekPokeRef.current = onCheekPoke;
  onSelectStanceRef.current = onSelectStance;

  // Interactive Pose & Physical Reaction States
  const [internalStance, setInternalStance] = useState<StanceMode>('idol');
  const activeStance = propActiveStance || internalStance;
  const setActiveStance = (stance: StanceMode) => {
    setInternalStance(stance);
    if (onSelectStanceRef.current) onSelectStanceRef.current(stance);
  };
  const [reactionText, setReactionText] = useState<string | null>(null);
  const [particles, setParticles] = useState<FloatingReactionParticle[]>([]);

  // Camera Mode Framing Presets ('full' = complete head-to-shoes view, 'portrait' = upper-body closeup)
  const [cameraFraming, setCameraFraming] = useState<'full' | 'portrait'>('full');

  const getResponsiveCameraDistance = useCallback(
    (framing: 'full' | 'portrait', aspect: number): number => {
      const safeAspect = Math.max(0.38, aspect || 1);
      const isOverlayEnv =
        typeof window !== 'undefined' &&
        (document.documentElement.classList.contains('android-overlay-transparent') ||
          new URLSearchParams(window.location.search).get('overlay') === 'true');
      if (framing === 'full') {
        if (isOverlayEnv) {
          // Guarantee complete head-to-shoes framing (including waving/stretching arms & shoe soles)
          return 3.62 * THREE.MathUtils.clamp(0.70 / safeAspect, 1.0, 1.38);
        }
        if (safeAspect < 0.78) {
          // Narrow portrait phone: pull back smoothly so shoes and waving arms never clip
          return 2.98 * THREE.MathUtils.clamp(0.78 / safeAspect, 1.0, 1.48);
        }
        if (safeAspect >= 1.25) {
          // Widescreen PC/landscape: balanced full-body framing with clean floor margin
          return 2.88;
        }
        return 2.98;
      } else {
        if (safeAspect < 0.72) {
          return 1.55 * THREE.MathUtils.clamp(0.72 / safeAspect, 1.0, 1.38);
        }
        if (safeAspect >= 1.25) {
          return 1.50;
        }
        return 1.55;
      }
    },
    []
  );

  // Base dynamic offsets calculated from model skeleton & bounding box
  const basePosYRef = useRef<number>(-0.86);
  const baseScaleRef = useRef<number>(1.0);
  const userAdjustRef = useRef({ height: 0, scale: 1.0 });
  const containerAspectRef = useRef<number>(1.0);
  const cameraFramingRef = useRef<'full' | 'portrait'>('full');
  const hasManualZoomRef = useRef<boolean>(false);
  const cameraDistanceRef = useRef<number>(2.75);
  const targetCameraDistanceRef = useRef<number>(2.75);
  const targetCameraPosYRef = useRef<number>(-0.06);

  useEffect(() => {
    userAdjustRef.current = { height: userHeightOffset, scale: userScaleMultiplier };
  }, [userHeightOffset, userScaleMultiplier]);

  // Update target camera framing preset responsively
  useEffect(() => {
    cameraFramingRef.current = cameraFraming;
    hasManualZoomRef.current = false;
    targetCameraDistanceRef.current = getResponsiveCameraDistance(
      cameraFraming,
      containerAspectRef.current
    );
    if (cameraFraming === 'full') {
      targetCameraPosYRef.current = -0.06;
      setUserHeightOffset(0);
    } else {
      targetCameraPosYRef.current = 0.38;
    }
  }, [cameraFraming, getResponsiveCameraDistance]);

  // Ref to store latest animation and emotion properties
  const animStateRef = useRef({
    emotion,
    viseme,
    visemeOpenness,
    isTalking,
    isListening,
    isThinking,
    isPlayingMusic,
    isDancing,
    activeStance,
    osStageMode,
    osStagePose,
    overlayWalkDir,
    overlayPose,
  });

  useEffect(() => {
    animStateRef.current = {
      emotion,
      viseme,
      visemeOpenness,
      isTalking,
      isListening,
      isThinking,
      isPlayingMusic,
      isDancing,
      activeStance,
      osStageMode,
      osStagePose,
      overlayWalkDir,
      overlayPose,
    };
  }, [
    emotion,
    viseme,
    visemeOpenness,
    isTalking,
    isListening,
    isThinking,
    isPlayingMusic,
    isDancing,
    activeStance,
    osStageMode,
    osStagePose,
    overlayWalkDir,
    overlayPose,
  ]);

  // Three.js References
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const pedestalGroupRef = useRef<THREE.Group | null>(null);
  const lightsRef = useRef<{
    hemi: THREE.HemisphereLight;
    ambient: THREE.AmbientLight;
    key: THREE.DirectionalLight;
    cyanFill: THREE.PointLight;
    pinkRim: THREE.PointLight;
    topSpot: THREE.SpotLight;
  } | null>(null);
  const currentVrmRef = useRef<VRM | null>(null);
  const clockRef = useRef<THREE.Clock>(new THREE.Clock());
  const mousePosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const isDraggingRef = useRef<boolean>(false);
  const dragStartRef = useRef<{ x: number; y: number; rotY: number }>({ x: 0, y: 0, rotY: 0 });
  const targetRotationYRef = useRef<number>(0);
  const defaultRotationYRef = useRef<number>(Math.PI);
  const raycasterRef = useRef<THREE.Raycaster>(new THREE.Raycaster());

  // Transient Physical Reaction Triggers & Facial Nuance Caches
  const physicalReactionRef = useRef<{
    type: 'none' | FacialActionType;
    startTime: number;
    duration: number;
  }>({
    type: 'none',
    startTime: 0,
    duration: 0,
  });

  // Track pending, active, and loaded URLs cleanly (StrictMode & fast-switch safe)
  const pendingLoadRef = useRef<string | File | null>(null);
  const loadedUrlRef = useRef<string | null>(null);
  const isMountedRef = useRef<boolean>(true);
  const activeLoadIdRef = useRef<number>(0);
  const cancelInflightRef = useRef<(() => void) | null>(null);
  const isSoftwareGlRef = useRef<boolean>(false);
  const suppressNextCustomUrlRef = useRef<boolean>(false);
  const cheekOverlayRef = useRef<CheekBlushHandle | null>(null);
  const faceMorphTargetsRef = useRef<FaceMorphMap>({});
  const nuanceStateRef = useRef<Record<string, number>>({});
  const blushAfterglowRef = useRef<{ level: number; decayAt: number }>({ level: 0, decayAt: 0 });
  const blushStateRef = useRef<{ glow: number; lines: number; bridge: number }>({
    glow: 0,
    lines: 0,
    bridge: 0,
  });

  const disposeCheekOverlays = useCallback(() => {
    const handle = cheekOverlayRef.current;
    if (!handle) return;
    handle.group.parent?.remove(handle.group);
    handle.geometries.forEach((g) => g.dispose());
    handle.textures.forEach((t) => t.dispose());
    handle.glowMat.dispose();
    handle.linesMat.dispose();
    handle.bridgeMat.dispose();
    cheekOverlayRef.current = null;
  }, []);

  // Spawn visual reaction particle
  const spawnReactionParticle = useCallback((x: number, y: number, icon: string, color: string) => {
    const newP: FloatingReactionParticle = {
      id: Date.now() + Math.random(),
      x,
      y,
      icon,
      color,
    };
    setParticles((prev) => [...prev.slice(-6), newP]);
    window.setTimeout(() => {
      if (!isMountedRef.current) return;
      setParticles((prev) => prev.filter((p) => p.id !== newP.id));
    }, 1200);
  }, []);

  const suppressedEmotionRef = useRef<EmotionType | null>(null);
  const exprStateRef = useRef<Record<string, number>>({});
  const lastExternalActionIdRef = useRef<number | null>(null);

  // Trigger Physical & Facial Reaction (constant identity across re-renders)
  const lastPhysicalTriggerRef = useRef<{ type: string; time: number }>({ type: '', time: 0 });
  const triggerPhysicalReaction = useCallback(
    (
      type: FacialActionType,
      x?: number,
      y?: number,
      customText?: string,
      options?: { silent?: boolean }
    ) => {
      const now = performance.now() / 1000;
      if (
        lastPhysicalTriggerRef.current.type === type &&
        now - lastPhysicalTriggerRef.current.time < 0.25
      ) {
        return;
      }
      lastPhysicalTriggerRef.current = { type, time: now };
      let dur = 1.8;
      let text = customText || '';
      let soundType: 'headpat' | 'poke' | 'knock' | 'blush' | 'giggle' | 'pout' | null = 'giggle';
      let blushBoost = 0;

      if (type === 'pat') {
        dur = 2.0;
        text = text || 'That head pat feels so warm!';
        soundType = null; // App.tsx plays 'headpat' inside onHeadPat
        blushBoost = 0.75;
        suppressedEmotionRef.current = 'love';
        onHeadPatRef.current();
      } else if (type === 'poke_left' || type === 'poke_right') {
        dur = 1.6;
        text = text || 'My cheek is soft, isn’t it?';
        soundType = null; // App.tsx plays 'poke' inside onCheekPoke
        blushBoost = 0.65;
        suppressedEmotionRef.current = 'pout';
        onCheekPokeRef.current();
      } else if (type === 'knock') {
        dur = 1.8;
        text = text || 'I can see you clearly through the glass!';
        soundType = 'knock';
        blushBoost = 0.25;
      } else if (type === 'shy') {
        dur = 2.6;
        text = text || 'Staring so closely makes me blush...';
        soundType = 'blush';
        blushBoost = 0.86;
      } else if (type === 'wave') {
        dur = 1.9;
        text = text || 'Welcome back!';
        soundType = 'giggle';
        blushBoost = 0.25;
      } else if (type === 'angry') {
        dur = 2.4;
        text = text || 'Don’t tease me like that!';
        soundType = 'pout';
        blushBoost = 0.52;
      } else if (type === 'embarrassed') {
        dur = 2.7;
        text = text || 'Stop saying things like that, my face is burning...';
        soundType = 'blush';
        blushBoost = 1.0;
      } else if (type === 'love') {
        dur = 2.4;
        text = text || 'You make my heart race so fast!';
        soundType = 'blush';
        blushBoost = 0.78;
      } else if (type === 'wink') {
        dur = 1.25;
        text = text || 'Gotcha! Did that make your heart skip?';
        soundType = 'giggle';
        blushBoost = 0.42;
      } else if (type === 'surprised') {
        dur = 1.9;
        text = text || 'Wait, seriously?';
        soundType = 'knock';
        blushBoost = 0.30;
      } else if (type === 'excited') {
        dur = 2.1;
        text = text || 'That sounds amazing!';
        soundType = 'giggle';
        blushBoost = 0.38;
      } else if (type === 'crying') {
        dur = 2.4;
        text = text || 'Don’t make me tear up like that...';
        soundType = null;
        blushBoost = 0.30;
      }

      if (blushBoost > 0) {
        blushAfterglowRef.current = {
          level: Math.max(blushAfterglowRef.current.level, blushBoost),
          decayAt: now + 5.5,
        };
      }

      if (soundType && !options?.silent) {
        audioEngine.playSoundEffect(soundType);
      }

      setReactionText(text);
      physicalReactionRef.current = {
        type,
        startTime: now,
        duration: dur,
      };

      window.setTimeout(() => {
        if (!isMountedRef.current) return;
        setReactionText((prev) => (prev === text ? null : prev));
      }, dur * 1000 + 400);
    },
    [spawnReactionParticle]
  );

  // Auto-trigger facial + body reaction when emotion prop transitions
  const lastEmotionRef = useRef<EmotionType>(emotion);
  useEffect(() => {
    if (lastEmotionRef.current !== emotion) {
      lastEmotionRef.current = emotion;
      if (suppressedEmotionRef.current === emotion) {
        suppressedEmotionRef.current = null;
        return;
      }
      suppressedEmotionRef.current = null;
      if (emotion === 'embarrassed') {
        triggerPhysicalReaction('embarrassed', 50, 44);
      } else if (emotion === 'blush' || emotion === 'shy') {
        triggerPhysicalReaction('shy', 50, 48);
      } else if (emotion === 'love') {
        triggerPhysicalReaction('love', 50, 42);
      } else if (emotion === 'wink' || emotion === 'smug') {
        triggerPhysicalReaction('wink', 50, 42);
      } else if (emotion === 'excited') {
        triggerPhysicalReaction('excited', 50, 40);
      } else if (emotion === 'surprised') {
        triggerPhysicalReaction('surprised', 50, 40);
      } else if (emotion === 'crying') {
        triggerPhysicalReaction('crying', 50, 46);
      } else if (emotion === 'angry' || emotion === 'pout') {
        triggerPhysicalReaction('angry', 50, 35);
      }
    }
  }, [emotion, triggerPhysicalReaction]);

  // External reaction triggers from parent HUD / voice engine (strictly once per unique action id)
  useEffect(() => {
    if (!externalAction) return;
    if (lastExternalActionIdRef.current === externalAction.id) return;
    lastExternalActionIdRef.current = externalAction.id;
    triggerPhysicalReaction(externalAction.type, undefined, undefined, undefined, {
      silent: externalAction.silent,
    });
  }, [externalAction, triggerPhysicalReaction]);

  useEffect(() => {
    if (externalCameraFraming) {
      setCameraFraming(externalCameraFraming);
    }
  }, [externalCameraFraming]);

  useEffect(() => {
    if (externalCameraResetId && externalCameraResetId > 0) {
      hasManualZoomRef.current = false;
      setUserHeightOffset(0);
      setUserScaleMultiplier(1.0);
      targetRotationYRef.current = defaultRotationYRef.current;
      targetCameraDistanceRef.current = getResponsiveCameraDistance(
        'full',
        containerAspectRef.current
      );
      targetCameraPosYRef.current = -0.06;
      setCameraFraming('full');
    }
  }, [externalCameraResetId, getResponsiveCameraDistance]);

  // Sync pedestal visibility & studio lighting dynamically when theme changes
  useEffect(() => {
    if (pedestalGroupRef.current) {
      pedestalGroupRef.current.visible = showFloorProjector && !osStageMode;
    }
    if (lightsRef.current) {
      const isOverlayEnv =
        typeof window !== 'undefined' &&
        (document.documentElement.classList.contains('android-overlay-transparent') ||
          new URLSearchParams(window.location.search).get('overlay') === 'true');
      const useBalancedStudio = isLightStudio || isOverlayEnv;
      if (useBalancedStudio) {
        lightsRef.current.hemi.color.setHex(0xf2f4ff);
        lightsRef.current.hemi.groundColor.setHex(0xbfa8c8);
        lightsRef.current.hemi.intensity = isOverlayEnv ? 0.56 : 0.62;
        lightsRef.current.ambient.intensity = isOverlayEnv ? 0.24 : 0.30;
        lightsRef.current.key.intensity = isOverlayEnv ? 1.42 : 1.55;
        lightsRef.current.key.color.setHex(0xfff2e6);
        lightsRef.current.cyanFill.intensity = isOverlayEnv ? 0.24 : 0.30;
        lightsRef.current.cyanFill.color.setHex(0xcfe4ff);
        lightsRef.current.pinkRim.intensity = isOverlayEnv ? 0.72 : 0.82;
        lightsRef.current.pinkRim.color.setHex(0xffd4e6);
        lightsRef.current.topSpot.intensity = isOverlayEnv ? 0.22 : 0.32;
        lightsRef.current.topSpot.color.setHex(0xfff6ee);
      } else {
        lightsRef.current.hemi.color.setHex(0xcbe8ff);
        lightsRef.current.hemi.groundColor.setHex(0x3f2954);
        lightsRef.current.hemi.intensity = 0.62;
        lightsRef.current.ambient.intensity = 0.34;
        lightsRef.current.key.intensity = 1.78;
        lightsRef.current.key.color.setHex(0xfff4ea);
        lightsRef.current.cyanFill.intensity = 1.45;
        lightsRef.current.cyanFill.color.setHex(0x38bdf8);
        lightsRef.current.pinkRim.intensity = 2.00;
        lightsRef.current.pinkRim.color.setHex(0xf472b6);
        lightsRef.current.topSpot.intensity = 1.55;
        lightsRef.current.topSpot.color.setHex(0xec4899);
      }
    }
  }, [showFloorProjector, isLightStudio, osStageMode]);

  // Smoothly Interpolated Expression & Lip-Sync Controller (prevents VRM0 mouth-stacking & snappy jumps)
  const updateVRMExpressions = useCallback(
    (vrm: VRM, em: EmotionType, v: VisemeType, openness: number, dt: number, blinkOverride: number) => {
      if (!vrm.expressionManager) return;

      const reaction = physicalReactionRef.current;
      const now = performance.now() / 1000;
      const isReacting = reaction.type !== 'none' && now - reaction.startTime < reaction.duration;

      const targets: Record<string, number> = {
        happy: 0,
        angry: 0,
        sad: 0,
        relaxed: 0,
        surprised: 0,
        Surprised: 0,
        aa: 0,
        ih: 0,
        ou: 0,
        ee: 0,
        oh: 0,
        blink: 0,
        blinkLeft: 0,
        blinkRight: 0,
        neutral: 0,
      };

      const hasGranularBrows = (faceMorphTargetsRef.current.brwAngry?.length ?? 0) > 0;

      if (isReacting) {
        switch (reaction.type) {
          case 'pat':
            targets.happy = 0.44;
            break;
          case 'poke_left':
          case 'poke_right':
            targets.surprised = 0.22;
            targets.Surprised = 0.22;
            break;
          case 'knock':
            targets.surprised = 0.34;
            targets.Surprised = 0.34;
            break;
          case 'shy':
            // Soft bashful eyes & small shy smile, keeping eyes bright and clear
            targets.happy = 0.14;
            targets.blink = 0.10;
            break;
          case 'embarrassed':
            // Deep rosy blush & shy averted gaze without distorting eyes
            targets.blink = 0.12;
            break;
          case 'love':
            targets.happy = 0.46;
            break;
          case 'wink':
            targets.happy = 0.24;
            targets.blinkRight = 0.92;
            break;
          case 'surprised':
            targets.surprised = 0.38;
            targets.Surprised = 0.38;
            break;
          case 'excited':
            targets.happy = 0.56;
            break;
          case 'crying':
            targets.sad = 0.46;
            break;
          case 'wave':
            targets.happy = 0.46;
            break;
          case 'angry':
            // On VRoid models with granular brow/mouth morphs, avoid Fcl_ALL_Angry (which squashes eyes!)
            targets.angry = hasGranularBrows ? 0 : 0.28;
            break;
        }
      } else {
        switch (em) {
          case 'happy':
            targets.happy = 0.38;
            break;
          case 'excited':
            targets.happy = 0.52;
            break;
          case 'love':
            targets.happy = 0.42;
            break;
          case 'blush':
          case 'shy':
            targets.happy = 0.12;
            targets.blink = 0.10;
            break;
          case 'embarrassed':
            targets.blink = 0.12;
            break;
          case 'pout':
          case 'angry':
            targets.angry = hasGranularBrows ? 0 : 0.24;
            break;
          case 'surprised':
            targets.surprised = 0.36;
            targets.Surprised = 0.36;
            break;
          case 'wink':
          case 'smug':
            targets.happy = 0.28;
            // Only shut right eye during explicit active wink reaction — never stick in steady state!
            targets.blinkRight = 0;
            break;
          case 'sleepy':
            targets.relaxed = 0.30;
            targets.blink = 0.62;
            break;
          case 'crying':
            targets.sad = 0.44;
            break;
          case 'thinking':
            targets.relaxed = 0.16;
            break;
          case 'neutral':
          default:
            targets.neutral = 0.15;
            break;
        }
      }

      // Viseme Lip-sync (aggressively attenuate Joy/Surprised during vowel opening so jaw never over-stretches)
      const amt = Math.min(0.68, Math.max(0, openness));
      if (amt > 0.04 && v !== 'rest' && v !== 'smile') {
        const mouthGuard = Math.max(0.15, 1 - amt * 1.15);
        targets.happy *= mouthGuard;
        targets.surprised *= Math.max(0.25, 1 - amt * 0.9);
        targets.Surprised *= Math.max(0.25, 1 - amt * 0.9);
      } else if (
        (isReacting && reaction.type === 'angry') ||
        (!isReacting && (em === 'pout' || em === 'angry'))
      ) {
        // Subtle pursed 'ou' pucker for an unmistakable cute pout
        targets.ou = Math.max(targets.ou, 0.22);
      }
      switch (v) {
        case 'aa':
          targets.aa = amt;
          break;
        case 'ih':
          targets.ih = amt;
          break;
        case 'ou':
          targets.ou = amt;
          break;
        case 'ee':
          targets.ee = amt;
          break;
        case 'oh':
          targets.oh = amt;
          break;
        case 'smile':
          targets.happy = Math.max(targets.happy, 0.40);
          break;
        case 'pout':
          targets.ou = Math.max(targets.ou, Math.max(0.22, amt * 0.45));
          break;
        case 'rest':
        default:
          break;
      }

      // Heavy drowsy eyelids synchronized directly to the 5.5s sleepyhead nod-off & catch cycle
      if (animStateRef.current.overlayPose === 'sleepy' && !isReacting) {
        const tSec = clockRef.current.getElapsedTime();
        const nodCycle = tSec % 5.5;
        const nodProgress =
          nodCycle < 3.6
            ? Math.pow(nodCycle / 3.6, 1.8)
            : Math.max(0, 1 - (nodCycle - 3.6) / 0.55);
        const flutter = 0.06 * Math.sin(tSec * 2.4);
        const targetDroop = THREE.MathUtils.clamp(0.36 + nodProgress * 0.56 + flutter, 0.28, 0.94);
        targets.blink = Math.max(targets.blink, targetDroop);
        targets.relaxed = Math.max(targets.relaxed, 0.34 + nodProgress * 0.14);
      }

      // Natural infrequent blink only during calm/neutral/happy open-eyed frames (never during active wink/shy/embarrassed/sleepy/reactions)
      const suppressBlink =
        isReacting ||
        em === 'wink' ||
        em === 'shy' ||
        em === 'blush' ||
        em === 'embarrassed' ||
        em === 'sleepy' ||
        animStateRef.current.overlayPose === 'sleepy' ||
        targets.happy >= 0.30 ||
        targets.surprised >= 0.25;
      if (!suppressBlink && blinkOverride > 0.01 && targets.blink < blinkOverride) {
        targets.blink = blinkOverride;
      }

      const exprCache = exprStateRef.current;
      const emotionAlpha = 1 - Math.exp(-13.0 * dt);
      const visemeOpenAlpha = 1 - Math.exp(-24.0 * dt);
      const visemeCloseAlpha = 1 - Math.exp(-16.0 * dt);
      const blinkAlpha = 1 - Math.exp(-22.0 * dt);

      Object.keys(targets).forEach((key) => {
        const prev = exprCache[key] ?? 0;
        const targetVal = targets[key];
        const isViseme =
          key === 'aa' || key === 'ih' || key === 'ou' || key === 'ee' || key === 'oh';
        const isBlink = key === 'blink' || key === 'blinkLeft' || key === 'blinkRight';
        const alpha = isBlink
          ? blinkAlpha
          : isViseme
            ? targetVal > prev
              ? visemeOpenAlpha
              : visemeCloseAlpha
            : emotionAlpha;
        const next = THREE.MathUtils.lerp(prev, targetVal, alpha);
        exprCache[key] = next;
        try {
          vrm.expressionManager?.setValue(key as VRMExpressionPresetName, next);
        } catch {
          // ignore unsupported preset names per model
        }
      });
    },
    []
  );

  // Granular Eyebrow/Eye/Mouth Morph Nuances + Head-Attached Red Cheek Blush Controller (runs right after vrm.update)
  const updateFaceNuancesAndBlush = useCallback(
    (em: EmotionType, v: VisemeType, openness: number, dt: number, elapsedTime: number) => {
      const reaction = physicalReactionRef.current;
      const now = performance.now() / 1000;
      const isReacting = reaction.type !== 'none' && now - reaction.startTime < reaction.duration;
      const activeMode = isReacting ? reaction.type : em;

      // 1. Decay voice-triggered afterglow blush smoothly back to emotion baseline
      if (blushAfterglowRef.current.level > 0 && now > blushAfterglowRef.current.decayAt) {
        blushAfterglowRef.current.level = Math.max(0, blushAfterglowRef.current.level - dt * 0.25);
      }

      // 2. Standard anime girl cheek intensity: soft warm baseline glow + wide rosy bloom + delicate deep-blush wisps
      let targetGlow = 0.22;
      let targetLines = 0;
      let targetBridge = 0;

      if (activeMode === 'embarrassed') {
        targetGlow = 0.98;
        targetLines = 0.85;
        targetBridge = 0.85;
      } else if (activeMode === 'shy' || activeMode === 'blush') {
        targetGlow = 0.86;
        targetLines = 0.36;
        targetBridge = 0.28;
      } else if (activeMode === 'love' || activeMode === 'pat') {
        targetGlow = 0.80;
        targetLines = 0.18;
        targetBridge = 0.18;
      } else if (activeMode === 'poke_left' || activeMode === 'poke_right') {
        targetGlow = 0.74;
        targetLines = 0.26;
        targetBridge = 0.15;
      } else if (activeMode === 'pout' || activeMode === 'angry') {
        targetGlow = 0.56;
        targetLines = 0.0;
        targetBridge = 0.0;
      } else if (activeMode === 'wink' || activeMode === 'smug') {
        targetGlow = 0.44;
        targetLines = 0.0;
        targetBridge = 0.0;
      } else if (activeMode === 'excited' || activeMode === 'happy' || activeMode === 'wave') {
        targetGlow = 0.36;
        targetLines = 0.0;
        targetBridge = 0.0;
      } else if (activeMode === 'sleepy' || activeMode === 'crying' || activeMode === 'surprised') {
        targetGlow = 0.32;
        targetLines = 0.0;
        targetBridge = 0.0;
      }

      const afterglow = blushAfterglowRef.current.level;
      if (afterglow > targetGlow) {
        targetGlow = afterglow;
        targetLines = Math.max(targetLines, Math.max(0, (afterglow - 0.55) * 1.4));
        targetBridge = Math.max(targetBridge, Math.max(0, (afterglow - 0.6) * 1.4));
      }

      // Subtle warm flush pulse when deeply embarrassed
      const pulse = targetGlow > 0.68 ? 1 + Math.sin(elapsedTime * 4.2) * 0.05 : 1;
      const blushAlphaRate = 1 - Math.exp(-13.0 * dt);
      blushStateRef.current.glow = THREE.MathUtils.lerp(
        blushStateRef.current.glow,
        THREE.MathUtils.clamp(targetGlow * pulse, 0, 1),
        blushAlphaRate
      );
      blushStateRef.current.lines = THREE.MathUtils.lerp(
        blushStateRef.current.lines,
        THREE.MathUtils.clamp(targetLines * pulse, 0, 1),
        blushAlphaRate
      );
      blushStateRef.current.bridge = THREE.MathUtils.lerp(
        blushStateRef.current.bridge,
        THREE.MathUtils.clamp(targetBridge * pulse, 0, 1),
        blushAlphaRate
      );

      if (cheekOverlayRef.current) {
        const glowVal = blushStateRef.current.glow;
        // Shift softly from warm rosy-pink at rest to deep red when shy/embarrassed
        const deepFactor = THREE.MathUtils.clamp((glowVal - 0.35) / 0.65, 0, 1);
        cheekOverlayRef.current.glowMat.color.setRGB(
          1.0,
          THREE.MathUtils.lerp(1.0, 0.42, deepFactor),
          THREE.MathUtils.lerp(1.0, 0.50, deepFactor)
        );
        cheekOverlayRef.current.glowMat.opacity = glowVal * 0.90;
        cheekOverlayRef.current.linesMat.opacity = blushStateRef.current.lines * 0.58;
        cheekOverlayRef.current.bridgeMat.opacity = blushStateRef.current.bridge * 0.54;
      }

      // 3. Apply Granular Facial Morph Nuances (brows, eye shape, cheek puff, mouth nuances)
      const mouthIdle = openness > 0.05 && v !== 'rest' ? Math.max(0, 1 - openness * 3.2) : 1;
      const nuanceTargets: Record<FaceNuanceKey, number> = {
        brwAngry: 0,
        brwFun: 0,
        brwJoy: 0,
        brwSorrow: 0,
        brwSurprised: 0,
        eyeJoy: 0,
        eyeAngry: 0,
        eyeSorrow: 0,
        eyeSurprised: 0,
        eyeExtra: 0,
        eyeZitome: 0,
        eyeV: 0,
        shockPlane: 0,
        cheekPop: 0,
        cheekBlush: Math.max(targetGlow * 0.95, afterglow),
        mthUp: 0,
        mthDown: 0,
        mthAngry: 0,
        mthFun: 0,
        mthSorrow: 0,
        mthSurprised: 0,
        mthSmall: 0,
        lipW: 0,
      };

      switch (activeMode) {
        case 'embarrassed':
          nuanceTargets.brwSorrow = 0.85; // upturned shy/flustered anime brows
          nuanceTargets.mthDown = 0.25 * mouthIdle;
          nuanceTargets.mthSmall = 0.55 * mouthIdle;
          nuanceTargets.lipW = 0.72 * mouthIdle;
          break;
        case 'shy':
        case 'blush':
          nuanceTargets.brwSorrow = 0.62;
          nuanceTargets.brwFun = 0.28;
          nuanceTargets.mthUp = 0.30 * mouthIdle;
          nuanceTargets.mthFun = 0.32 * mouthIdle;
          break;
        case 'love':
        case 'pat':
          nuanceTargets.brwJoy = 0.65;
          nuanceTargets.eyeExtra = 0.92;  // anime starry eyes on supported models (eye_star)
          break;
        case 'excited':
          nuanceTargets.brwFun = 0.72;
          nuanceTargets.eyeExtra = 0.90;
          break;
        case 'pout':
        case 'angry':
          // Keep eyeAngry=0 so eyes stay open, wide & expressive; furrow brows + puff cheeks + cute pout mouth!
          nuanceTargets.brwAngry = 1.0;
          nuanceTargets.eyeZitome = 0.50;
          nuanceTargets.cheekPop = 0.95;
          nuanceTargets.mthDown = 0.45 * mouthIdle;
          nuanceTargets.mthAngry = 0.78 * mouthIdle;
          nuanceTargets.mthSmall = 0.36 * mouthIdle;
          break;
        case 'poke_left':
        case 'poke_right':
          nuanceTargets.brwSorrow = 0.55;
          nuanceTargets.cheekPop = 0.75;
          nuanceTargets.mthSmall = 0.48 * mouthIdle;
          break;
        case 'wink':
        case 'smug':
          nuanceTargets.brwFun = 0.65;
          nuanceTargets.eyeZitome = activeMode === 'smug' ? 0.45 : 0.0;
          nuanceTargets.mthFun = 0.42 * mouthIdle;
          nuanceTargets.mthUp = 0.34 * mouthIdle;
          nuanceTargets.lipW = 0.72 * mouthIdle;
          break;
        case 'surprised':
        case 'knock':
          nuanceTargets.brwSurprised = 0.78;
          nuanceTargets.shockPlane = 0.55;
          break;
        case 'crying':
          nuanceTargets.brwSorrow = 0.85;
          nuanceTargets.mthSorrow = 0.42 * mouthIdle;
          break;
        case 'sleepy':
          nuanceTargets.brwFun = 0.25;
          nuanceTargets.mthSmall = 0.32 * mouthIdle;
          break;
        case 'thinking':
          nuanceTargets.brwFun = 0.40;
          nuanceTargets.eyeZitome = 0.25;
          break;
      }

      const morphMap = faceMorphTargetsRef.current;
      const nuanceCache = nuanceStateRef.current;
      const alpha = 1 - Math.exp(-9.0 * dt);

      (Object.keys(nuanceTargets) as FaceNuanceKey[]).forEach((key) => {
        const bindings = morphMap[key];
        if (!bindings || bindings.length === 0) return;
        const prev = nuanceCache[key] ?? 0;
        const targetVal = nuanceTargets[key];
        const next = THREE.MathUtils.lerp(prev, targetVal, alpha);
        nuanceCache[key] = next;
        if (next > 0.002 || prev > 0.002) {
          for (const b of bindings) {
            if (b.mesh.morphTargetInfluences && b.index < b.mesh.morphTargetInfluences.length) {
              // Preserve existing expressionManager weight if higher (e.g. eyeJoy)
              const existing = b.mesh.morphTargetInfluences[b.index] ?? 0;
              b.mesh.morphTargetInfluences[b.index] = Math.max(existing, next);
            }
          }
        }
      });
    },
    []
  );

  // Load User VRM Model with caching, StrictMode cancellation, and non-blocking parse
  const loadVRMModel = useCallback(
    async (urlOrFile: string | File) => {
      if (!sceneRef.current) {
        pendingLoadRef.current = urlOrFile;
        return;
      }

      // Cancel any previous in-flight load immediately
      cancelInflightRef.current?.();
      cancelInflightRef.current = null;
      const loadId = ++activeLoadIdRef.current;

      setIsLoadingModel(true);
      setLoadingProgress(8);
      setErrorMessage(null);

      try {
        let arrayBuffer: ArrayBuffer;
        let resourcePath = '/';

        if (typeof urlOrFile === 'string') {
          const lastSlash = urlOrFile.lastIndexOf('/');
          resourcePath = lastSlash >= 0 ? urlOrFile.slice(0, lastSlash + 1) || '/' : '/';

          const handle = loadVrmBufferCached(urlOrFile, (pct) => {
            if (!isMountedRef.current || loadId !== activeLoadIdRef.current) return;
            setLoadingProgress(pct);
          });
          cancelInflightRef.current = handle.cancel;
          arrayBuffer = await handle.promise;
          cancelInflightRef.current = null;
        } else {
          resourcePath = '/';
          setLoadingProgress(40);
          arrayBuffer = await urlOrFile.arrayBuffer();
          if (!isValidGlbBuffer(arrayBuffer)) {
            throw new Error('Selected file is not a valid binary glTF / VRM model.');
          }
          setLoadingProgress(78);
        }

        if (!isMountedRef.current || loadId !== activeLoadIdRef.current || !sceneRef.current) {
          return;
        }

        // Advance UI & yield 1 frame before heavy GLTF binary/texture decoding
        setLoadingProgress(82);
        await nextAnimationFrame();
        if (!isMountedRef.current || loadId !== activeLoadIdRef.current || !sceneRef.current) {
          return;
        }

        const gltf = await parseGlbAsync(arrayBuffer, resourcePath);
        if (!isMountedRef.current || loadId !== activeLoadIdRef.current || !sceneRef.current) {
          // Dispose superseded parsed scene so GPU/CPU resources don't leak
          VRMUtils.deepDispose(gltf.scene);
          return;
        }

        setLoadingProgress(92);
        await nextAnimationFrame();
        if (!isMountedRef.current || loadId !== activeLoadIdRef.current || !sceneRef.current) {
          VRMUtils.deepDispose(gltf.scene);
          return;
        }

        const vrm = gltf.userData?.vrm as VRM | undefined;

        // Clean up previous VRM & cheek blush resources right before attaching the new one
        disposeCheekOverlays();
        faceMorphTargetsRef.current = {};
        nuanceStateRef.current = {};
        if (currentVrmRef.current && sceneRef.current) {
          sceneRef.current.remove(currentVrmRef.current.scene);
          VRMUtils.deepDispose(currentVrmRef.current.scene);
          currentVrmRef.current = null;
        }

        const modelRoot = vrm ? vrm.scene : gltf.scene;
        if (!modelRoot) {
          throw new Error('No valid scene found in 3D model.');
        }

        // Ensure bone world matrices are current so we can repair any NaN boneInverses
        modelRoot.position.set(0, 0, 0);
        modelRoot.scale.set(1, 1, 1);
        modelRoot.updateMatrixWorld(true);

        // Sanitize out-of-range skinIndex sentinels (e.g., 65535 / 0xFFFF in VRoid meshes)
        // and any NaN/Inf values in boneInverses or vertex buffers (< 4ms)
        const sanitizeFloatAttr = (attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined) => {
          if (!attr) return;
          const arr = attr.array as ArrayLike<number> & { [index: number]: number };
          let dirty = false;
          for (let i = 0; i < arr.length; i++) {
            if (!Number.isFinite(arr[i])) {
              arr[i] = 0;
              dirty = true;
            }
          }
          if (dirty) attr.needsUpdate = true;
        };

        modelRoot.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (mesh.isMesh && mesh.geometry) {
            sanitizeFloatAttr(mesh.geometry.getAttribute('position') as THREE.BufferAttribute | undefined);
            sanitizeFloatAttr(mesh.geometry.getAttribute('normal') as THREE.BufferAttribute | undefined);
            sanitizeFloatAttr(mesh.geometry.getAttribute('uv') as THREE.BufferAttribute | undefined);
            const morphAttrs = mesh.geometry.morphAttributes;
            if (morphAttrs) {
              for (const key of Object.keys(morphAttrs)) {
                const list = morphAttrs[key];
                if (Array.isArray(list)) {
                  for (const attr of list) {
                    sanitizeFloatAttr(attr as THREE.BufferAttribute | undefined);
                  }
                }
              }
            }
          }

          const skinned = obj as THREE.SkinnedMesh;
          if (!skinned.isSkinnedMesh || !skinned.geometry || !skinned.skeleton) return;

          const skeleton = skinned.skeleton;
          const boneCount = skeleton.bones.length;
          for (let b = 0; b < boneCount; b++) {
            const inv = skeleton.boneInverses[b];
            const bone = skeleton.bones[b];
            if (inv && inv.elements.some((v) => !Number.isFinite(v))) {
              if (bone) {
                inv.copy(bone.matrixWorld).invert();
              } else {
                inv.identity();
              }
            }
          }

          const skinIndexAttr = skinned.geometry.getAttribute('skinIndex');
          const skinWeightAttr = skinned.geometry.getAttribute('skinWeight');
          if (!skinIndexAttr || boneCount <= 0) return;

          const siArr = skinIndexAttr.array as ArrayLike<number> & { [index: number]: number };
          const swArr = skinWeightAttr
            ? (skinWeightAttr.array as ArrayLike<number> & { [index: number]: number })
            : null;
          let modified = false;
          for (let i = 0; i < siArr.length; i++) {
            const idx = siArr[i];
            if (idx >= boneCount || idx < 0 || !Number.isFinite(idx)) {
              siArr[i] = 0;
              if (swArr && i < swArr.length) swArr[i] = 0;
              modified = true;
            } else if (swArr && i < swArr.length && !Number.isFinite(swArr[i])) {
              swArr[i] = 0;
              modified = true;
            }
          }
          if (swArr && skinWeightAttr && skinWeightAttr.itemSize === 4) {
            for (let i = 0; i + 3 < swArr.length; i += 4) {
              const sum = swArr[i] + swArr[i + 1] + swArr[i + 2] + swArr[i + 3];
              if (!Number.isFinite(sum) || sum <= 0) {
                swArr[i] = 1;
                swArr[i + 1] = 0;
                swArr[i + 2] = 0;
                swArr[i + 3] = 0;
                modified = true;
              }
            }
          }
          if (modified) {
            skinIndexAttr.needsUpdate = true;
            if (skinWeightAttr) skinWeightAttr.needsUpdate = true;
          }

          // Precompute bounding volumes once after sanitizing
          if (!skinned.geometry.boundingSphere) {
            try {
              skinned.computeBoundingSphere();
            } catch {
              // ignore edge cases
            }
          }
        });

        if (vrm) {
          try {
            VRMUtils.rotateVRM0(vrm);
          } catch (e) {
            console.warn('VRM rotation notice:', e);
          }
        }

        // 1. Calculate raw bounds safely (must reject NaN Box3 bounds!)
        modelRoot.updateMatrixWorld(true);

        const isBoxFinite = (b: THREE.Box3): boolean =>
          !b.isEmpty() &&
          Number.isFinite(b.min.x) &&
          Number.isFinite(b.min.y) &&
          Number.isFinite(b.min.z) &&
          Number.isFinite(b.max.x) &&
          Number.isFinite(b.max.y) &&
          Number.isFinite(b.max.z);

        const computeSafeBounds = (root: THREE.Object3D): THREE.Box3 => {
          try {
            const box = new THREE.Box3().setFromObject(root);
            if (isBoxFinite(box)) return box;
          } catch (boundsErr) {
            console.warn('Skinned bounds fallback:', boundsErr);
          }
          const fallbackBox = new THREE.Box3();
          root.traverse((obj) => {
            const mesh = obj as THREE.Mesh;
            if (mesh.isMesh && mesh.geometry) {
              mesh.geometry.computeBoundingBox();
              if (mesh.geometry.boundingBox && isBoxFinite(mesh.geometry.boundingBox)) {
                fallbackBox.union(mesh.geometry.boundingBox);
              }
            }
          });
          if (!isBoxFinite(fallbackBox)) {
            fallbackBox.set(new THREE.Vector3(-0.35, 0, -0.35), new THREE.Vector3(0.35, 1.55, 0.35));
          }
          return fallbackBox;
        };

        const rawBbox = computeSafeBounds(modelRoot);
        const rawSize = rawBbox.getSize(new THREE.Vector3());

        // 2. Intelligent auto-scaling (~1.55m capsule height)
        let autoScale = 1.0;
        if (Number.isFinite(rawSize.y) && rawSize.y > 0.05) {
          autoScale = 1.55 / rawSize.y;
          autoScale = THREE.MathUtils.clamp(autoScale, 0.45, 3.8);
        }
        baseScaleRef.current = autoScale;
        modelRoot.scale.set(autoScale, autoScale, autoScale);
        modelRoot.updateMatrixWorld(true);

        // 3. Ground character feet on platform pedestal
        const scaledBbox = computeSafeBounds(modelRoot);
        const autoPosY = Number.isFinite(scaledBbox.min.y) ? -0.86 - scaledBbox.min.y : -0.86;

        basePosYRef.current = autoPosY;
        modelRoot.position.set(0, autoPosY, 0);

        // 4. Orientation
        const defaultRotY = vrm?.scene ? vrm.scene.rotation.y : 0;
        defaultRotationYRef.current = defaultRotY;
        targetRotationYRef.current = defaultRotY;

        // Reset user offset nudge
        setUserHeightOffset(0);
        setUserScaleMultiplier(1.0);

        // Setup shadows (disabled on software WebGL) and disable frustum culling
        const allowShadows = !isSoftwareGlRef.current;
        const isOverlayActive =
          typeof window !== 'undefined' &&
          (document.documentElement.classList.contains('android-overlay-transparent') ||
            new URLSearchParams(window.location.search).get('overlay') === 'true');

        modelRoot.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            mesh.castShadow = allowShadows;
            mesh.receiveShadow = allowShadows;
            mesh.frustumCulled = false;

            if (mesh.material) {
              const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              for (const rawMat of mats) {
                if (!rawMat || rawMat.userData?.__kiraShadeCalibrated) continue;
                rawMat.userData = rawMat.userData || {};
                rawMat.userData.__kiraShadeCalibrated = true;

                // Studio anime MToon & PBR shading calibration (works cleanly on VRM 0.0, 1.0 & custom VRMs)
                const mAny = rawMat as any;
                const matName = String(rawMat.name || '');
                const isSkin = /(face|skin|body|head|neck|ear|hand|arm|leg)/i.test(matName);
                const isHair = /(hair|bangs|ponytail|twintail|ahoge)/i.test(matName);
                const isEye = /(eye|iris|hitomi|highlight|lash|brow|mouth|tongue|teeth|lip)/i.test(matName);
                const isCloth = /(cloth|tops|bottom|skirt|dress|onepiece|uniform|shirt|jacket|coat|shoe|boot|ribbon|bow|tie|sock|frill|lace|acc|hat|scarf)/i.test(matName);
                const isMetal = /(metal|gold|silver|chrome|button|buckle|zipper|gem|jewel|ring)/i.test(matName);

                if (mAny.isMToonMaterial) {
                  if (mAny.isOutline) {
                    // Crisp, vivid anime cel linework that stays clearly readable on light & dark screens
                    if (typeof mAny.outlineLightingMixFactor === 'number') {
                      mAny.outlineLightingMixFactor = 0.52;
                    }
                    if (mAny.outlineColorFactor && mAny.outlineColorFactor.lerp) {
                      mAny.outlineColorFactor.lerp(
                        new THREE.Color(isSkin ? 0x452d36 : isHair ? 0x2e233a : 0x322b3e),
                        isSkin ? 0.55 : 0.36
                      );
                    }
                  } else if (isEye) {
                    mAny.giEqualizationFactor = 0.78;
                    mAny.shadingToonyFactor = THREE.MathUtils.clamp(mAny.shadingToonyFactor ?? 0.9, 0.78, 0.96);
                    mAny.shadingShiftFactor = THREE.MathUtils.clamp(mAny.shadingShiftFactor ?? -0.02, -0.08, 0.06);
                  } else if (isSkin) {
                    // Warm peach-rose shadow tone with genuine chin/neck/collarbone depth (never chalky white)
                    if (mAny.shadeColorFactor && mAny.shadeColorFactor.lerp) {
                      const luma =
                        mAny.shadeColorFactor.r * 0.299 +
                        mAny.shadeColorFactor.g * 0.587 +
                        mAny.shadeColorFactor.b * 0.114;
                      if (luma < 0.60) {
                        mAny.shadeColorFactor.lerp(new THREE.Color(0xdda8a4), 0.34);
                      } else {
                        mAny.shadeColorFactor.lerp(new THREE.Color(0xdfb0aa), 0.42);
                      }
                    }
                    mAny.shadingToonyFactor = THREE.MathUtils.clamp(mAny.shadingToonyFactor ?? 0.68, 0.58, 0.78);
                    mAny.shadingShiftFactor = THREE.MathUtils.clamp(mAny.shadingShiftFactor ?? -0.06, -0.14, 0.04);
                    mAny.giEqualizationFactor = THREE.MathUtils.clamp(mAny.giEqualizationFactor ?? 0.52, 0.44, 0.58);
                    if (mAny.parametricRimColorFactor) {
                      const rimLuma =
                        mAny.parametricRimColorFactor.r +
                        mAny.parametricRimColorFactor.g +
                        mAny.parametricRimColorFactor.b;
                      if (rimLuma < 0.08) {
                        mAny.parametricRimColorFactor.set(0xffe0d8);
                        mAny.parametricRimFresnelPowerFactor = 6.4;
                        mAny.parametricRimLiftFactor = 0.04;
                        mAny.rimLightingMixFactor = 0.78;
                      }
                    }
                  } else if (isHair) {
                    // Vibrant sculpted anime hair shading with crisp cool-violet depth & preserved matcap sheen
                    if (mAny.shadeColorFactor && mAny.shadeColorFactor.lerp) {
                      const luma =
                        mAny.shadeColorFactor.r * 0.299 +
                        mAny.shadeColorFactor.g * 0.587 +
                        mAny.shadeColorFactor.b * 0.114;
                      if (luma < 0.28) {
                        mAny.shadeColorFactor.lerp(new THREE.Color(0x5c5275), 0.22);
                      } else {
                        mAny.shadeColorFactor.lerp(new THREE.Color(0x9e8cb8), 0.28);
                      }
                    }
                    mAny.shadingToonyFactor = THREE.MathUtils.clamp(mAny.shadingToonyFactor ?? 0.76, 0.66, 0.86);
                    mAny.shadingShiftFactor = THREE.MathUtils.clamp(mAny.shadingShiftFactor ?? -0.08, -0.18, 0.02);
                    mAny.giEqualizationFactor = THREE.MathUtils.clamp(mAny.giEqualizationFactor ?? 0.52, 0.44, 0.60);
                    if (mAny.matcapTexture && mAny.matcapFactor && mAny.matcapFactor.setScalar) {
                      const mcLuma = (mAny.matcapFactor.r + mAny.matcapFactor.g + mAny.matcapFactor.b) / 3;
                      if (mcLuma < 0.55) {
                        mAny.matcapFactor.setScalar(0.75);
                      }
                    }
                    if (mAny.parametricRimColorFactor) {
                      const rimLuma =
                        mAny.parametricRimColorFactor.r +
                        mAny.parametricRimColorFactor.g +
                        mAny.parametricRimColorFactor.b;
                      if (rimLuma < 0.12) {
                        mAny.parametricRimColorFactor.set(0xeadcff);
                        mAny.parametricRimFresnelPowerFactor = 4.4;
                        mAny.parametricRimLiftFactor = 0.08;
                        mAny.rimLightingMixFactor = 0.82;
                      }
                    }
                  } else if (isCloth || isMetal) {
                    // Rich cel fold contrast so white dresses, pleats, socks & lace stay crisp against light pages
                    if (mAny.shadeColorFactor && mAny.shadeColorFactor.lerp) {
                      const luma =
                        mAny.shadeColorFactor.r * 0.299 +
                        mAny.shadeColorFactor.g * 0.587 +
                        mAny.shadeColorFactor.b * 0.114;
                      if (luma < 0.26) {
                        mAny.shadeColorFactor.lerp(new THREE.Color(0x5e6078), 0.20);
                      } else if (luma > 0.88 && !isMetal) {
                        mAny.shadeColorFactor.lerp(new THREE.Color(0xb8c0d8), 0.42);
                      }
                    }
                    mAny.shadingToonyFactor = THREE.MathUtils.clamp(mAny.shadingToonyFactor ?? 0.78, 0.68, 0.88);
                    mAny.shadingShiftFactor = THREE.MathUtils.clamp(mAny.shadingShiftFactor ?? -0.08, -0.18, 0.02);
                    mAny.giEqualizationFactor = THREE.MathUtils.clamp(mAny.giEqualizationFactor ?? 0.50, 0.42, 0.58);
                    if (mAny.parametricRimColorFactor) {
                      const rimLuma =
                        mAny.parametricRimColorFactor.r +
                        mAny.parametricRimColorFactor.g +
                        mAny.parametricRimColorFactor.b;
                      if (rimLuma < 0.10) {
                        mAny.parametricRimColorFactor.set(isMetal ? 0xfff0c4 : 0xe4ecff);
                        mAny.parametricRimFresnelPowerFactor = isMetal ? 3.8 : 5.2;
                        mAny.parametricRimLiftFactor = isMetal ? 0.09 : 0.04;
                        mAny.rimLightingMixFactor = 0.74;
                      }
                    }
                  }
                } else if (rawMat instanceof THREE.MeshStandardMaterial) {
                  // Gentle cohesion pass for custom VRMs using standard PBR materials
                  rawMat.roughness = isSkin
                    ? THREE.MathUtils.clamp(rawMat.roughness, 0.55, 0.82)
                    : isHair
                      ? THREE.MathUtils.clamp(rawMat.roughness, 0.34, 0.65)
                      : rawMat.roughness;
                  rawMat.envMapIntensity = 0.85;
                }

                if (isOverlayActive && rawMat.transparent) {
                  // Porter-Duff Over on alpha prevents transparent layers (eyelashes, brows, blush, hair)
                  // from punching translucent holes into opaque skin/clothes underneath.
                  rawMat.blending = THREE.CustomBlending;
                  rawMat.blendEquation = THREE.AddEquation;
                  rawMat.blendSrc = THREE.SrcAlphaFactor;
                  rawMat.blendDst = THREE.OneMinusSrcAlphaFactor;
                  rawMat.blendEquationAlpha = THREE.AddEquation;
                  rawMat.blendSrcAlpha = THREE.OneFactor;
                  rawMat.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
                }
                rawMat.needsUpdate = true;
              }
            }
          }
        });

        sceneRef.current.add(modelRoot);
        if (vrm) {
          currentVrmRef.current = vrm;
        }
        // Index granular eyebrow/eye/mouth morph targets and attach curved 3D cheek blush overlays
        faceMorphTargetsRef.current = indexFaceMorphTargets(modelRoot);
        const maxAniso = rendererRef.current?.capabilities.getMaxAnisotropy() || 4;
        cheekOverlayRef.current = attachCheekOverlaysToVRM(vrm, modelRoot, maxAniso);

        setIsCustomVRM(typeof urlOrFile !== 'string' || urlOrFile !== DEFAULT_VRM_PATH);

        // Model metadata
        const meta = vrm?.meta as unknown as Record<string, unknown> | undefined;
        if (meta) {
          const modelName =
            (typeof meta.name === 'string' && meta.name) ||
            (typeof meta.title === 'string' && meta.title) ||
            'Kira VRM Avatar';
          const authorName =
            (Array.isArray(meta.authors) && meta.authors.join(', ')) ||
            (typeof meta.author === 'string' && meta.author) ||
            'VRoid Creator';
          const metaVersion =
            (typeof meta.version === 'string' && meta.version) ||
            (typeof meta.vrmVersion === 'string' && meta.vrmVersion) ||
            'VRM 1.0';

          setModelInfo({
            name: modelName,
            author: authorName,
            version: metaVersion,
          });
        }

        // Pre-warm WebGL shaders asynchronously on real GPUs before revealing
        setLoadingProgress(96);
        const renderer = rendererRef.current;
        const camera = cameraRef.current;
        if (
          !isSoftwareGlRef.current &&
          renderer &&
          camera &&
          sceneRef.current &&
          typeof renderer.compileAsync === 'function'
        ) {
          try {
            await Promise.race([
              renderer.compileAsync(sceneRef.current, camera),
              new Promise((resolve) => window.setTimeout(resolve, 1200)),
            ]);
          } catch {
            // ignore shader pre-compile notice
          }
        }

        if (!isMountedRef.current || loadId !== activeLoadIdRef.current) {
          return;
        }

        setLoadingProgress(100);
        await nextAnimationFrame();
        if (!isMountedRef.current || loadId !== activeLoadIdRef.current) {
          return;
        }

        setIsLoadingModel(false);
        setModelLoaded(true);

        window.setTimeout(() => {
          if (isMountedRef.current && loadId === activeLoadIdRef.current) {
            triggerPhysicalReaction('wave');
          }
        }, 180);
      } catch (err: unknown) {
        if (!isMountedRef.current || loadId !== activeLoadIdRef.current) {
          return;
        }
        const message = err instanceof Error ? err.message : String(err);
        if (message.includes('cancelled') || message.includes('superseded') || message.includes('AbortError')) {
          return;
        }
        console.error('Error loading VRM model:', err);
        if (typeof urlOrFile === 'string' && urlOrFile !== DEFAULT_VRM_PATH) {
          loadedUrlRef.current = DEFAULT_VRM_PATH;
          loadVRMModel(DEFAULT_VRM_PATH);
        } else {
          setIsLoadingModel(false);
          setErrorMessage('Failed to load 3D VRM model.');
        }
      }
    },
    [triggerPhysicalReaction]
  );

  // Dedicated Effect for reactive changes to customVrmUrl prop
  useEffect(() => {
    if (suppressNextCustomUrlRef.current) {
      suppressNextCustomUrlRef.current = false;
      loadedUrlRef.current = customVrmUrl || DEFAULT_VRM_PATH;
      return;
    }
    const targetUrl = customVrmUrl || DEFAULT_VRM_PATH;
    if (sceneRef.current && targetUrl !== loadedUrlRef.current) {
      loadedUrlRef.current = targetUrl;
      loadVRMModel(targetUrl);
    }
  }, [customVrmUrl, loadVRMModel]);

  // Initialize Three.js WebGL Scene ONCE on mount
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    isMountedRef.current = true;
    const isSoftwareGl = detectSoftwareWebGL();
    isSoftwareGlRef.current = isSoftwareGl;

    const width = container.clientWidth || 600;
    const height = container.clientHeight || 750;
    const isMobileViewport = width < 768;
    const initialAspect = width / Math.max(1, height);
    containerAspectRef.current = initialAspect;
    const initialDistance = getResponsiveCameraDistance(cameraFramingRef.current, initialAspect);

    // 1. Scene
    const scene = new THREE.Scene();
    sceneRef.current = scene;

    // 2. Camera (Centering character in capsule viewport, near plane 0.01 to prevent facial clipping on zoom)
    const camera = new THREE.PerspectiveCamera(30, initialAspect, 0.01, 50);
    camera.position.set(0, -0.06, initialDistance);
    camera.lookAt(0, -0.06, 0);
    cameraRef.current = camera;
    targetCameraDistanceRef.current = initialDistance;
    cameraDistanceRef.current = initialDistance;
    targetCameraPosYRef.current = -0.06;

    // 3. Renderer (crisp AA + up to 1.5x DPR in overlay; universal alpha-solidify pass makes every VRM 100% opaque)
    const isAndroidOverlayMode =
      typeof window !== 'undefined' &&
      (document.documentElement.classList.contains('android-overlay-transparent') ||
        new URLSearchParams(window.location.search).get('overlay') === 'true');
    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      premultipliedAlpha: true,
      antialias: !isSoftwareGl,
      powerPreference: isAndroidOverlayMode ? 'default' : 'high-performance',
    });
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(
      isSoftwareGl
        ? 1
        : Math.min(window.devicePixelRatio || 1.5, isAndroidOverlayMode ? 1.5 : isMobileViewport ? 1.5 : 2)
    );
    renderer.setSize(width, height, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.opacity = '1';
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = isAndroidOverlayMode ? 0.94 : 1.00;
    renderer.shadowMap.enabled = !isSoftwareGl && !isAndroidOverlayMode;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // Offscreen render target + fullscreen alpha-solidify pass for Android overlay mode.
    // Guarantees alpha=1.0 on every character pixel (built-in or custom VRM) and alpha=0.0 on background,
    // with accurate ACES tone mapping and sRGB output so colors stay bright and vibrant on every mobile GPU.
    let overlayRT: THREE.WebGLRenderTarget | null = null;
    let overlayQuadScene: THREE.Scene | null = null;
    let overlayQuadCamera: THREE.OrthographicCamera | null = null;
    let overlayQuadGeo: THREE.PlaneGeometry | null = null;
    let overlayBlitMat: THREE.ShaderMaterial | null = null;

    if (isAndroidOverlayMode) {
      const bufSize = new THREE.Vector2();
      renderer.getDrawingBufferSize(bufSize);
      const rtW = Math.max(1, Math.round(bufSize.x));
      const rtH = Math.max(1, Math.round(bufSize.y));
      let rtSamples = 0;
      if (renderer.capabilities.isWebGL2) {
        try {
          const gl = renderer.getContext() as WebGL2RenderingContext;
          const maxSamples = Number(gl.getParameter(gl.MAX_SAMPLES)) || 0;
          rtSamples = Math.min(4, maxSamples);
        } catch {
          rtSamples = 0;
        }
      }
      overlayRT = new THREE.WebGLRenderTarget(rtW, rtH, {
        format: THREE.RGBAFormat,
        type: THREE.UnsignedByteType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: true,
        stencilBuffer: false,
        samples: rtSamples,
      });
      overlayQuadScene = new THREE.Scene();
      overlayQuadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      overlayQuadGeo = new THREE.PlaneGeometry(2, 2);
      overlayBlitMat = new THREE.ShaderMaterial({
        uniforms: {
          tScene: { value: overlayRT.texture },
          uTexelSize: { value: new THREE.Vector2(1 / rtW, 1 / rtH) },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = vec4(position.xy, 0.0, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D tScene;
          uniform vec2 uTexelSize;
          varying vec2 vUv;
          void main() {
            vec4 c = texture2D(tScene, vUv);
            if (c.a >= 0.08) {
              float outAlpha = c.a >= 0.28 ? 1.0 : smoothstep(0.08, 0.28, c.a);
              vec3 linearRgb = clamp(c.rgb / max(c.a, 0.12), 0.0, 4.0);
              gl_FragColor = vec4(linearRgb, 1.0);
              #include <tonemapping_fragment>
              #include <colorspace_fragment>
              // Subtle saturation & midtone contrast boost so pale anime colors stay vivid & crisp
              float luma = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
              gl_FragColor.rgb = clamp(mix(vec3(luma), gl_FragColor.rgb, 1.24), 0.0, 1.0);
              gl_FragColor.rgb = clamp(pow(gl_FragColor.rgb, vec3(1.16)), 0.0, 1.0);
              gl_FragColor.rgb *= outAlpha;
              gl_FragColor.a = outAlpha;
              return;
            }
            // Delicate soft dark outer contour around silhouette so white dresses/hair pop off bright pages
            vec2 o = uTexelSize * 1.65;
            float nA = max(
              max(texture2D(tScene, vUv + vec2(o.x, 0.0)).a, texture2D(tScene, vUv - vec2(o.x, 0.0)).a),
              max(texture2D(tScene, vUv + vec2(0.0, o.y)).a, texture2D(tScene, vUv - vec2(0.0, o.y)).a)
            );
            if (nA > 0.25) {
              float edgeA = smoothstep(0.25, 0.9, nA) * 0.36;
              gl_FragColor = vec4(vec3(0.11, 0.10, 0.18) * edgeA, edgeA);
              return;
            }
            discard;
          }
        `,
        transparent: false,
        depthTest: false,
        depthWrite: false,
        blending: THREE.NoBlending,
      });
      const quadMesh = new THREE.Mesh(overlayQuadGeo, overlayBlitMat);
      quadMesh.frustumCulled = false;
      overlayQuadScene.add(quadMesh);
    }

    container.innerHTML = '';
    renderer.domElement.id = 'vrm-canvas';
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      setErrorMessage('3D graphics context paused. Restoring...');
    };
    const handleContextRestored = () => {
      setErrorMessage(null);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    // 4. Sculpted 3-Point + Hemisphere Anime Studio Lighting
    const useBalancedStudioInit = isLightStudio || isAndroidOverlayMode;
    const hemiLight = new THREE.HemisphereLight(
      useBalancedStudioInit ? 0xf2f4ff : 0xcbe8ff,
      useBalancedStudioInit ? 0xbfa8c8 : 0x3f2954,
      isAndroidOverlayMode ? 0.56 : useBalancedStudioInit ? 0.62 : 0.62
    );
    scene.add(hemiLight);

    const ambientLight = new THREE.AmbientLight(
      0xffffff,
      isAndroidOverlayMode ? 0.24 : useBalancedStudioInit ? 0.30 : 0.34
    );
    scene.add(ambientLight);

    const shadowMapDim = isMobileViewport ? 512 : 1024;
    const mainKeyLight = new THREE.DirectionalLight(
      useBalancedStudioInit ? 0xfff2e6 : 0xfff4ea,
      isAndroidOverlayMode ? 1.42 : useBalancedStudioInit ? 1.55 : 1.78
    );
    mainKeyLight.position.set(1.6, 2.5, 2.4);
    mainKeyLight.castShadow = !isSoftwareGl && !isAndroidOverlayMode;
    mainKeyLight.shadow.mapSize.width = shadowMapDim;
    mainKeyLight.shadow.mapSize.height = shadowMapDim;
    mainKeyLight.shadow.camera.near = 0.5;
    mainKeyLight.shadow.camera.far = 9.0;
    mainKeyLight.shadow.camera.left = -1.6;
    mainKeyLight.shadow.camera.right = 1.6;
    mainKeyLight.shadow.camera.top = 1.8;
    mainKeyLight.shadow.camera.bottom = -1.4;
    mainKeyLight.shadow.bias = -0.0006;
    mainKeyLight.shadow.normalBias = 0.018;
    scene.add(mainKeyLight);

    const cyanFill = new THREE.PointLight(
      useBalancedStudioInit ? 0xcfe4ff : 0x38bdf8,
      isAndroidOverlayMode ? 0.24 : useBalancedStudioInit ? 0.30 : 1.45,
      10
    );
    cyanFill.position.set(-1.9, 1.15, 1.45);
    scene.add(cyanFill);

    const pinkRim = new THREE.PointLight(
      useBalancedStudioInit ? 0xffd4e6 : 0xf472b6,
      isAndroidOverlayMode ? 0.72 : useBalancedStudioInit ? 0.82 : 2.00,
      10
    );
    pinkRim.position.set(1.5, 1.75, -1.9);
    scene.add(pinkRim);

    const topSpot = new THREE.SpotLight(
      useBalancedStudioInit ? 0xfff6ee : 0xec4899,
      isAndroidOverlayMode ? 0.22 : useBalancedStudioInit ? 0.32 : 1.55,
      8,
      Math.PI / 4,
      0.65
    );
    topSpot.position.set(0, 3.0, 0.4);
    topSpot.target.position.set(0, 0.3, 0);
    scene.add(topSpot);
    scene.add(topSpot.target);

    lightsRef.current = {
      hemi: hemiLight,
      ambient: ambientLight,
      key: mainKeyLight,
      cyanFill,
      pinkRim,
      topSpot,
    };

    // 5. 2099 Holographic Platform Pedestal (Multi-ring & Cyber grid)
    const pedestalGroup = new THREE.Group();
    pedestalGroup.position.y = -0.92;
    pedestalGroup.visible = showFloorProjector;
    pedestalGroupRef.current = pedestalGroup;

    const floorGeo = new THREE.CircleGeometry(1.05, 32);
    const floorMat = new THREE.MeshBasicMaterial({
      color: 0x06b6d4,
      transparent: true,
      opacity: 0.16,
      wireframe: true,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    pedestalGroup.add(floorMesh);

    const outerRingGeo = new THREE.RingGeometry(0.95, 1.02, 48);
    const outerRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
    });
    const outerRingMesh = new THREE.Mesh(outerRingGeo, outerRingMat);
    outerRingMesh.rotation.x = -Math.PI / 2;
    pedestalGroup.add(outerRingMesh);

    const innerRingGeo = new THREE.RingGeometry(0.65, 0.7, 32);
    const innerRingMat = new THREE.MeshBasicMaterial({
      color: 0xec4899,
      transparent: true,
      opacity: 0.5,
      side: THREE.DoubleSide,
    });
    const innerRingMesh = new THREE.Mesh(innerRingGeo, innerRingMat);
    innerRingMesh.rotation.x = -Math.PI / 2;
    pedestalGroup.add(innerRingMesh);

    scene.add(pedestalGroup);

    // 6. Resize Observer (debounced with requestAnimationFrame + responsive reframing)
    let resizeReqId: number | null = null;
    const resizeObserver = new ResizeObserver((entries) => {
      if (resizeReqId !== null) {
        cancelAnimationFrame(resizeReqId);
      }
      resizeReqId = requestAnimationFrame(() => {
        if (!container || !rendererRef.current || !cameraRef.current) return;
        const entry = entries[0];
        const w = entry ? Math.round(entry.contentRect.width) : container.clientWidth;
        const h = entry ? Math.round(entry.contentRect.height) : container.clientHeight;
        if (w <= 0 || h <= 0) return;

        const aspect = w / h;
        containerAspectRef.current = aspect;
        cameraRef.current.aspect = aspect;
        cameraRef.current.updateProjectionMatrix();
        rendererRef.current.setSize(w, h, false);
        if (overlayRT) {
          const bs = new THREE.Vector2();
          rendererRef.current.getDrawingBufferSize(bs);
          const rw = Math.max(1, Math.round(bs.x));
          const rh = Math.max(1, Math.round(bs.y));
          overlayRT.setSize(rw, rh);
          if (overlayBlitMat?.uniforms?.uTexelSize) {
            overlayBlitMat.uniforms.uTexelSize.value.set(1 / rw, 1 / rh);
          }
        }

        if (!hasManualZoomRef.current) {
          targetCameraDistanceRef.current = getResponsiveCameraDistance(
            cameraFramingRef.current,
            aspect
          );
        }
      });
    });
    resizeObserver.observe(container);

    // 7. Animation & Render Loop with Lifelike Quaternion Kinematics Engine
    let animationFrameId: number;
    let blinkTimer = 3.8;
    let blinkElapsed = 0;
    let isBlinkingNow = false;
    let pendingDoubleBlink = false;
    let saccadeTimer = 0;
    let saccadeOffset = { x: 0, y: 0 };
    let smoothedSpeechEnergy = 0;

    // Reusable Three.js scratch math objects to prevent GC pauses
    const _vU = new THREE.Vector3();
    const _vBend = new THREE.Vector3();
    const _ex = new THREE.Vector3();
    const _ey = new THREE.Vector3();
    const _ez = new THREE.Vector3();
    const _basisMat = new THREE.Matrix4();
    const _qUpper = new THREE.Quaternion();
    const _qLower = new THREE.Quaternion();
    const _qHand = new THREE.Quaternion();
    const _qTmp = new THREE.Quaternion();
    const _eulerTmp = new THREE.Euler();
    const _axisY = new THREE.Vector3(0, 1, 0);
    const _lookAtTarget = new THREE.Vector3();

    type FingerPose = 'relaxed' | 'open' | 'wave' | 'pointChin' | 'clasp' | 'fist' | 'pinch' | 'hairBrush';

    interface ArmPoseSpec {
      upperDir: [number, number, number]; // Character space: +X=viewerRight(charLeft), +Y=up, +Z=forward
      bendDir: [number, number, number];  // Character space hinge bend direction
      elbowBend: number;                  // Radians [0..2.2]
      palmForwardTwist: number;           // Longitudinal forearm/wrist twist around arm axis
      wristCurl: number;                  // + flexes palm inward
      wristSweep: number;                 // + swings hand toward thumb side
      fingers: FingerPose;
    }

    const lerpNum = THREE.MathUtils.lerp;
    const lerpVec3 = (
      a: [number, number, number],
      b: [number, number, number],
      t: number
    ): [number, number, number] => [
      lerpNum(a[0], b[0], t),
      lerpNum(a[1], b[1], t),
      lerpNum(a[2], b[2], t),
    ];

    const lerpArmSpec = (a: ArmPoseSpec, b: ArmPoseSpec, t: number): ArmPoseSpec => ({
      upperDir: lerpVec3(a.upperDir, b.upperDir, t),
      bendDir: lerpVec3(a.bendDir, b.bendDir, t),
      elbowBend: lerpNum(a.elbowBend, b.elbowBend, t),
      palmForwardTwist: lerpNum(a.palmForwardTwist, b.palmForwardTwist, t),
      wristCurl: lerpNum(a.wristCurl, b.wristCurl, t),
      wristSweep: lerpNum(a.wristSweep, b.wristSweep, t),
      fingers: t > 0.5 ? b.fingers : a.fingers,
    });

    const dampQuat = (
      node: THREE.Object3D | null | undefined,
      target: THREE.Quaternion,
      speed: number,
      dt: number
    ) => {
      if (!node) return;
      const alpha = 1 - Math.exp(-speed * dt);
      node.quaternion.slerp(target, alpha);
    };

    const dampEuler = (
      node: THREE.Object3D | null | undefined,
      rx: number,
      ry: number,
      rz: number,
      speed: number,
      dt: number
    ) => {
      if (!node) return;
      _eulerTmp.set(rx, ry, rz, 'XYZ');
      _qTmp.setFromEuler(_eulerTmp);
      const alpha = 1 - Math.exp(-speed * dt);
      node.quaternion.slerp(_qTmp, alpha);
    };

    const solveAndApplyArm = (
      humanoid: NonNullable<VRM['humanoid']>,
      side: 'left' | 'right',
      spec: ArmPoseSpec,
      s: number, // -1 for VRM 0.0 (forward=-Z, charLeft=-X), +1 for VRM 1.0
      speed: number,
      dt: number,
      time: number = 0
    ) => {
      // Transform character-space vectors (+X=charLeft, +Y=up, +Z=forward) -> normalized local bone space
      _vU.set(s * spec.upperDir[0], spec.upperDir[1], s * spec.upperDir[2]).normalize();
      _vBend.set(s * spec.bendDir[0], spec.bendDir[1], s * spec.bendDir[2]);
      _vBend.addScaledVector(_vU, -_vBend.dot(_vU));
      if (_vBend.lengthSq() < 1e-5) {
        _vBend.set(0, 0, s);
        _vBend.addScaledVector(_vU, -_vBend.dot(_vU));
      }
      _vBend.normalize();

      const armSign = side === 'left' ? s : -s;
      _ex.copy(_vU).multiplyScalar(armSign);
      _ez.copy(_vBend).multiplyScalar(s);
      _ey.crossVectors(_ez, _ex).normalize();
      _ez.crossVectors(_ex, _ey).normalize();

      _basisMat.makeBasis(_ex, _ey, _ez);
      _qUpper.setFromRotationMatrix(_basisMat);

      // Anatomical elbow bend around local +Y hinge toward bendDir
      const elbowAngle = side === 'left' ? -spec.elbowBend : spec.elbowBend;
      _qLower.setFromAxisAngle(_axisY, elbowAngle);

      // Wrist orientation: axial pronation/supination + sweep + palm curl
      const palmSign = side === 'left' ? -s : s;
      _eulerTmp.set(
        -s * spec.palmForwardTwist,
        (side === 'left' ? -1 : 1) * spec.wristSweep,
        palmSign * spec.wristCurl,
        'XYZ'
      );
      _qHand.setFromEuler(_eulerTmp);

      const upperNode = humanoid.getNormalizedBoneNode(
        side === 'left' ? 'leftUpperArm' : 'rightUpperArm'
      );
      const lowerNode = humanoid.getNormalizedBoneNode(
        side === 'left' ? 'leftLowerArm' : 'rightLowerArm'
      );
      const handNode = humanoid.getNormalizedBoneNode(
        side === 'left' ? 'leftHand' : 'rightHand'
      );

      dampQuat(upperNode, _qUpper, speed, dt);
      dampQuat(lowerNode, _qLower, speed * 1.1, dt);
      dampQuat(handNode, _qHand, speed * 1.15, dt);

      // Apply anatomically graduated finger curl poses across all fingers & thumbs
      const curlProfiles: Record<FingerPose, [number, number, number, number]> = {
        relaxed: [0.18, 0.26, 0.36, 0.48],
        open: [0.05, 0.08, 0.11, 0.15],
        wave: [0.03, 0.04, 0.06, 0.08],
        pointChin: [0.06, 0.72, 0.80, 0.86],
        clasp: side === 'left' ? [0.30, 0.38, 0.46, 0.54] : [0.36, 0.44, 0.52, 0.60],
        fist: [0.80, 0.90, 0.94, 0.96],
        pinch: [0.46, 0.34, 0.24, 0.16],
        hairBrush: [0.14, 0.20, 0.32, 0.44],
      };
      const thumbCurlMap: Record<FingerPose, number> = {
        relaxed: 0.16,
        open: 0.08,
        wave: 0.05,
        pointChin: 0.34,
        clasp: 0.28,
        fist: 0.56,
        pinch: 0.40,
        hairBrush: 0.12,
      };
      const curls = curlProfiles[spec.fingers];
      const fNames = ['Index', 'Middle', 'Ring', 'Little'] as const;
      const prefix = side === 'left' ? 'left' : 'right';
      const microAmp = spec.fingers === 'fist' ? 0.008 : 0.024;

      fNames.forEach((fName, idx) => {
        const fingerBreath = Math.sin(time * 1.15 + idx * 0.42 + (side === 'left' ? 0 : 1.1)) * microAmp;
        const c = Math.max(0.01, curls[idx] + fingerBreath);
        const splayMag =
          spec.fingers === 'wave'
            ? 0.068
            : spec.fingers === 'open'
            ? 0.048
            : spec.fingers === 'hairBrush'
            ? 0.030
            : spec.fingers === 'pinch'
            ? 0.024
            : spec.fingers === 'relaxed'
            ? 0.018
            : 0;
        const splay = (1.5 - idx) * splayMag * (side === 'left' ? -1 : 1);
        dampEuler(
          humanoid.getNormalizedBoneNode(`${prefix}${fName}Proximal` as any),
          0,
          splay,
          palmSign * c * 0.88,
          speed * 1.25,
          dt
        );
        dampEuler(
          humanoid.getNormalizedBoneNode(`${prefix}${fName}Intermediate` as any),
          0,
          0,
          palmSign * c * 1.12,
          speed * 1.25,
          dt
        );
        dampEuler(
          humanoid.getNormalizedBoneNode(`${prefix}${fName}Distal` as any),
          0,
          0,
          palmSign * c * 0.78,
          speed * 1.25,
          dt
        );
      });

      const thumbCurl = thumbCurlMap[spec.fingers];
      dampEuler(
        humanoid.getNormalizedBoneNode(`${prefix}ThumbProximal` as any),
        s * (spec.fingers === 'pinch' ? 0.22 : 0.14),
        (side === 'left' ? 1 : -1) * (spec.fingers === 'fist' ? 0.34 : spec.fingers === 'pinch' ? 0.30 : 0.24),
        palmSign * thumbCurl,
        speed * 1.25,
        dt
      );
      dampEuler(
        humanoid.getNormalizedBoneNode(`${prefix}ThumbIntermediate` as any),
        0,
        (side === 'left' ? 1 : -1) * 0.18,
        palmSign * thumbCurl * 0.85,
        speed * 1.25,
        dt
      );
      dampEuler(
        humanoid.getNormalizedBoneNode(`${prefix}ThumbDistal` as any),
        0,
        (side === 'left' ? 1 : -1) * 0.14,
        palmSign * thumbCurl * 0.65,
        speed * 1.25,
        dt
      );
    };

    // Approximate vertical hip drop from thigh/shin bend so standing shoes stay flush on the ground
    const legKneeDrop = (thighPitch: number, kneeBend: number): number =>
      0.36 * (1 - Math.cos(thighPitch)) + 0.36 * (1 - Math.cos(kneeBend - thighPitch));

    const smoothEdgeAnim = (x: number, e0: number, e1: number): number => {
      const u = THREE.MathUtils.clamp((x - e0) / Math.max(0.001, e1 - e0), 0, 1);
      return u * u * (3 - 2 * u);
    };

    const minFrameMs = isAndroidOverlayMode ? 33 : 0; // ~30 FPS in overlay keeps phone cool & prevents freeze
    let lastRenderMs = 0;

    const animate = () => {
      animationFrameId = requestAnimationFrame(animate);
      if (minFrameMs > 0) {
        const perfNow = performance.now();
        if (perfNow - lastRenderMs < minFrameMs) return;
        lastRenderMs = perfNow;
      }
      const rawDelta = clockRef.current.getDelta();
      const dt = Math.min(rawDelta > 0 ? rawDelta : 0.016, 0.05);
      const time = clockRef.current.getElapsedTime();
      const now = performance.now() / 1000;

      const {
        isTalking: curTalking,
        isListening: curListening,
        isThinking: curThinking,
        isPlayingMusic: curMusic,
        isDancing: curDancing,
        emotion: curEmotion,
        viseme: curViseme,
        visemeOpenness: curVisemeOpenness,
        activeStance: curActiveStance,
        osStageMode: curOsMode,
        osStagePose: curOsPose,
      } = animStateRef.current;

      const { height: uHeight, scale: uScale } = userAdjustRef.current;
      const vrm = currentVrmRef.current;
      const metaObj = vrm?.meta as unknown as Record<string, unknown> | undefined;
      const isVrm0 = metaObj ? metaObj.metaVersion === '0' : true;
      const s = isVrm0 ? -1 : 1;

      // Smooth speech energy for rhythmic conversational gestures
      const targetSpeech = curTalking ? Math.max(0.25, curVisemeOpenness) : 0;
      smoothedSpeechEnergy = lerpNum(
        smoothedSpeechEnergy,
        targetSpeech,
        1 - Math.exp(-9 * dt)
      );

      // 1. Calm, Natural Infrequent Blinking (~4.6–9.0s intervals, very rare double-blink)
      blinkTimer -= dt;
      let currentBlinkAmount = 0;
      if (blinkTimer <= 0 && !isBlinkingNow) {
        isBlinkingNow = true;
        blinkElapsed = 0;
        pendingDoubleBlink = Math.random() < 0.08;
      }
      if (isBlinkingNow) {
        blinkElapsed += dt;
        const blinkDur = 0.14;
        if (blinkElapsed < blinkDur) {
          currentBlinkAmount = Math.sin((blinkElapsed / blinkDur) * Math.PI);
        } else if (pendingDoubleBlink) {
          pendingDoubleBlink = false;
          blinkElapsed = 0;
        } else {
          isBlinkingNow = false;
          blinkTimer = 4.6 + Math.random() * 4.4;
        }
      }

      // 2. Subtle Eye Micro-Saccades
      saccadeTimer -= dt;
      if (saccadeTimer <= 0) {
        saccadeTimer = 1.4 + Math.random() * 2.2;
        saccadeOffset = {
          x: (Math.random() - 0.5) * 0.05,
          y: (Math.random() - 0.5) * 0.035,
        };
      }

      // 3. Organic Multi-Harmonic Breathing & Contrapposto Weight Shift
      const breathRate = curDancing ? 3.4 : curTalking ? 2.6 : curListening ? 1.7 : 1.9;
      const breathPrimary = Math.sin(time * breathRate);
      const breathSecondary = Math.sin(time * breathRate * 0.5 + 0.8);
      const breathChestPitch = breathPrimary * 0.018 + breathSecondary * 0.008;
      const breathShoulderY = (breathPrimary * 0.5 + 0.5) * 0.022;

      // Slow ~11s contrapposto sway between left and right foot
      const weightPhase =
        Math.sin(time * 0.56) * 0.72 + Math.sin(time * 0.29 + 1.1) * 0.28;
      const microSway = Math.sin(time * 1.15) * 0.008;

      const osActiveScale = curOsMode && curOsPose ? (curOsPose.scale ?? 0.94) : 1.0;
      const effectiveUScale = curOsMode ? osActiveScale : uScale;
      const targetScale = baseScaleRef.current * effectiveUScale;
      const baseRootY = basePosYRef.current + (curOsMode ? 0 : uHeight);

      // Helper to project normalized viewport coords (0..1) into exact world space at z=0
      const halfViewH = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * camera.position.z;
      const halfViewW = halfViewH * camera.aspect;
      const screenToWorldX = (nx: number) => (nx * 2 - 1) * halfViewW;
      const screenToWorldY = (ny: number) => camera.position.y + (1 - ny * 2) * halfViewH;

      // Character-space procedural body targets (+yaw=turn char left, +pitch=nod fwd, +roll=tilt char left)
      const body = {
        worldPosX: weightPhase * 0.026 + microSway,
        worldPosY: baseRootY - Math.abs(weightPhase) * 0.008 + breathPrimary * 0.004,
        worldPosZ: 0,
        worldRotZ: 0,
        hips: { pitch: -0.02, yaw: weightPhase * 0.075, roll: weightPhase * 0.055 },
        spine: {
          pitch: 0.015 + breathChestPitch * 0.35,
          yaw: -weightPhase * 0.04,
          roll: -weightPhase * 0.045,
        },
        chest: {
          pitch: breathChestPitch,
          yaw: -weightPhase * 0.03,
          roll: -weightPhase * 0.03,
        },
        upperChest: {
          pitch: breathChestPitch * 0.85,
          yaw: 0,
          roll: 0,
        },
        leftShoulder: { y: 0, z: -0.04 + breathShoulderY },
        rightShoulder: { y: 0, z: 0.04 - breathShoulderY },
        neck: { pitch: 0.02, yaw: 0, roll: 0 },
        head: { pitch: 0, yaw: 0, roll: 0 },
        leftLeg: {
          thighPitch: 0.03 + Math.max(0, -weightPhase) * 0.09,
          thighYaw: 0.05,
          thighRoll: 0.035 + weightPhase * 0.025,
          kneeBend: 0.04 + Math.max(0, -weightPhase) * 0.16,
          footPitch: -0.02 - Math.max(0, -weightPhase) * 0.06,
        },
        rightLeg: {
          thighPitch: 0.03 + Math.max(0, weightPhase) * 0.09,
          thighYaw: -0.05,
          thighRoll: -0.035 + weightPhase * 0.025,
          kneeBend: 0.04 + Math.max(0, weightPhase) * 0.16,
          footPitch: -0.02 - Math.max(0, weightPhase) * 0.06,
        },
      };

      // Smooth cursor gaze tracking
      const gazeYaw = THREE.MathUtils.clamp(mousePosRef.current.x * 0.32 + saccadeOffset.x * 0.6, -0.4, 0.4);
      const gazePitch = THREE.MathUtils.clamp(-mousePosRef.current.y * 0.24 + saccadeOffset.y * 0.5, -0.28, 0.28);
      body.neck.yaw += gazeYaw * 0.32;
      body.neck.pitch += gazePitch * 0.25;
      body.head.yaw += gazeYaw * 0.68;
      body.head.pitch += gazePitch * 0.65;
      body.head.roll += -weightPhase * 0.045 + Math.sin(time * 0.72) * 0.035;

      // Natural default relaxed arms (graceful outward hang, palms softly facing hips, relaxed fingers)
      const relaxedLeft: ArmPoseSpec = {
        upperDir: [0.25, -0.96, 0.06 + breathPrimary * 0.02],
        bendDir: [-0.20, 0.06, 0.96],
        elbowBend: 0.36 + Math.sin(time * 1.1) * 0.035,
        palmForwardTwist: 0.05,
        wristCurl: 0.14,
        wristSweep: 0.03,
        fingers: 'relaxed',
      };
      const relaxedRight: ArmPoseSpec = {
        upperDir: [-0.25, -0.96, 0.06 - breathPrimary * 0.02],
        bendDir: [0.20, 0.06, 0.96],
        elbowBend: 0.38 + Math.cos(time * 1.05) * 0.035,
        palmForwardTwist: 0.05,
        wristCurl: 0.14,
        wristSweep: 0.03,
        fingers: 'relaxed',
      };

      let leftArm: ArmPoseSpec = relaxedLeft;
      let rightArm: ArmPoseSpec = relaxedRight;
      let boneSpeed = 5.6;

      // Interactive Transient Reaction Physical Poses
      const reaction = physicalReactionRef.current;
      const reactionElapsed = now - reaction.startTime;
      const isReacting = reaction.type !== 'none' && reactionElapsed < reaction.duration;

      if (isReacting) {
        const rProgress = THREE.MathUtils.clamp(reactionElapsed / reaction.duration, 0, 1);
        const envelope = Math.sin(Math.PI * rProgress);
        const fastIn = Math.min(1, reactionElapsed / 0.22);
        boneSpeed = 7.4;

        if (reaction.type === 'wave') {
          const waveEnv = smoothEdgeAnim(rProgress, 0.0, 0.16) * (1 - smoothEdgeAnim(rProgress, 0.80, 1.0));
          const waveCycle = Math.sin(reactionElapsed * 9.8);
          const wristCycle = Math.sin(reactionElapsed * 9.8 - 0.55);
          body.hips.roll = 0.055 * waveEnv;
          body.spine.roll = -0.048 * waveEnv;
          body.head.roll += -0.14 * waveEnv;
          body.head.pitch += -0.03 * waveEnv;
          body.rightShoulder.z = -0.11 * waveEnv;
          body.rightShoulder.y = 0.045 * waveEnv;
          body.leftShoulder.z = 0.02 * waveEnv;

          rightArm = lerpArmSpec(
            relaxedRight,
            {
              upperDir: [-0.88, 0.36 + waveCycle * 0.05, 0.26],
              bendDir: [0.18 + waveCycle * 0.25, 0.96, 0.18],
              elbowBend: 1.62 + waveCycle * 0.22,
              palmForwardTwist: 0.12,
              wristCurl: -0.08,
              wristSweep: wristCycle * 0.34,
              fingers: 'wave',
            },
            waveEnv * fastIn
          );
          leftArm = lerpArmSpec(
            relaxedLeft,
            {
              upperDir: [0.40, -0.89, 0.16],
              bendDir: [-0.35, 0.1, 0.92],
              elbowBend: 0.52,
              palmForwardTwist: 0.08,
              wristCurl: 0.12,
              wristSweep: 0.04,
              fingers: 'relaxed',
            },
            waveEnv
          );
        } else if (reaction.type === 'pat') {
          const patDip = 0.08 * envelope;
          body.leftLeg.thighPitch = lerpNum(body.leftLeg.thighPitch, 0.08, envelope);
          body.leftLeg.kneeBend = lerpNum(body.leftLeg.kneeBend, 0.16, envelope);
          body.rightLeg.thighPitch = lerpNum(body.rightLeg.thighPitch, 0.07, envelope);
          body.rightLeg.kneeBend = lerpNum(body.rightLeg.kneeBend, 0.15, envelope);
          body.worldPosY -= Math.max(0.008 * envelope, legKneeDrop(patDip, patDip * 2));
          body.hips.pitch = 0.03 * envelope;
          body.spine.pitch = 0.06 * envelope;
          body.head.pitch += 0.13 * envelope;
          body.head.roll += Math.sin(reactionElapsed * 4.8) * 0.075 * envelope;

          leftArm = lerpArmSpec(
            relaxedLeft,
            {
              upperDir: [0.30, -0.88, 0.34],
              bendDir: [-0.62, 0.24, 0.74],
              elbowBend: 1.18,
              palmForwardTwist: -0.15,
              wristCurl: 0.18,
              wristSweep: 0.06,
              fingers: 'clasp',
            },
            envelope
          );
          rightArm = lerpArmSpec(
            relaxedRight,
            {
              upperDir: [-0.30, -0.88, 0.34],
              bendDir: [0.62, 0.24, 0.74],
              elbowBend: 1.18,
              palmForwardTwist: -0.15,
              wristCurl: 0.18,
              wristSweep: 0.06,
              fingers: 'clasp',
            },
            envelope
          );
        } else if (reaction.type === 'poke_left' || reaction.type === 'poke_right') {
          const dir = reaction.type === 'poke_left' ? -1 : 1;
          body.head.roll += dir * 0.24 * envelope;
          body.head.yaw += -dir * 0.20 * envelope;
          body.spine.roll += dir * 0.07 * envelope;
          body.worldRotZ = dir * 0.03 * envelope;
          if (dir < 0) {
            leftArm = lerpArmSpec(
              relaxedLeft,
              {
                upperDir: [0.46, -0.75, 0.46],
                bendDir: [-0.6, 0.65, 0.45],
                elbowBend: 1.68,
                palmForwardTwist: -0.15,
                wristCurl: 0.15,
                wristSweep: 0,
                fingers: 'open',
              },
              envelope
            );
          } else {
            rightArm = lerpArmSpec(
              relaxedRight,
              {
                upperDir: [-0.46, -0.75, 0.46],
                bendDir: [0.6, 0.65, 0.45],
                elbowBend: 1.68,
                palmForwardTwist: -0.15,
                wristCurl: 0.15,
                wristSweep: 0,
                fingers: 'open',
              },
              envelope
            );
          }
        } else if (reaction.type === 'knock') {
          body.worldPosZ = -0.05 * envelope;
          body.spine.pitch = -0.07 * envelope;
          body.head.pitch -= 0.10 * envelope;
          leftArm = lerpArmSpec(
            relaxedLeft,
            {
              upperDir: [0.55, -0.72, 0.42],
              bendDir: [-0.4, 0.5, 0.75],
              elbowBend: 1.35,
              palmForwardTwist: 0.35,
              wristCurl: -0.05,
              wristSweep: 0,
              fingers: 'open',
            },
            envelope
          );
          rightArm = lerpArmSpec(
            relaxedRight,
            {
              upperDir: [-0.55, -0.72, 0.42],
              bendDir: [0.4, 0.5, 0.75],
              elbowBend: 1.35,
              palmForwardTwist: 0.35,
              wristCurl: -0.05,
              wristSweep: 0,
              fingers: 'open',
            },
            envelope
          );
        } else if (reaction.type === 'shy' || reaction.type === 'embarrassed') {
          const sway = Math.sin(reactionElapsed * 4.0) * 0.04;
          body.hips.yaw = sway;
          body.spine.pitch = 0.06 * envelope;
          body.head.pitch += 0.22 * envelope;
          body.head.yaw += -0.18 * envelope;
          body.head.roll += 0.14 * envelope;
          body.leftShoulder.z = 0.065 * envelope;
          body.rightShoulder.z = -0.065 * envelope;
          body.leftShoulder.y = -0.05 * envelope;
          body.rightShoulder.y = 0.05 * envelope;

          leftArm = lerpArmSpec(
            relaxedLeft,
            {
              upperDir: [0.32, -0.84, 0.44],
              bendDir: [-0.82, 0.18, 0.54],
              elbowBend: 1.48,
              palmForwardTwist: -0.35,
              wristCurl: 0.22,
              wristSweep: 0.1,
              fingers: 'clasp',
            },
            envelope
          );
          rightArm = lerpArmSpec(
            relaxedRight,
            {
              upperDir: [-0.32, -0.84, 0.44],
              bendDir: [0.82, 0.18, 0.54],
              elbowBend: 1.48,
              palmForwardTwist: -0.35,
              wristCurl: 0.22,
              wristSweep: 0.1,
              fingers: 'clasp',
            },
            envelope
          );
        } else if (reaction.type === 'angry') {
          const huff = Math.abs(Math.sin(reactionElapsed * 4.5)) * 0.035;
          body.hips.yaw = -0.09 * envelope;
          body.hips.roll = -0.06 * envelope;
          body.spine.pitch = -0.04 * envelope;
          body.leftShoulder.z = (0.04 + huff) * envelope;
          body.rightShoulder.z = -(0.04 + huff) * envelope;
          body.head.yaw += -0.22 * envelope;
          body.head.pitch += (0.06 + huff * 0.4) * envelope;
          body.head.roll += -0.10 * envelope;
          body.leftLeg.thighYaw = lerpNum(body.leftLeg.thighYaw, -0.10, envelope);
          body.rightLeg.thighYaw = lerpNum(body.rightLeg.thighYaw, 0.10, envelope);

          leftArm = lerpArmSpec(
            relaxedLeft,
            {
              upperDir: [0.36, -0.76, 0.54],
              bendDir: [-0.94, 0.10, 0.32],
              elbowBend: 1.78,
              palmForwardTwist: -0.45,
              wristCurl: 0.15,
              wristSweep: 0,
              fingers: 'fist',
            },
            envelope
          );
          rightArm = lerpArmSpec(
            relaxedRight,
            {
              upperDir: [-0.38, -0.72, 0.58],
              bendDir: [0.94, 0.15, 0.30],
              elbowBend: 1.78,
              palmForwardTwist: -0.45,
              wristCurl: 0.15,
              wristSweep: 0,
              fingers: 'fist',
            },
            envelope
          );
        } else if (reaction.type === 'love' || reaction.type === 'excited') {
          const bounce = Math.abs(Math.sin(reactionElapsed * 6.5)) * 0.025;
          body.worldPosY += bounce * envelope;
          body.head.roll += -0.11 * envelope;
          body.head.pitch -= 0.04 * envelope;
          leftArm = lerpArmSpec(
            relaxedLeft,
            {
              upperDir: [0.42, -0.74, 0.52],
              bendDir: [-0.72, 0.35, 0.60],
              elbowBend: 1.55,
              palmForwardTwist: -0.2,
              wristCurl: 0.20,
              wristSweep: 0.08,
              fingers: 'clasp',
            },
            envelope
          );
          rightArm = lerpArmSpec(
            relaxedRight,
            {
              upperDir: [-0.42, -0.74, 0.52],
              bendDir: [0.72, 0.35, 0.60],
              elbowBend: 1.55,
              palmForwardTwist: -0.2,
              wristCurl: 0.20,
              wristSweep: 0.08,
              fingers: 'clasp',
            },
            envelope
          );
        } else if (reaction.type === 'wink') {
          const winkEnv = smoothEdgeAnim(rProgress, 0.0, 0.18) * (1 - smoothEdgeAnim(rProgress, 0.78, 1.0));
          body.hips.roll += 0.06 * winkEnv;
          body.spine.roll += -0.04 * winkEnv;
          body.rightShoulder.z = -0.07 * winkEnv;
          body.head.roll += -0.15 * winkEnv;
          body.head.yaw += 0.11 * winkEnv;
          body.head.pitch += -0.03 * winkEnv;
          leftArm = lerpArmSpec(
            relaxedLeft,
            {
              upperDir: [0.54, -0.80, -0.12],
              bendDir: [-0.88, -0.20, 0.42],
              elbowBend: 1.38,
              palmForwardTwist: -0.50,
              wristCurl: 0.28,
              wristSweep: 0.08,
              fingers: 'relaxed',
            },
            winkEnv * 0.75
          );
          rightArm = lerpArmSpec(
            relaxedRight,
            {
              upperDir: [-0.56, -0.42, 0.68],
              bendDir: [0.36, 0.86, 0.36],
              elbowBend: 1.82,
              palmForwardTwist: 0.18,
              wristCurl: -0.08,
              wristSweep: 0.10,
              fingers: 'open',
            },
            winkEnv
          );
        } else if (reaction.type === 'surprised') {
          body.worldPosZ = -0.04 * envelope;
          body.spine.pitch -= 0.06 * envelope;
          body.head.pitch -= 0.08 * envelope;
          leftArm = lerpArmSpec(
            relaxedLeft,
            {
              upperDir: [0.52, -0.72, 0.45],
              bendDir: [-0.5, 0.45, 0.72],
              elbowBend: 1.32,
              palmForwardTwist: 0.25,
              wristCurl: -0.05,
              wristSweep: 0,
              fingers: 'open',
            },
            envelope
          );
          rightArm = lerpArmSpec(
            relaxedRight,
            {
              upperDir: [-0.52, -0.72, 0.45],
              bendDir: [0.5, 0.45, 0.72],
              elbowBend: 1.32,
              palmForwardTwist: 0.25,
              wristCurl: -0.05,
              wristSweep: 0,
              fingers: 'open',
            },
            envelope
          );
        } else if (reaction.type === 'crying') {
          const sob = Math.sin(reactionElapsed * 7.2) * 0.025;
          body.head.pitch += (0.18 + sob) * envelope;
          body.head.roll += (0.07 + Math.sin(reactionElapsed * 3.1) * 0.04) * envelope;
          body.spine.pitch += 0.06 * envelope;
          body.leftShoulder.z = (0.05 + sob * 0.8) * envelope;
          body.rightShoulder.z = -(0.05 + sob * 0.8) * envelope;
          leftArm = lerpArmSpec(
            relaxedLeft,
            {
              upperDir: [0.32, -0.58, 0.72],
              bendDir: [-0.36, 0.84, 0.42],
              elbowBend: 1.78 + sob * 1.4,
              palmForwardTwist: -0.28,
              wristCurl: 0.24,
              wristSweep: 0.06,
              fingers: 'clasp',
            },
            envelope
          );
          rightArm = lerpArmSpec(
            relaxedRight,
            {
              upperDir: [-0.32, -0.58, 0.72],
              bendDir: [0.36, 0.84, 0.42],
              elbowBend: 1.78 - sob * 1.4,
              palmForwardTwist: -0.28,
              wristCurl: 0.24,
              wristSweep: -0.06,
              fingers: 'clasp',
            },
            envelope
          );
        }
      } else if (curDancing || curMusic) {
        // Energetic Idol Choreography
        boneSpeed = 10.5;
        const beat = time * 4.4;
        const halfBeat = beat * 0.5;
        const bounce = Math.abs(Math.sin(beat));
        const groove = Math.sin(halfBeat);

        body.worldPosX = groove * 0.075;
        body.worldPosY = baseRootY - (1 - bounce) * 0.032;
        body.worldRotZ = groove * 0.035;
        body.hips.yaw = groove * 0.18;
        body.hips.roll = groove * 0.12;
        body.spine.roll = -groove * 0.09;
        body.chest.pitch = (bounce - 0.5) * 0.08;
        body.head.roll = -groove * 0.13;
        body.head.pitch += Math.sin(beat) * 0.06;

        // Rhythmic knee bounce
        const lKnee = 0.12 + Math.max(0, groove) * 0.28;
        const rKnee = 0.12 + Math.max(0, -groove) * 0.28;
        body.leftLeg = {
          thighPitch: lKnee * 0.55,
          thighYaw: 0.08,
          thighRoll: 0.06,
          kneeBend: lKnee,
          footPitch: -lKnee * 0.4,
        };
        body.rightLeg = {
          thighPitch: rKnee * 0.55,
          thighYaw: -0.08,
          thighRoll: -0.06,
          kneeBend: rKnee,
          footPitch: -rKnee * 0.4,
        };

        leftArm = {
          upperDir: [0.68 + groove * 0.2, -0.35 + Math.sin(beat) * 0.35, 0.45],
          bendDir: [-0.35, 0.78, 0.52],
          elbowBend: 1.35 + Math.cos(beat) * 0.35,
          palmForwardTwist: 0.15,
          wristCurl: Math.sin(beat) * 0.25,
          wristSweep: Math.cos(beat) * 0.2,
          fingers: 'open',
        };
        rightArm = {
          upperDir: [-0.68 + groove * 0.2, -0.35 + Math.cos(beat) * 0.35, 0.45],
          bendDir: [0.35, 0.78, 0.52],
          elbowBend: 1.35 + Math.sin(beat) * 0.35,
          palmForwardTwist: 0.15,
          wristCurl: Math.cos(beat) * 0.25,
          wristSweep: Math.sin(beat) * 0.2,
          fingers: 'open',
        };
      } else if (curTalking) {
        // Expressive Asymmetric Conversational Gestures
        boneSpeed = 8.8;
        const talkBeat = Math.sin(time * 3.1);
        const talkAlt = Math.cos(time * 1.9);
        const emphasis = 0.45 + 0.55 * smoothedSpeechEnergy;

        body.spine.pitch += 0.03 * emphasis + talkAlt * 0.018;
        body.chest.yaw += talkAlt * 0.05;
        body.head.pitch += Math.sin(time * 4.2) * 0.045 * emphasis;
        body.head.roll += talkBeat * 0.055;
        body.head.yaw += talkAlt * 0.05;

        // Right arm leads conversation near chest; left arm complements asymmetrically
        const swap = 0.5 + 0.5 * Math.sin(time * 0.75);
        rightArm = {
          upperDir: [
            -0.36 - 0.12 * talkBeat * emphasis,
            -0.78 + 0.18 * emphasis,
            0.38 + 0.18 * emphasis,
          ],
          bendDir: [0.55, 0.32 + 0.22 * talkBeat * emphasis, 0.75],
          elbowBend: 1.25 + 0.35 * talkBeat * emphasis,
          palmForwardTwist: 0.25 + 0.2 * swap,
          wristCurl: -0.05 + 0.15 * talkAlt,
          wristSweep: 0.12 * talkBeat,
          fingers: 'open',
        };
        leftArm = {
          upperDir: [
            0.34 + 0.08 * swap,
            -0.86 + 0.10 * (1 - swap) * emphasis,
            0.22 + 0.18 * (1 - swap),
          ],
          bendDir: [-0.45, 0.18 + 0.15 * talkAlt, 0.86],
          elbowBend: 0.72 + 0.48 * (1 - swap) * emphasis,
          palmForwardTwist: 0.15 + 0.2 * (1 - swap),
          wristCurl: 0.1,
          wristSweep: -0.08 * talkAlt,
          fingers: swap > 0.55 ? 'relaxed' : 'open',
        };
      } else if (curThinking) {
        // Curious Index-Finger to Chin Pose
        boneSpeed = 6.8;
        const ponder = Math.sin(time * 1.4);
        body.hips.roll = 0.045;
        body.spine.roll = -0.04;
        body.head.yaw = 0.16;
        body.head.pitch = -0.07 + ponder * 0.025;
        body.head.roll = -0.12;

        rightArm = {
          upperDir: [-0.26, -0.75, 0.61],
          bendDir: [0.52, 0.78, 0.34],
          elbowBend: 1.92,
          palmForwardTwist: -0.2,
          wristCurl: 0.18,
          wristSweep: 0.15,
          fingers: 'pointChin',
        };
        leftArm = {
          upperDir: [0.36, -0.88, 0.18],
          bendDir: [-0.55, 0.15, 0.82],
          elbowBend: 0.92,
          palmForwardTwist: -0.25,
          wristCurl: 0.16,
          wristSweep: 0.05,
          fingers: 'relaxed',
        };
      } else if (curListening) {
        // Warm Attentive Listening Tilt
        boneSpeed = 6.0;
        body.spine.pitch += 0.04;
        body.head.roll += 0.13;
        body.head.pitch -= 0.03;

        leftArm = {
          upperDir: [0.32, -0.90, 0.24],
          bendDir: [-0.62, 0.15, 0.77],
          elbowBend: 1.05,
          palmForwardTwist: -0.2,
          wristCurl: 0.15,
          wristSweep: 0.05,
          fingers: 'clasp',
        };
        rightArm = {
          upperDir: [-0.32, -0.90, 0.24],
          bendDir: [0.62, 0.15, 0.77],
          elbowBend: 1.05,
          palmForwardTwist: -0.2,
          wristCurl: 0.15,
          wristSweep: 0.05,
          fingers: 'clasp',
        };
      } else {
        // Rich Organic Idle Choreography: smoothly cycles through natural human micro-poses
        boneSpeed = 4.8;

        const hipRestLeft: ArmPoseSpec = {
          upperDir: [0.62, -0.77, -0.14],
          bendDir: [-0.90, -0.25, 0.36],
          elbowBend: 1.56,
          palmForwardTwist: -0.55,
          wristCurl: 0.32,
          wristSweep: 0.1,
          fingers: 'relaxed',
        };
        const gentleFrontLeft: ArmPoseSpec = {
          upperDir: [0.30, -0.88, 0.28],
          bendDir: [-0.68, 0.14, 0.72],
          elbowBend: 1.12,
          palmForwardTwist: -0.25,
          wristCurl: 0.18,
          wristSweep: 0.06,
          fingers: 'clasp',
        };
        const gentleFrontRight: ArmPoseSpec = {
          upperDir: [-0.30, -0.88, 0.28],
          bendDir: [0.68, 0.14, 0.72],
          elbowBend: 1.12,
          palmForwardTwist: -0.25,
          wristCurl: 0.18,
          wristSweep: 0.06,
          fingers: 'clasp',
        };
        const playfulChestRight: ArmPoseSpec = {
          upperDir: [-0.34, -0.84, 0.34],
          bendDir: [0.48, 0.36, 0.80],
          elbowBend: 1.18,
          palmForwardTwist: 0.25,
          wristCurl: 0.1,
          wristSweep: 0.08,
          fingers: 'open',
        };

        // Emotion & Stance base choices
        if (curEmotion === 'pout' || curEmotion === 'angry') {
          body.hips.yaw = -0.07;
          body.head.yaw += -0.18;
          body.head.roll += -0.08;
          leftArm = {
            upperDir: [0.35, -0.78, 0.52],
            bendDir: [-0.92, 0.10, 0.36],
            elbowBend: 1.72,
            palmForwardTwist: -0.45,
            wristCurl: 0.15,
            wristSweep: 0,
            fingers: 'fist',
          };
          rightArm = {
            upperDir: [-0.37, -0.74, 0.56],
            bendDir: [0.92, 0.15, 0.36],
            elbowBend: 1.72,
            palmForwardTwist: -0.45,
            wristCurl: 0.15,
            wristSweep: 0,
            fingers: 'fist',
          };
        } else if (curEmotion === 'embarrassed' || curEmotion === 'blush' || curActiveStance === 'shy') {
          body.head.pitch += 0.12;
          body.head.yaw += -0.10;
          body.head.roll += 0.10;
          leftArm = gentleFrontLeft;
          rightArm = gentleFrontRight;
        } else if (curEmotion === 'sleepy') {
          body.head.pitch += 0.12 + Math.sin(time * 0.8) * 0.05;
          body.spine.pitch += 0.04;
          leftArm = relaxedLeft;
          rightArm = relaxedRight;
        } else if (curActiveStance === 'playful') {
          body.hips.roll += 0.04;
          leftArm = hipRestLeft;
          rightArm = playfulChestRight;
        } else if (curActiveStance === 'curious') {
          body.head.roll += -0.10 + Math.sin(time * 0.9) * 0.04;
          leftArm = relaxedLeft;
          rightArm = playfulChestRight;
        } else {
          // Default 'idol' stance: smooth 48-second choreography cycle with perfected hair touch, curious lean-in, and small curtsy
          const cycle = (time % 48) / 48;
          const windowWeight = (center: number, width: number) => {
            let dist = Math.abs(cycle - center);
            if (dist > 0.5) dist = 1 - dist;
            if (dist >= width) return 0;
            const norm = dist / width;
            return 0.5 * (1 + Math.cos(Math.PI * norm));
          };

          const wHip = windowWeight(0.16, 0.10);
          const wClasp = windowWeight(0.35, 0.10);
          const wHairTouch = windowWeight(0.55, 0.10);
          const wCuriousLean = windowWeight(0.75, 0.095);
          const wCurtsy = windowWeight(0.92, 0.085);

          const baseLeftArm = lerpArmSpec(
            lerpArmSpec(relaxedLeft, hipRestLeft, wHip),
            gentleFrontLeft,
            wClasp
          );
          const baseRightArm = lerpArmSpec(
            lerpArmSpec(relaxedRight, playfulChestRight, wHip * 0.65),
            gentleFrontRight,
            wClasp
          );

          // 2-beat delicate hair stroke using hairBrush fingers & outward clearance arc
          const strokeWave = Math.sin(time * 1.65);
          const strokeDrag = Math.cos(time * 1.65);
          const strokeDown = Math.max(0, -strokeWave);
          const hairTouchRight: ArmPoseSpec = {
            upperDir: [-0.46 - strokeWave * 0.035, -0.44 - strokeDown * 0.065, 0.74],
            bendDir: [0.24, 0.91, 0.30],
            elbowBend: 1.92 - strokeDown * 0.20,
            palmForwardTwist: 0.22 + strokeWave * 0.08,
            wristCurl: 0.24 + strokeDown * 0.14,
            wristSweep: 0.06 + strokeDrag * 0.08,
            fingers: wHairTouch > 0.32 ? 'hairBrush' : 'relaxed',
          };
          const hairArc = Math.sin(wHairTouch * Math.PI);
          const blendedHairRight = lerpArmSpec(baseRightArm, hairTouchRight, wHairTouch);

          let idleLeft = lerpArmSpec(baseLeftArm, relaxedLeft, wHairTouch * 0.85);
          let idleRight: ArmPoseSpec = {
            ...blendedHairRight,
            upperDir: [
              blendedHairRight.upperDir[0] - 0.17 * hairArc,
              blendedHairRight.upperDir[1] - 0.04 * hairArc,
              blendedHairRight.upperDir[2] + 0.09 * hairArc,
            ],
            elbowBend: blendedHairRight.elbowBend - 0.20 * hairArc,
          };

          // Blend curious lean-in: grounded weight shift, counter-pitched eyes locked forward, asymmetric resting hands
          if (wCuriousLean > 0.001) {
            const leanInspect = Math.sin(time * 0.92);
            const leanLeft: ArmPoseSpec = {
              upperDir: [0.24, -0.85, 0.46],
              bendDir: [-0.48, 0.20, 0.86],
              elbowBend: 0.74,
              palmForwardTwist: -0.18,
              wristCurl: 0.15,
              wristSweep: 0.04,
              fingers: 'relaxed',
            };
            const leanRight: ArmPoseSpec = {
              upperDir: [-0.28, -0.82, 0.50],
              bendDir: [0.54, 0.28, 0.80],
              elbowBend: 0.98 + leanInspect * 0.04,
              palmForwardTwist: -0.14,
              wristCurl: 0.18,
              wristSweep: -0.04,
              fingers: 'relaxed',
            };
            idleLeft = lerpArmSpec(idleLeft, leanLeft, wCuriousLean);
            idleRight = lerpArmSpec(idleRight, leanRight, wCuriousLean);

            const lThigh = lerpNum(body.leftLeg.thighPitch, 0.16, wCuriousLean);
            const lKnee = lerpNum(body.leftLeg.kneeBend, 0.22, wCuriousLean);
            const rThigh = lerpNum(body.rightLeg.thighPitch, -0.09, wCuriousLean);
            const rKnee = lerpNum(body.rightLeg.kneeBend, 0.11, wCuriousLean);
            const leanDrop = Math.min(legKneeDrop(lThigh, lKnee), legKneeDrop(rThigh, rKnee));

            body.worldPosY -= leanDrop;
            body.worldPosZ += 0.06 * wCuriousLean;
            body.hips.pitch += 0.08 * wCuriousLean;
            body.hips.roll += (0.036 + leanInspect * 0.012) * wCuriousLean;
            body.hips.yaw += -0.045 * wCuriousLean;
            body.spine.pitch += 0.12 * wCuriousLean;
            body.chest.pitch += 0.06 * wCuriousLean;
            body.upperChest.pitch += 0.03 * wCuriousLean;
            body.leftShoulder.y += -0.038 * wCuriousLean;
            body.rightShoulder.y += 0.038 * wCuriousLean;
            body.leftLeg.thighPitch = lThigh;
            body.leftLeg.kneeBend = lKnee;
            body.rightLeg.thighPitch = rThigh;
            body.rightLeg.kneeBend = rKnee;
            body.rightLeg.footPitch = lerpNum(body.rightLeg.footPitch, 0.07, wCuriousLean);
            // Counter-pitch head fully (-0.29) so eyes stay locked onto screen while leaning in
            body.head.pitch += -0.29 * wCuriousLean;
            body.head.roll += (0.15 + Math.sin(time * 1.08) * 0.045) * wCuriousLean;
            body.head.yaw += (0.05 + Math.sin(time * 0.72) * 0.055) * wCuriousLean;
          }

          // Blend small curtsy: pinch skirt hems delicately, outward arc, real knee-drop ground lock, soft bow & peek-up
          if (wCurtsy > 0.001) {
            const curtsyDip = Math.pow(wCurtsy, 1.32);
            const skirtArc = Math.sin(wCurtsy * Math.PI);
            const curtsyLeft: ArmPoseSpec = {
              upperDir: [0.46 + 0.10 * curtsyDip + 0.08 * skirtArc, -0.83, 0.18],
              bendDir: [-0.88, 0.10, 0.46],
              elbowBend: 0.90 + 0.22 * curtsyDip,
              palmForwardTwist: -0.32,
              wristCurl: 0.30,
              wristSweep: 0.12,
              fingers: wCurtsy > 0.28 ? 'pinch' : 'relaxed',
            };
            const curtsyRight: ArmPoseSpec = {
              upperDir: [-0.46 - 0.10 * curtsyDip - 0.08 * skirtArc, -0.83, 0.18],
              bendDir: [0.88, 0.10, 0.46],
              elbowBend: 0.90 + 0.22 * curtsyDip,
              palmForwardTwist: -0.32,
              wristCurl: 0.30,
              wristSweep: -0.12,
              fingers: wCurtsy > 0.28 ? 'pinch' : 'relaxed',
            };
            idleLeft = lerpArmSpec(idleLeft, curtsyLeft, wCurtsy);
            idleRight = lerpArmSpec(idleRight, curtsyRight, wCurtsy);

            const lThigh = lerpNum(body.leftLeg.thighPitch, 0.30, curtsyDip);
            const lKnee = lerpNum(body.leftLeg.kneeBend, 0.48, curtsyDip);
            const rThigh = lerpNum(body.rightLeg.thighPitch, 0.06, curtsyDip);
            const rKnee = lerpNum(body.rightLeg.kneeBend, 0.54, curtsyDip);
            const curtsyDrop = Math.min(legKneeDrop(lThigh, lKnee), legKneeDrop(rThigh, rKnee));

            body.worldPosY -= curtsyDrop;
            body.hips.pitch += 0.04 * curtsyDip;
            body.spine.pitch += 0.12 * curtsyDip;
            body.chest.pitch += 0.06 * curtsyDip;
            body.leftLeg.thighPitch = lThigh;
            body.leftLeg.thighYaw = lerpNum(body.leftLeg.thighYaw, -0.12, curtsyDip);
            body.leftLeg.kneeBend = lKnee;
            body.leftLeg.footPitch = lerpNum(body.leftLeg.footPitch, -0.04, curtsyDip);
            body.rightLeg.thighPitch = rThigh;
            body.rightLeg.thighYaw = lerpNum(body.rightLeg.thighYaw, 0.14, curtsyDip);
            body.rightLeg.kneeBend = rKnee;
            body.rightLeg.footPitch = lerpNum(body.rightLeg.footPitch, 0.08, curtsyDip);
            // Soft bow with subtle cute eye-level peek-up near peak curtsy
            body.head.pitch += 0.12 * curtsyDip * (1 - 0.38 * curtsyDip);
            body.head.roll += 0.045 * curtsyDip;
            if (curtsyDip > 0.32) {
              blushAfterglowRef.current = {
                level: Math.max(blushAfterglowRef.current.level, 0.52 * curtsyDip),
                decayAt: now + 1.5,
              };
            }
          }

          leftArm = idleLeft;
          rightArm = idleRight;

          body.hips.roll += wHairTouch * 0.020;
          body.spine.roll += wHairTouch * -0.016;
          body.rightShoulder.z += (-0.055 + strokeDown * 0.020) * wHairTouch;
          body.rightShoulder.y += -0.025 * wHairTouch;
          body.head.roll += wHip * -0.07 + wClasp * 0.06 + wHairTouch * (-0.12 - strokeDown * 0.02);
          body.head.yaw += wHairTouch * 0.075;
          body.head.pitch += wHairTouch * (0.03 + strokeDown * 0.015);
          if (wHairTouch > 0.36) {
            blushAfterglowRef.current = {
              level: Math.max(blushAfterglowRef.current.level, 0.34 * wHairTouch),
              decayAt: now + 1.3,
            };
          }
        }
      }

      // =========================================================
      // LIVING MOBILE OS STAGE FULL-BODY CHOREOGRAPHY
      // Overrides anchor position, legs & arm gestures so she physically
      // sits on windows, blocks popups, roams the dock, peeks & watches anime!
      // =========================================================
      let osFacingYawOverride: number | null = null;
      if (curOsMode && curOsPose) {
        const osMode = curOsPose.mode;
        const anchorWorldX = screenToWorldX(curOsPose.anchorX);
        const anchorWorldY = screenToWorldY(curOsPose.anchorY);
        const hipOffsetAboveFeet = 0.78 * effectiveUScale;

        if (osMode === 'perched' || osMode === 'watching') {
          // Sit flush on the window top border with playfully bent, swinging legs!
          const legSwing = Math.sin(time * (osMode === 'watching' ? 2.6 : 2.1));
          const legCounterSwing = Math.cos(time * (osMode === 'watching' ? 2.6 : 2.1) + 0.4);
          body.worldPosX = anchorWorldX + microSway * 0.6;
          // Seat hips flush on window top edge (slight 0.05 skirt contact tuck)
          body.worldPosY =
            basePosYRef.current + (anchorWorldY + 0.86) - hipOffsetAboveFeet + 0.05 + breathPrimary * 0.004;
          body.worldPosZ = 0.06;
          body.worldRotZ = Math.sin(time * 0.9) * 0.015;
          osFacingYawOverride = curOsPose.facingYaw ?? (defaultRotationYRef.current + (osMode === 'watching' ? 0.24 : -0.14));

          body.hips.pitch = -0.14;
          body.hips.roll = 0.05 + Math.sin(time * 1.1) * 0.025;
          body.spine.pitch = 0.06 + breathChestPitch * 0.5;
          body.spine.roll = -0.035;

          body.leftLeg = {
            thighPitch: 1.50,
            thighYaw: -0.12,
            thighRoll: -0.06,
            kneeBend: 1.38 + legSwing * 0.22,
            footPitch: 0.20 + legSwing * 0.14,
          };
          body.rightLeg = {
            thighPitch: 1.32,
            thighYaw: 0.14,
            thighRoll: 0.07,
            kneeBend: 1.18 + legCounterSwing * 0.26,
            footPitch: 0.16 + legCounterSwing * 0.16,
          };

          if (osMode === 'watching') {
            // Turn head warmly toward the Anime Player screen & bob softly
            const tx = curOsPose.targetX !== undefined ? screenToWorldX(curOsPose.targetX) : anchorWorldX - 0.35;
            const dir = tx >= anchorWorldX ? 1 : -1;
            body.head.yaw += dir * 0.26 + Math.sin(time * 1.4) * 0.06;
            body.head.pitch += -0.06 + Math.sin(time * 2.8) * 0.04;
            body.head.roll += dir * -0.08;
            if (!isReacting) {
              leftArm = {
                upperDir: [0.34, -0.78, 0.52],
                bendDir: [-0.3, 0.2, 0.9],
                elbowBend: 1.15,
                palmForwardTwist: 0.12,
                wristCurl: 0.18,
                wristSweep: 0.05,
                fingers: 'relaxed',
              };
              rightArm = {
                upperDir: [-0.34, -0.78, 0.52],
                bendDir: [0.3, 0.2, 0.9],
                elbowBend: 1.15,
                palmForwardTwist: 0.12,
                wristCurl: 0.18,
                wristSweep: 0.05,
                fingers: 'relaxed',
              };
            }
          } else if (!isReacting && curEmotion !== 'pout' && curEmotion !== 'angry') {
            // Cozy sitting hand placement resting gently beside thighs / knees
            leftArm = {
              upperDir: [0.42, -0.78, 0.44],
              bendDir: [-0.45, -0.1, 0.88],
              elbowBend: 0.82,
              palmForwardTwist: -0.25,
              wristCurl: 0.22,
              wristSweep: 0.05,
              fingers: 'relaxed',
            };
            rightArm = {
              upperDir: [-0.42, -0.78, 0.44],
              bendDir: [0.45, -0.1, 0.88],
              elbowBend: 0.82,
              palmForwardTwist: -0.25,
              wristCurl: 0.22,
              wristSweep: 0.05,
              fingers: 'relaxed',
            };
          }
        } else if (osMode === 'blocking') {
          // Iconic screenshot pose! Perched/hovering by the popup and reaching ONE ARM straight out
          // across the red button while pulling a defensive/exasperated fist with the other arm!
          const reachRightOnScreen = (curOsPose.reachSide ?? 'right') === 'right';
          const dirSign = reachRightOnScreen ? 1 : -1;
          const legKick = Math.sin(time * 4.2);

          body.worldPosX = anchorWorldX;
          body.worldPosY =
            basePosYRef.current + (anchorWorldY + 0.86) - hipOffsetAboveFeet + 0.08 + Math.abs(Math.sin(time * 3.1)) * 0.015;
          body.worldPosZ = 0.12;
          body.worldRotZ = -dirSign * 0.04;
          osFacingYawOverride = defaultRotationYRef.current + dirSign * 0.18;

          body.hips.yaw = dirSign * 0.14;
          body.hips.roll = -dirSign * 0.06;
          body.spine.yaw = dirSign * 0.16;
          body.spine.pitch = -0.04;
          body.chest.yaw = dirSign * 0.12;
          body.head.yaw = -dirSign * 0.10 + Math.sin(time * 3.8) * 0.04;
          body.head.pitch = 0.02;
          body.head.roll = dirSign * 0.11;

          // Tucked dynamic airborne/seated legs matching reference screenshot silhouette!
          body.leftLeg = {
            thighPitch: reachRightOnScreen ? 1.38 : 1.05,
            thighYaw: -0.16,
            thighRoll: -0.12,
            kneeBend: reachRightOnScreen ? 1.62 + legKick * 0.12 : 1.42 - legKick * 0.1,
            footPitch: 0.25,
          };
          body.rightLeg = {
            thighPitch: reachRightOnScreen ? 1.05 : 1.38,
            thighYaw: 0.16,
            thighRoll: 0.12,
            kneeBend: reachRightOnScreen ? 1.42 - legKick * 0.1 : 1.62 + legKick * 0.12,
            footPitch: 0.22,
          };

          const reachArmPose: ArmPoseSpec = {
            upperDir: [dirSign * 0.90, 0.34 + Math.sin(time * 5.0) * 0.03, 0.30],
            bendDir: [dirSign * 0.94, 0.18, 0.26],
            elbowBend: 0.18,
            palmForwardTwist: 0.55,
            wristCurl: -0.12,
            wristSweep: 0.04,
            fingers: 'open',
          };
          const guardFistPose: ArmPoseSpec = {
            upperDir: [-dirSign * 0.42, -0.58, 0.56],
            bendDir: [-dirSign * 0.52, 0.72, 0.45],
            elbowBend: 1.92,
            palmForwardTwist: -0.35,
            wristCurl: 0.15,
            wristSweep: 0,
            fingers: 'fist',
          };

          if (reachRightOnScreen) {
            leftArm = reachArmPose;
            rightArm = guardFistPose;
          } else {
            rightArm = reachArmPose;
            leftArm = guardFistPose;
          }
          boneSpeed = 8.8;
        } else if (osMode === 'roaming') {
          // Cute lively walking stride along the bottom taskbar dock!
          const walkDir = curOsPose.walkDir ?? 1;
          const stepPhase = time * 6.4;
          const stride = Math.sin(stepPhase);
          const bounce = Math.abs(Math.sin(stepPhase)) * 0.032;

          body.worldPosX = anchorWorldX;
          body.worldPosY = basePosYRef.current + (anchorWorldY + 0.86) + bounce;
          body.worldPosZ = 0.04;
          osFacingYawOverride =
            walkDir === 0
              ? defaultRotationYRef.current
              : defaultRotationYRef.current + (walkDir > 0 ? 0.56 : -0.56);

          body.hips.roll = Math.sin(stepPhase) * 0.045;
          body.hips.yaw = Math.cos(stepPhase) * 0.06;
          body.spine.roll = -Math.sin(stepPhase) * 0.035;
          body.head.pitch = Math.abs(Math.sin(stepPhase)) * 0.03;

          if (walkDir !== 0) {
            body.leftLeg = {
              thighPitch: stride * 0.36,
              thighYaw: 0.03,
              thighRoll: 0.02,
              kneeBend: Math.max(0.06, -stride * 0.48 + 0.16),
              footPitch: stride * 0.1,
            };
            body.rightLeg = {
              thighPitch: -stride * 0.36,
              thighYaw: -0.03,
              thighRoll: -0.02,
              kneeBend: Math.max(0.06, stride * 0.48 + 0.16),
              footPitch: -stride * 0.1,
            };
            if (!isReacting) {
              leftArm = {
                upperDir: [0.24, -0.92, -stride * 0.34],
                bendDir: [-0.18, 0.08, 0.96],
                elbowBend: 0.46 + Math.max(0, stride) * 0.22,
                palmForwardTwist: 0.05,
                wristCurl: 0.18,
                wristSweep: 0.02,
                fingers: 'relaxed',
              };
              rightArm = {
                upperDir: [-0.24, -0.92, stride * 0.34],
                bendDir: [0.18, 0.08, 0.96],
                elbowBend: 0.46 + Math.max(0, -stride) * 0.22,
                palmForwardTwist: 0.05,
                wristCurl: 0.18,
                wristSweep: 0.02,
                fingers: 'relaxed',
              };
            }
          }
          boneSpeed = 7.6;
        } else if (osMode === 'peeking') {
          // Leaning in playfully from left or right edge of the mobile screen!
          const fromLeft = curOsPose.anchorX < 0.5;
          const leanSign = fromLeft ? 1 : -1;
          body.worldPosX = anchorWorldX;
          body.worldPosY = basePosYRef.current + (anchorWorldY + 0.86) + breathPrimary * 0.008;
          body.worldPosZ = 0.05;
          body.worldRotZ = -leanSign * 0.16;
          osFacingYawOverride = defaultRotationYRef.current + leanSign * 0.26;
          body.head.roll = leanSign * 0.18 + Math.sin(time * 2.2) * 0.04;
          body.head.yaw = leanSign * -0.14;
          const peekWave = Math.sin(time * 6.5);
          if (fromLeft) {
            leftArm = {
              upperDir: [0.76, 0.28 + peekWave * 0.06, 0.32],
              bendDir: [0.22 + peekWave * 0.22, 0.94, 0.22],
              elbowBend: 1.38 + peekWave * 0.16,
              palmForwardTwist: 0.15,
              wristCurl: -0.06,
              wristSweep: peekWave * 0.22,
              fingers: 'wave',
            };
          } else {
            rightArm = {
              upperDir: [-0.76, 0.28 + peekWave * 0.06, 0.32],
              bendDir: [-0.22 - peekWave * 0.22, 0.94, 0.22],
              elbowBend: 1.38 + peekWave * 0.16,
              palmForwardTwist: 0.15,
              wristCurl: -0.06,
              wristSweep: peekWave * 0.22,
              fingers: 'wave',
            };
          }
          boneSpeed = 6.8;
        }
      } else if (animStateRef.current.overlayWalkDir && animStateRef.current.overlayWalkDir !== 0) {
        // Anatomically grounded slow stroll:
        // Hands softly clasped behind lower back -> look down -> look front -> embarrassed -> shyly show hand
        const walkDir = animStateRef.current.overlayWalkDir;
        const stepPhase = time * 2.9;
        const leftSwing = Math.sin(stepPhase);
        const rightSwing = -leftSwing;
        const leftKneeLift = Math.max(0, Math.sin(stepPhase + 0.55));
        const rightKneeLift = Math.max(0, Math.sin(stepPhase + Math.PI + 0.55));
        const bob = (1 - Math.cos(stepPhase * 2)) * 0.010;
        const smoothEdge = (x: number, e0: number, e1: number) => {
          const u = THREE.MathUtils.clamp((x - e0) / Math.max(0.001, e1 - e0), 0, 1);
          return u * u * (3 - 2 * u);
        };
        const seqT = time % 16.0;
        const wFront = smoothEdge(seqT, 3.4, 4.6) * (1 - smoothEdge(seqT, 7.2, 8.2));
        const wShy = smoothEdge(seqT, 7.2, 8.4) * (1 - smoothEdge(seqT, 10.9, 11.9));
        const wHand = smoothEdge(seqT, 10.9, 12.1) * (1 - smoothEdge(seqT, 14.9, 15.9));
        const wDown = Math.max(0, 1 - wFront - wShy - wHand);

        body.worldPosY = basePosYRef.current + bob;
        osFacingYawOverride = defaultRotationYRef.current + (walkDir > 0 ? 0.30 : -0.30);
        body.hips.roll = leftSwing * 0.028;
        body.hips.yaw = leftSwing * 0.044;
        body.spine.yaw = -leftSwing * 0.026;
        body.spine.roll = -leftSwing * 0.022;
        body.chest.yaw = -leftSwing * 0.030;

        body.leftLeg = {
          thighPitch: leftSwing * 0.25,
          thighYaw: 0.02,
          thighRoll: 0.018,
          kneeBend: 0.06 + leftKneeLift * 0.42,
          footPitch: Math.max(0, -leftSwing) * 0.16 - Math.max(0, leftSwing) * 0.08 - leftKneeLift * 0.07,
        };
        body.rightLeg = {
          thighPitch: rightSwing * 0.25,
          thighYaw: -0.02,
          thighRoll: -0.018,
          kneeBend: 0.06 + rightKneeLift * 0.42,
          footPitch: Math.max(0, -rightSwing) * 0.16 - Math.max(0, rightSwing) * 0.08 - rightKneeLift * 0.07,
        };

        // Smooth crossfaded 4-beat expression & head arc
        body.head.pitch =
          wDown * (0.24 + Math.sin(time * 1.05) * 0.025) +
          wFront * 0.0 +
          wShy * 0.12 +
          wHand * 0.02;
        body.head.yaw =
          wDown * (Math.sin(time * 0.65) * 0.06) +
          wFront * (walkDir > 0 ? -0.24 : 0.24) +
          wShy * (walkDir > 0 ? 0.18 : -0.18) +
          wHand * (walkDir > 0 ? -0.20 : 0.20);
        body.head.roll =
          wDown * 0.04 +
          wFront * 0.03 +
          wShy * (walkDir > 0 ? -0.14 : 0.14) +
          wHand * 0.09;
        body.spine.pitch = wDown * 0.055 + wShy * 0.045 + wHand * -0.015;
        body.leftShoulder.z = wShy * 0.055;
        body.rightShoulder.z = -wShy * 0.055;
        body.leftShoulder.y = 0.06 * (1 - wHand) - 0.04 * wShy;
        body.rightShoulder.y = -0.06 * (1 - wHand) + 0.04 * wShy + 0.05 * wHand;

        if (wShy > 0.35) {
          blushAfterglowRef.current = {
            level: Math.max(blushAfterglowRef.current.level, 0.78 * wShy),
            decayAt: now + 1.8,
          };
        }

        if (!isReacting) {
          const claspLeftBack: ArmPoseSpec = {
            upperDir: [0.19, -0.86, -0.44],
            bendDir: [-0.90, 0.12, -0.40],
            elbowBend: 1.32,
            palmForwardTwist: -0.34,
            wristCurl: 0.22,
            wristSweep: 0.02,
            fingers: 'clasp',
          };
          const softLeftRelease: ArmPoseSpec = {
            upperDir: [0.22, -0.92, -0.10],
            bendDir: [-0.52, 0.10, 0.84],
            elbowBend: 0.62,
            palmForwardTwist: -0.18,
            wristCurl: 0.16,
            wristSweep: 0.02,
            fingers: 'relaxed',
          };
          const claspRightBack: ArmPoseSpec = {
            upperDir: [-0.20, -0.85, -0.46],
            bendDir: [0.90, 0.10, -0.41],
            elbowBend: 1.36,
            palmForwardTwist: -0.30,
            wristCurl: 0.20,
            wristSweep: -0.02,
            fingers: 'clasp',
          };
          const showHandRight: ArmPoseSpec = {
            upperDir: [-0.32, -0.58, 0.50],
            bendDir: [0.16, 0.46, 0.86],
            elbowBend: 1.36,
            palmForwardTwist: 0.30,
            wristCurl: -0.08,
            wristSweep: Math.sin(time * 2.0) * 0.09,
            fingers: 'open',
          };
          // Relax left arm slightly as right arm unclasps forward
          leftArm = lerpArmSpec(claspLeftBack, softLeftRelease, wHand * 0.72);
          // Outward clearance arc prevents the forearm from clipping through hip/skirt
          const wHandArc = Math.sin(wHand * Math.PI);
          const blendedRight = lerpArmSpec(claspRightBack, showHandRight, wHand);
          rightArm = {
            ...blendedRight,
            upperDir: [
              blendedRight.upperDir[0] - 0.30 * wHandArc,
              blendedRight.upperDir[1] - 0.06 * wHandArc,
              blendedRight.upperDir[2] + 0.14 * wHandArc,
            ],
            elbowBend: blendedRight.elbowBend - 0.28 * wHandArc,
          };
        }
        boneSpeed = 4.6;
      } else if (animStateRef.current.overlayPose && animStateRef.current.overlayPose !== 'none') {
        const pose = animStateRef.current.overlayPose;
        const smoothEdge = smoothEdgeAnim;
        if (pose === 'shy_hand') {
          // Smooth standing sequence: hands clasped behind back -> look down -> look front -> embarrassed -> show hand
          const seqT = time % 15.0;
          const wFront = smoothEdge(seqT, 3.0, 4.1) * (1 - smoothEdge(seqT, 6.4, 7.4));
          const wShy = smoothEdge(seqT, 6.4, 7.6) * (1 - smoothEdge(seqT, 10.2, 11.2));
          const wHand = smoothEdge(seqT, 10.2, 11.4) * (1 - smoothEdge(seqT, 13.9, 14.9));
          const wDown = Math.max(0, 1 - wFront - wShy - wHand);

          body.worldPosY = basePosYRef.current + breathPrimary * 0.008;
          body.hips.roll = Math.sin(time * 0.8) * 0.022;
          body.spine.roll = -Math.sin(time * 0.8) * 0.016;
          body.leftLeg = {
            thighPitch: 0.03,
            thighYaw: -0.06,
            thighRoll: 0.035,
            kneeBend: 0.08,
            footPitch: 0.0,
          };
          body.rightLeg = {
            thighPitch: 0.03,
            thighYaw: 0.06,
            thighRoll: -0.035,
            kneeBend: 0.08,
            footPitch: 0.0,
          };
          body.head.pitch =
            wDown * (0.22 + Math.sin(time * 0.9) * 0.02) +
            wFront * -0.01 +
            wShy * 0.13 +
            wHand * 0.02;
          body.head.yaw =
            wDown * (Math.sin(time * 0.7) * 0.05) +
            wFront * 0.0 +
            wShy * -0.18 +
            wHand * 0.05;
          body.head.roll =
            wDown * 0.04 + wFront * 0.03 + wShy * 0.14 + wHand * 0.08;
          body.spine.pitch = wDown * 0.05 + wShy * 0.045 + wHand * -0.015;
          body.leftShoulder.z = wShy * 0.06;
          body.rightShoulder.z = -wShy * 0.06;
          body.leftShoulder.y = 0.06 * (1 - wHand) - 0.045 * wShy;
          body.rightShoulder.y = -0.06 * (1 - wHand) + 0.045 * wShy + 0.05 * wHand;

          if (wShy > 0.35) {
            blushAfterglowRef.current = {
              level: Math.max(blushAfterglowRef.current.level, 0.82 * wShy),
              decayAt: now + 1.8,
            };
          }
          if (!isReacting) {
            const claspLeftBack: ArmPoseSpec = {
              upperDir: [0.19, -0.86, -0.44],
              bendDir: [-0.90, 0.12, -0.40],
              elbowBend: 1.32,
              palmForwardTwist: -0.34,
              wristCurl: 0.22,
              wristSweep: 0.02,
              fingers: 'clasp',
            };
            const softLeftRelease: ArmPoseSpec = {
              upperDir: [0.22, -0.92, -0.10],
              bendDir: [-0.52, 0.10, 0.84],
              elbowBend: 0.62,
              palmForwardTwist: -0.18,
              wristCurl: 0.16,
              wristSweep: 0.02,
              fingers: 'relaxed',
            };
            const claspRightBack: ArmPoseSpec = {
              upperDir: [-0.20, -0.85, -0.46],
              bendDir: [0.90, 0.10, -0.41],
              elbowBend: 1.36,
              palmForwardTwist: -0.30,
              wristCurl: 0.20,
              wristSweep: -0.02,
              fingers: 'clasp',
            };
            const showHandRight: ArmPoseSpec = {
              upperDir: [-0.32, -0.58, 0.50],
              bendDir: [0.16, 0.46, 0.86],
              elbowBend: 1.36,
              palmForwardTwist: 0.30,
              wristCurl: -0.08,
              wristSweep: Math.sin(time * 2.0) * 0.09,
              fingers: 'open',
            };
            leftArm = lerpArmSpec(claspLeftBack, softLeftRelease, wHand * 0.72);
            const wHandArc = Math.sin(wHand * Math.PI);
            const blendedRight = lerpArmSpec(claspRightBack, showHandRight, wHand);
            rightArm = {
              ...blendedRight,
              upperDir: [
                blendedRight.upperDir[0] - 0.30 * wHandArc,
                blendedRight.upperDir[1] - 0.06 * wHandArc,
                blendedRight.upperDir[2] + 0.14 * wHandArc,
              ],
              elbowBend: blendedRight.elbowBend - 0.28 * wHandArc,
            };
          }
          boneSpeed = 4.2;
        } else if (pose === 'sit') {
          // Grounded, cozy seated pose with asymmetric leg sway, soft forearms resting inward, and calm glances
          const legSwingA = Math.sin(time * 1.18) * 0.115;
          const legSwingB = Math.sin(time * 1.18 + 2.05) * 0.105;
          const sitSway = Math.sin(time * 0.62);
          body.worldPosY = basePosYRef.current - 0.30 + breathPrimary * 0.006;
          body.hips.pitch = -0.08;
          body.hips.roll = sitSway * 0.014;
          body.spine.pitch = 0.075 + Math.sin(time * 0.9) * 0.016;
          body.spine.roll = -sitSway * 0.018;
          body.chest.pitch = 0.03;
          body.head.roll = Math.sin(time * 0.70) * 0.075;
          body.head.yaw = Math.sin(time * 0.46) * 0.12;
          body.head.pitch = 0.04 + Math.sin(time * 0.85) * 0.02;
          body.leftLeg = {
            thighPitch: 1.50,
            thighYaw: 0.04,
            thighRoll: 0.025,
            kneeBend: 1.44 + legSwingA,
            footPitch: -0.22 + legSwingA * 0.24,
          };
          body.rightLeg = {
            thighPitch: 1.47,
            thighYaw: -0.04,
            thighRoll: -0.025,
            kneeBend: 1.40 + legSwingB,
            footPitch: -0.22 + legSwingB * 0.24,
          };
          if (!isReacting) {
            leftArm = {
              upperDir: [0.22, -0.85, 0.36],
              bendDir: [-0.74, 0.16, 0.65],
              elbowBend: 1.04,
              palmForwardTwist: -0.32,
              wristCurl: 0.18,
              wristSweep: 0.04,
              fingers: 'relaxed',
            };
            rightArm = {
              upperDir: [-0.22, -0.85, 0.36],
              bendDir: [0.74, 0.16, 0.65],
              elbowBend: 1.04,
              palmForwardTwist: -0.32,
              wristCurl: 0.18,
              wristSweep: -0.04,
              fingers: 'relaxed',
            };
          }
          boneSpeed = 3.2;
        } else if (pose === 'stretch') {
          // 3-beat breathing overhead stretch: inhale & rise -> gentle arch & side sway -> exhale & soften down
          const stT = time % 7.5;
          const wRise = smoothEdge(stT, 0.4, 2.0) * (1 - smoothEdge(stT, 5.2, 6.8));
          const sideDrift = Math.sin(time * 0.92) * 0.065 * wRise;
          body.worldPosY = basePosYRef.current + wRise * 0.012 + breathPrimary * 0.006;
          body.hips.roll = sideDrift * 0.55;
          body.spine.pitch = -0.13 * wRise;
          body.spine.roll = -sideDrift;
          body.chest.pitch = -0.09 * wRise;
          body.upperChest.pitch = -0.05 * wRise;
          body.leftShoulder.z = 0.14 * wRise;
          body.rightShoulder.z = -0.14 * wRise;
          body.head.pitch = -0.11 * wRise;
          body.head.roll = sideDrift * 1.1;
          if (!isReacting) {
            const stretchUpLeft: ArmPoseSpec = {
              upperDir: [0.30, 0.88, 0.12],
              bendDir: [-0.14, 0.96, 0.10],
              elbowBend: 0.24 + Math.max(0, sideDrift * 1.8),
              palmForwardTwist: 0.10,
              wristCurl: -0.10,
              wristSweep: 0.04,
              fingers: 'open',
            };
            const stretchUpRight: ArmPoseSpec = {
              upperDir: [-0.30, 0.88, 0.12],
              bendDir: [0.14, 0.96, 0.10],
              elbowBend: 0.24 + Math.max(0, -sideDrift * 1.8),
              palmForwardTwist: 0.10,
              wristCurl: -0.10,
              wristSweep: -0.04,
              fingers: 'open',
            };
            leftArm = lerpArmSpec(relaxedLeft, stretchUpLeft, wRise);
            rightArm = lerpArmSpec(relaxedRight, stretchUpRight, wRise);
          }
          boneSpeed = 3.0;
        } else if (pose === 'bounce') {
          // Grounded rhythmic side-to-side sway with synced knee-spring flex and clasped hands behind back
          const beat = time * 2.1;
          const sway = Math.sin(beat);
          const spring = 0.5 * (1 - Math.cos(beat * 2));
          const bThigh = 0.04 + (1 - spring) * 0.07;
          const bKnee = 0.08 + (1 - spring) * 0.14;
          body.worldPosY = basePosYRef.current - legKneeDrop(bThigh, bKnee);
          body.hips.roll = sway * 0.045;
          body.hips.yaw = -sway * 0.035;
          body.spine.roll = -sway * 0.035;
          body.chest.yaw = sway * 0.032;
          body.chest.roll = -sway * 0.022;
          body.leftShoulder.z = Math.max(0, sway) * 0.025;
          body.rightShoulder.z = -Math.max(0, -sway) * 0.025;
          body.head.roll = sway * 0.08;
          body.head.pitch = 0.02 + spring * 0.015;
          body.leftLeg = {
            thighPitch: bThigh,
            thighYaw: -0.04,
            thighRoll: 0.025,
            kneeBend: bKnee,
            footPitch: 0.0,
          };
          body.rightLeg = {
            thighPitch: bThigh,
            thighYaw: 0.04,
            thighRoll: -0.025,
            kneeBend: bKnee,
            footPitch: 0.0,
          };
          if (!isReacting) {
            leftArm = {
              upperDir: [0.19, -0.86, -0.44],
              bendDir: [-0.90, 0.12, -0.40],
              elbowBend: 1.32,
              palmForwardTwist: -0.34,
              wristCurl: 0.22,
              wristSweep: 0.02,
              fingers: 'clasp',
            };
            rightArm = {
              upperDir: [-0.20, -0.85, -0.46],
              bendDir: [0.90, 0.10, -0.41],
              elbowBend: 1.36,
              palmForwardTwist: -0.30,
              wristCurl: 0.20,
              wristSweep: -0.02,
              fingers: 'clasp',
            };
          }
          body.leftShoulder.y = 0.05;
          body.rightShoulder.y = -0.05;
          boneSpeed = 3.6;
        } else if (pose === 'sleepy') {
          // Grounded drowsy sleepyhead: knee-drop locked sway, slow nod-off & cute startled catch overshoot
          const nodCycle = time % 5.5;
          const nodProgress =
            nodCycle < 3.6
              ? Math.pow(nodCycle / 3.6, 1.8)
              : nodCycle < 4.15
              ? Math.max(0, 1 - (nodCycle - 3.6) / 0.55)
              : Math.sin(((nodCycle - 4.15) / 1.35) * Math.PI) * -0.08;
          const nodDrop = nodProgress * 0.22;
          const sway = Math.sin(time * 0.58);
          const dizzyRoll = Math.sin(time * 1.16) * 0.15;
          const slpThigh = 0.08 + Math.max(0, nodProgress) * 0.08;
          const slpKnee = 0.15 + Math.max(0, nodProgress) * 0.14;

          body.worldPosY = basePosYRef.current - legKneeDrop(slpThigh, slpKnee) + breathPrimary * 0.008;
          body.hips.roll = sway * 0.038;
          body.spine.roll = sway * 0.048;
          body.spine.pitch = 0.07 + nodDrop * 0.42;
          body.chest.pitch = 0.05;
          body.leftShoulder.z = -0.065;
          body.rightShoulder.z = 0.065;
          body.leftShoulder.y = -0.04;
          body.rightShoulder.y = 0.04;
          body.head.pitch = 0.14 + nodDrop;
          body.head.roll = dizzyRoll;
          body.head.yaw = Math.sin(time * 0.58) * 0.16;
          body.leftLeg = {
            thighPitch: slpThigh,
            thighYaw: 0.02,
            thighRoll: 0.02,
            kneeBend: slpKnee,
            footPitch: 0.0,
          };
          body.rightLeg = {
            thighPitch: slpThigh * 0.94,
            thighYaw: -0.02,
            thighRoll: -0.02,
            kneeBend: slpKnee * 0.92,
            footPitch: 0.0,
          };
          if (!isReacting) {
            leftArm = {
              upperDir: [0.18, -0.96, 0.18],
              bendDir: [-0.08, 0.16, 0.92],
              elbowBend: 0.36 + Math.max(0, nodProgress) * 0.08,
              palmForwardTwist: 0.0,
              wristCurl: 0.22,
              wristSweep: 0.0,
              fingers: 'relaxed',
            };
            rightArm = {
              upperDir: [-0.18, -0.96, 0.18],
              bendDir: [0.08, 0.16, 0.92],
              elbowBend: 0.36 + Math.max(0, nodProgress) * 0.08,
              palmForwardTwist: 0.0,
              wristCurl: 0.22,
              wristSweep: 0.0,
              fingers: 'relaxed',
            };
          }
          boneSpeed = 2.8;
        } else if (pose === 'hair_touch') {
          // Slow, 2-beat delicate hair touch: lift right hand on outward arc, softly comb/tuck side hair, lower smoothly
          const seqT = time % 11.2;
          const wTouch = smoothEdge(seqT, 1.6, 3.8) * (1 - smoothEdge(seqT, 7.8, 10.0));
          const hairArc = Math.sin(wTouch * Math.PI);
          const strokeWave = Math.sin(time * 1.65);
          const strokeDrag = Math.cos(time * 1.65);
          const strokeDown = Math.max(0, -strokeWave);
          const calmSway = Math.sin(time * 0.62);

          body.worldPosY = basePosYRef.current + breathPrimary * 0.008;
          body.hips.roll = calmSway * 0.018 + wTouch * 0.024;
          body.spine.roll = -calmSway * 0.014 - wTouch * 0.018;
          body.spine.pitch = 0.015 + wTouch * 0.012;
          body.leftLeg = {
            thighPitch: 0.025,
            thighYaw: -0.06,
            thighRoll: 0.032,
            kneeBend: 0.075,
            footPitch: 0.0,
          };
          body.rightLeg = {
            thighPitch: 0.025,
            thighYaw: 0.06,
            thighRoll: -0.032,
            kneeBend: 0.075,
            footPitch: 0.0,
          };
          body.rightShoulder.z = (-0.06 + strokeDown * 0.022) * wTouch;
          body.rightShoulder.y = -0.028 * wTouch;
          body.leftShoulder.z = 0.014;
          body.head.pitch = 0.02 + wTouch * (0.035 + strokeDown * 0.018);
          body.head.yaw = calmSway * 0.04 + wTouch * 0.085;
          body.head.roll = calmSway * 0.025 + wTouch * (-0.135 - strokeDown * 0.02);

          if (wTouch > 0.30) {
            blushAfterglowRef.current = {
              level: Math.max(blushAfterglowRef.current.level, 0.40 * wTouch),
              decayAt: now + 1.4,
            };
          }

          if (!isReacting) {
            const restRight: ArmPoseSpec = {
              upperDir: [-0.18, -0.95, 0.16],
              bendDir: [0.22, 0.08, 0.96],
              elbowBend: 0.34,
              palmForwardTwist: -0.10,
              wristCurl: 0.14,
              wristSweep: 0.0,
              fingers: 'relaxed',
            };
            const touchRight: ArmPoseSpec = {
              upperDir: [-0.46 - strokeWave * 0.035, -0.44 - strokeDown * 0.065, 0.74],
              bendDir: [0.24, 0.91, 0.30],
              elbowBend: 1.92 - strokeDown * 0.20,
              palmForwardTwist: 0.22 + strokeWave * 0.08,
              wristCurl: 0.24 + strokeDown * 0.14,
              wristSweep: 0.06 + strokeDrag * 0.08,
              fingers: wTouch > 0.32 ? 'hairBrush' : 'relaxed',
            };
            const blendedRight = lerpArmSpec(restRight, touchRight, wTouch);
            leftArm = {
              upperDir: [0.18, -0.95, 0.16],
              bendDir: [-0.22, 0.08, 0.96],
              elbowBend: 0.34,
              palmForwardTwist: -0.10,
              wristCurl: 0.14,
              wristSweep: 0.0,
              fingers: 'relaxed',
            };
            rightArm = {
              ...blendedRight,
              upperDir: [
                blendedRight.upperDir[0] - 0.17 * hairArc,
                blendedRight.upperDir[1] - 0.04 * hairArc,
                blendedRight.upperDir[2] + 0.09 * hairArc,
              ],
              elbowBend: blendedRight.elbowBend - 0.20 * hairArc,
            };
          }
          boneSpeed = 3.0;
        } else if (pose === 'curious_lean') {
          // Curious lean-in: grounded forward weight shift, counter-pitched eyes locked forward, asymmetric hands
          const seqT = time % 10.5;
          const wLean = smoothEdge(seqT, 1.2, 3.0) * (1 - smoothEdge(seqT, 7.4, 9.4));
          const inspectSway = Math.sin(time * 0.92);
          const lThigh = 0.025 + 0.135 * wLean;
          const lKnee = 0.07 + 0.15 * wLean;
          const rThigh = 0.025 - 0.115 * wLean;
          const rKnee = 0.07 + 0.04 * wLean;

          body.worldPosY =
            basePosYRef.current -
            Math.min(legKneeDrop(lThigh, lKnee), legKneeDrop(rThigh, rKnee)) +
            breathPrimary * 0.008;
          body.worldPosZ = 0.06 * wLean;
          body.hips.pitch = 0.08 * wLean;
          body.hips.roll = 0.036 * wLean + inspectSway * 0.012;
          body.hips.yaw = -0.045 * wLean;
          body.spine.pitch = 0.12 * wLean;
          body.spine.roll = -0.022 * wLean;
          body.chest.pitch = 0.06 * wLean;
          body.upperChest.pitch = 0.03 * wLean;
          body.leftShoulder.y = -0.038 * wLean;
          body.rightShoulder.y = 0.038 * wLean;
          body.leftShoulder.z = -0.018 * wLean;
          body.rightShoulder.z = 0.018 * wLean;
          body.leftLeg = {
            thighPitch: lThigh,
            thighYaw: -0.04,
            thighRoll: 0.025,
            kneeBend: lKnee,
            footPitch: 0.0,
          };
          body.rightLeg = {
            thighPitch: rThigh,
            thighYaw: 0.08,
            thighRoll: -0.03,
            kneeBend: rKnee,
            footPitch: 0.07 * wLean,
          };
          // Counter-pitch head fully (-0.29) so eyes lock straight onto the screen while leaning closer
          body.head.pitch = -0.29 * wLean;
          body.head.roll = 0.15 * wLean + Math.sin(time * 1.08) * 0.045 * wLean;
          body.head.yaw = 0.05 * wLean + Math.sin(time * 0.72) * 0.055 * wLean;

          if (!isReacting) {
            const leanLeft: ArmPoseSpec = {
              upperDir: [0.24, -0.85, 0.46],
              bendDir: [-0.48, 0.20, 0.86],
              elbowBend: 0.74,
              palmForwardTwist: -0.18,
              wristCurl: 0.15,
              wristSweep: 0.04,
              fingers: 'relaxed',
            };
            const leanRight: ArmPoseSpec = {
              upperDir: [-0.28, -0.82, 0.50],
              bendDir: [0.54, 0.28, 0.80],
              elbowBend: 0.98 + inspectSway * 0.04,
              palmForwardTwist: -0.14,
              wristCurl: 0.18,
              wristSweep: -0.04,
              fingers: 'relaxed',
            };
            leftArm = lerpArmSpec(relaxedLeft, leanLeft, wLean);
            rightArm = lerpArmSpec(relaxedRight, leanRight, wLean);
          }
          boneSpeed = 3.2;
        } else if (pose === 'curtsy') {
          // Small curtsy: pinch sides of skirt delicately, outward arc, real knee-drop ground lock, soft bow & cute peek-up
          const seqT = time % 10.0;
          const wSkirt = smoothEdge(seqT, 0.8, 2.4) * (1 - smoothEdge(seqT, 6.8, 8.6));
          const wDip = smoothEdge(seqT, 2.2, 4.4) * (1 - smoothEdge(seqT, 6.2, 8.0));
          const skirtArc = Math.sin(wSkirt * Math.PI);
          const lThigh = 0.025 + 0.275 * wDip;
          const lKnee = 0.07 + 0.41 * wDip;
          const rThigh = 0.025 + 0.035 * wDip;
          const rKnee = 0.07 + 0.47 * wDip;

          body.worldPosY =
            basePosYRef.current -
            Math.min(legKneeDrop(lThigh, lKnee), legKneeDrop(rThigh, rKnee)) +
            breathPrimary * 0.006;
          body.hips.pitch = 0.04 * wDip;
          body.hips.roll = 0.022 * wDip;
          body.spine.pitch = 0.12 * wDip;
          body.chest.pitch = 0.06 * wDip;
          body.leftShoulder.z = 0.02 * wSkirt;
          body.rightShoulder.z = -0.02 * wSkirt;
          body.leftLeg = {
            thighPitch: lThigh,
            thighYaw: -0.05 - 0.07 * wDip,
            thighRoll: 0.03 + 0.015 * wDip,
            kneeBend: lKnee,
            footPitch: -0.04 * wDip,
          };
          body.rightLeg = {
            thighPitch: rThigh,
            thighYaw: 0.05 + 0.09 * wDip,
            thighRoll: -0.03 + 0.01 * wDip,
            kneeBend: rKnee,
            footPitch: 0.08 * wDip,
          };
          body.head.pitch = 0.02 + 0.12 * wDip * (1 - 0.38 * wDip);
          body.head.roll = 0.045 * wDip;
          body.head.yaw = Math.sin(time * 0.65) * 0.025;

          if (wDip > 0.26) {
            blushAfterglowRef.current = {
              level: Math.max(blushAfterglowRef.current.level, 0.54 * wDip),
              decayAt: now + 1.6,
            };
          }

          if (!isReacting) {
            const skirtLeft: ArmPoseSpec = {
              upperDir: [0.46 + 0.10 * wDip, -0.83, 0.18],
              bendDir: [-0.88, 0.10, 0.46],
              elbowBend: 0.90 + 0.22 * wDip,
              palmForwardTwist: -0.32,
              wristCurl: 0.30,
              wristSweep: 0.12,
              fingers: wSkirt > 0.28 ? 'pinch' : 'relaxed',
            };
            const skirtRight: ArmPoseSpec = {
              upperDir: [-0.46 - 0.10 * wDip, -0.83, 0.18],
              bendDir: [0.88, 0.10, 0.46],
              elbowBend: 0.90 + 0.22 * wDip,
              palmForwardTwist: -0.32,
              wristCurl: 0.30,
              wristSweep: -0.12,
              fingers: wSkirt > 0.28 ? 'pinch' : 'relaxed',
            };
            const blLeft = lerpArmSpec(relaxedLeft, skirtLeft, wSkirt);
            const blRight = lerpArmSpec(relaxedRight, skirtRight, wSkirt);
            leftArm = {
              ...blLeft,
              upperDir: [blLeft.upperDir[0] + 0.09 * skirtArc, blLeft.upperDir[1], blLeft.upperDir[2]],
            };
            rightArm = {
              ...blRight,
              upperDir: [blRight.upperDir[0] - 0.09 * skirtArc, blRight.upperDir[1], blRight.upperDir[2]],
            };
          }
          boneSpeed = 3.0;
        }
      }

      // =========================================================
      // APPLY TO VRM AVATAR (BONES BEFORE vrm.update SO SPRING BONES REACT CLEANLY!)
      // =========================================================
      if (vrm) {
        vrm.scene.scale.set(targetScale, targetScale, targetScale);
        vrm.scene.position.x = lerpNum(
          vrm.scene.position.x,
          body.worldPosX,
          1 - Math.exp(-5.5 * dt)
        );
        vrm.scene.position.y = lerpNum(
          vrm.scene.position.y,
          curOsMode ? body.worldPosY : body.worldPosY - (uScale - 1.0) * 0.32,
          1 - Math.exp(-6.5 * dt)
        );
        vrm.scene.position.z = lerpNum(
          vrm.scene.position.z,
          body.worldPosZ,
          1 - Math.exp(-6.5 * dt)
        );
        vrm.scene.rotation.z = lerpNum(
          vrm.scene.rotation.z,
          body.worldRotZ,
          1 - Math.exp(-7.0 * dt)
        );
        vrm.scene.rotation.y = lerpNum(
          vrm.scene.rotation.y,
          osFacingYawOverride !== null ? osFacingYawOverride : targetRotationYRef.current,
          1 - Math.exp(-8.5 * dt)
        );

        const humanoid = vrm.humanoid;
        if (humanoid) {
          // Torso & Spine (S-curve contrapposto + breathing)
          dampEuler(
            humanoid.getNormalizedBoneNode('hips'),
            s * body.hips.pitch,
            body.hips.yaw,
            -s * body.hips.roll,
            boneSpeed,
            dt
          );
          dampEuler(
            humanoid.getNormalizedBoneNode('spine'),
            s * body.spine.pitch,
            body.spine.yaw,
            -s * body.spine.roll,
            boneSpeed,
            dt
          );
          dampEuler(
            humanoid.getNormalizedBoneNode('chest'),
            s * body.chest.pitch,
            body.chest.yaw,
            -s * body.chest.roll,
            boneSpeed,
            dt
          );
          dampEuler(
            humanoid.getNormalizedBoneNode('upperChest'),
            s * body.upperChest.pitch,
            body.upperChest.yaw,
            -s * body.upperChest.roll,
            boneSpeed,
            dt
          );

          // Shoulders
          dampEuler(
            humanoid.getNormalizedBoneNode('leftShoulder'),
            0,
            body.leftShoulder.y,
            s * body.leftShoulder.z,
            boneSpeed,
            dt
          );
          dampEuler(
            humanoid.getNormalizedBoneNode('rightShoulder'),
            0,
            body.rightShoulder.y,
            s * body.rightShoulder.z,
            boneSpeed,
            dt
          );

          // Neck & Head: distribute a natural anatomical fraction of head turn/tilt/nod into the neck
          const neckShareRoll = body.head.roll * 0.28;
          const neckSharePitch = body.head.pitch * 0.26;
          const neckShareYaw = body.head.yaw * 0.24;
          dampEuler(
            humanoid.getNormalizedBoneNode('neck'),
            s * (body.neck.pitch + neckSharePitch),
            body.neck.yaw + neckShareYaw,
            -s * (body.neck.roll + neckShareRoll),
            boneSpeed * 1.1,
            dt
          );
          dampEuler(
            humanoid.getNormalizedBoneNode('head'),
            s * (body.head.pitch - neckSharePitch),
            body.head.yaw - neckShareYaw,
            -s * (body.head.roll - neckShareRoll),
            boneSpeed * 1.18,
            dt
          );

          // Lower Body & Legs (Contrapposto knee soften + grounded ankle compensation including hip pitch when standing)
          const isSeatedOrAirborne =
            animStateRef.current.overlayPose === 'sit' ||
            (curOsMode &&
              (curOsPose?.mode === 'perched' ||
                curOsPose?.mode === 'watching' ||
                curOsPose?.mode === 'blocking'));
          const hipFootComp = isSeatedOrAirborne ? 0 : body.hips.pitch;

          dampEuler(
            humanoid.getNormalizedBoneNode('leftUpperLeg'),
            -s * body.leftLeg.thighPitch,
            body.leftLeg.thighYaw,
            s * body.leftLeg.thighRoll,
            boneSpeed * 0.8,
            dt
          );
          dampEuler(
            humanoid.getNormalizedBoneNode('leftLowerLeg'),
            s * body.leftLeg.kneeBend,
            0,
            0,
            boneSpeed * 0.85,
            dt
          );
          dampEuler(
            humanoid.getNormalizedBoneNode('leftFoot'),
            s * (body.leftLeg.thighPitch - body.leftLeg.kneeBend - hipFootComp + body.leftLeg.footPitch),
            0,
            0,
            boneSpeed * 0.85,
            dt
          );

          dampEuler(
            humanoid.getNormalizedBoneNode('rightUpperLeg'),
            -s * body.rightLeg.thighPitch,
            body.rightLeg.thighYaw,
            s * body.rightLeg.thighRoll,
            boneSpeed * 0.8,
            dt
          );
          dampEuler(
            humanoid.getNormalizedBoneNode('rightLowerLeg'),
            s * body.rightLeg.kneeBend,
            0,
            0,
            boneSpeed * 0.85,
            dt
          );
          dampEuler(
            humanoid.getNormalizedBoneNode('rightFoot'),
            s * (body.rightLeg.thighPitch - body.rightLeg.kneeBend - hipFootComp + body.rightLeg.footPitch),
            0,
            0,
            boneSpeed * 0.85,
            dt
          );

          // Arms, Forearms, Wrists & All Fingers
          solveAndApplyArm(humanoid, 'left', leftArm, s, boneSpeed, dt, time);
          solveAndApplyArm(humanoid, 'right', rightArm, s, boneSpeed, dt, time);
        }

        // Update Smoothed Expressions, Lip-sync & Eye Blink
        updateVRMExpressions(vrm, curEmotion, curViseme, curVisemeOpenness, dt, currentBlinkAmount);

        // Eye LookAt aimed cleanly at camera eye level, with expressive shy/pouty eye-gaze aversion!
        if (vrm.lookAt) {
          let gazeShiftX = 0;
          let gazeShiftY = 0;
          const activeReactionType = isReacting ? reaction.type : curEmotion;
          if (activeReactionType === 'embarrassed') {
            // Shy averted eyes darting sideways & downward when flustered
            gazeShiftX = 0.65 + Math.sin(time * 3.1) * 0.18;
            gazeShiftY = -0.32;
          } else if (activeReactionType === 'shy' || activeReactionType === 'blush') {
            gazeShiftX = -0.42 + Math.sin(time * 1.9) * 0.12;
            gazeShiftY = -0.18;
          } else if (activeReactionType === 'pout' || activeReactionType === 'angry') {
            gazeShiftX = 0.52;
            gazeShiftY = 0.14;
          } else if (curThinking) {
            gazeShiftX = 0.45;
            gazeShiftY = 0.25;
          } else if (curOsMode && curOsPose?.targetX !== undefined && curOsPose?.targetY !== undefined) {
            const tx = screenToWorldX(curOsPose.targetX);
            const ty = screenToWorldY(curOsPose.targetY);
            gazeShiftX = THREE.MathUtils.clamp((tx - vrm.scene.position.x) * 0.55, -0.75, 0.75);
            gazeShiftY = THREE.MathUtils.clamp((ty - 0.5) * 0.35, -0.35, 0.35);
          }

          _lookAtTarget.set(
            mousePosRef.current.x * 0.85 + saccadeOffset.x * 1.6 + gazeShiftX,
            0.58 + mousePosRef.current.y * 0.42 + saccadeOffset.y * 1.4 + gazeShiftY,
            camera.position.z
          );
          vrm.lookAt.lookAt(_lookAtTarget);
        }

        // Update zero-thrash interactive hit box in OS mode so taps hit her body while empty space passes through
        if (curOsMode && osHitBoxRef.current) {
          const ndcX = vrm.scene.position.x / Math.max(0.01, halfViewW);
          const torsoWorldY =
            vrm.scene.position.y + (curOsPose?.mode === 'perched' || curOsPose?.mode === 'watching' || curOsPose?.mode === 'blocking' ? 1.16 : 0.92) * effectiveUScale;
          const ndcY = (torsoWorldY - camera.position.y) / Math.max(0.01, halfViewH);
          const px = (ndcX * 0.5 + 0.5) * (container.clientWidth || 360);
          const py = (-ndcY * 0.5 + 0.5) * (container.clientHeight || 640);
          osHitBoxRef.current.style.transform = `translate3d(${Math.round(px)}px, ${Math.round(py)}px, 0) translate(-50%, -50%)`;
        }

        // Reset active granular nuance morphs to 0 before vrm.update so unbound targets fade out cleanly while VRM presets stay authoritative
        const morphMapReset = faceMorphTargetsRef.current;
        const nuanceCacheReset = nuanceStateRef.current;
        for (const key of Object.keys(nuanceCacheReset)) {
          if ((nuanceCacheReset[key] ?? 0) > 0.001) {
            const list = morphMapReset[key as FaceNuanceKey];
            if (list) {
              for (const b of list) {
                if (b.mesh.morphTargetInfluences && b.index < b.mesh.morphTargetInfluences.length) {
                  b.mesh.morphTargetInfluences[b.index] = 0;
                }
              }
            }
          }
        }

        // Sync spring bones (hair, ribbons, skirt) and expression manager AFTER setting poses
        vrm.update(dt);

        // Apply granular eyebrow/eye/mouth morph nuances and 3D head-attached red cheek blush AFTER vrm.update
        updateFaceNuancesAndBlush(curEmotion, curViseme, curVisemeOpenness, dt, time);
      }

      // Rotate 2099 hologram pedestal rings
      pedestalGroup.rotation.y = time * 0.2;
      outerRingMesh.rotation.z = time * 0.35;
      innerRingMesh.rotation.z = -time * 0.5;

      // Smooth Camera Zoom & Framing Lerping (frame-rate independent)
      const camAlpha = 1 - Math.exp(-5.0 * dt);
      cameraDistanceRef.current = lerpNum(
        cameraDistanceRef.current,
        targetCameraDistanceRef.current,
        camAlpha
      );
      camera.position.z = cameraDistanceRef.current;
      camera.position.y = lerpNum(camera.position.y, targetCameraPosYRef.current, camAlpha);
      camera.lookAt(0, camera.position.y, 0);

      if (overlayRT && overlayQuadScene && overlayQuadCamera) {
        renderer.setRenderTarget(overlayRT);
        renderer.clear();
        renderer.render(scene, camera);
        renderer.setRenderTarget(null);
        renderer.clear();
        renderer.render(overlayQuadScene, overlayQuadCamera);
      } else {
        renderer.render(scene, camera);
      }
    };

    animate();

    // Mouse Move Parallax & Drag
    const handleMouseMove = (e: MouseEvent) => {
      const rect = container.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const y = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
      mousePosRef.current = { x, y };

      if (isDraggingRef.current) {
        const deltaX = e.clientX - dragStartRef.current.x;
        targetRotationYRef.current = dragStartRef.current.rotY + deltaX * 0.01;
      }
    };

    const handleMouseDown = (e: MouseEvent) => {
      if (e.button === 0) {
        isDraggingRef.current = true;
        dragStartRef.current = {
          x: e.clientX,
          y: e.clientY,
          rotY: targetRotationYRef.current,
        };
      }
    };

    const handleMouseUp = () => {
      isDraggingRef.current = false;
    };

    // Wheel Zoom Support
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      hasManualZoomRef.current = true;
      targetCameraDistanceRef.current = THREE.MathUtils.clamp(
        targetCameraDistanceRef.current + e.deltaY * 0.0025,
        1.15,
        4.8
      );
    };

    // Mobile Touch Drag & Pinch-to-Zoom
    let initialPinchDist = 0;
    let initialPinchCamDist = 2.75;

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        isDraggingRef.current = true;
        dragStartRef.current = {
          x: e.touches[0].clientX,
          y: e.touches[0].clientY,
          rotY: targetRotationYRef.current,
        };
      } else if (e.touches.length === 2) {
        isDraggingRef.current = false;
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        initialPinchDist = Math.hypot(dx, dy);
        initialPinchCamDist = targetCameraDistanceRef.current;
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 1 && isDraggingRef.current) {
        const deltaX = e.touches[0].clientX - dragStartRef.current.x;
        targetRotationYRef.current = dragStartRef.current.rotY + deltaX * 0.012;
      } else if (e.touches.length === 2 && initialPinchDist > 0) {
        hasManualZoomRef.current = true;
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const currentDist = Math.hypot(dx, dy);
        const factor = initialPinchDist / Math.max(10, currentDist);
        targetCameraDistanceRef.current = THREE.MathUtils.clamp(
          initialPinchCamDist * factor,
          1.15,
          4.8
        );
      }
    };

    const handleTouchEnd = () => {
      isDraggingRef.current = false;
      initialPinchDist = 0;
    };

    // 3D Raycasting Tap / Click Handler for Physical Reactions
    const handleCanvasClick = (e: MouseEvent) => {
      if (Math.abs(e.clientX - dragStartRef.current.x) > 6) return;

      const rect = container.getBoundingClientRect();
      const mouse = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -(((e.clientY - rect.top) / rect.height) * 2 - 1)
      );

      const clickXPercent = ((e.clientX - rect.left) / rect.width) * 100;
      const clickYPercent = ((e.clientY - rect.top) / rect.height) * 100;

      raycasterRef.current.setFromCamera(mouse, camera);

      const activeSceneObj = currentVrmRef.current?.scene;

      if (activeSceneObj) {
        const intersects = raycasterRef.current.intersectObjects(
          activeSceneObj.children,
          true
        );

        if (intersects.length > 0) {
          const hitPoint = intersects[0].point;
          const currentY = activeSceneObj.position.y;
          const relY = hitPoint.y - currentY;

          if (relY > 0.95) {
            if (Math.abs(hitPoint.x) < 0.12 && relY > 1.05) {
              triggerPhysicalReaction('pat', clickXPercent, clickYPercent);
            } else if (hitPoint.x < 0) {
              triggerPhysicalReaction('poke_left', clickXPercent, clickYPercent);
            } else {
              triggerPhysicalReaction('poke_right', clickXPercent, clickYPercent);
            }
          } else {
            triggerPhysicalReaction('shy', clickXPercent, clickYPercent);
          }
        } else {
          triggerPhysicalReaction('knock', clickXPercent, clickYPercent);
        }
      } else {
        triggerPhysicalReaction('knock', clickXPercent, clickYPercent);
      }
    };

    container.addEventListener('mousemove', handleMouseMove);
    container.addEventListener('mousedown', handleMouseDown);
    container.addEventListener('click', handleCanvasClick);
    container.addEventListener('wheel', handleWheel, { passive: false });
    container.addEventListener('touchstart', handleTouchStart, { passive: true });
    container.addEventListener('touchmove', handleTouchMove, { passive: true });
    container.addEventListener('touchend', handleTouchEnd);
    window.addEventListener('mouseup', handleMouseUp);

    // 8. Start loading initial VRM model now that scene is fully initialized
    const initialTarget = pendingLoadRef.current || customVrmUrl || DEFAULT_VRM_PATH;
    pendingLoadRef.current = null;
    loadedUrlRef.current = typeof initialTarget === 'string' ? initialTarget : 'custom_file';
    loadVRMModel(initialTarget);

    return () => {
      isMountedRef.current = false;
      activeLoadIdRef.current += 1;
      cancelInflightRef.current?.();
      cancelInflightRef.current = null;
      cancelAnimationFrame(animationFrameId);
      if (resizeReqId !== null) cancelAnimationFrame(resizeReqId);
      resizeObserver.disconnect();
      container.removeEventListener('mousemove', handleMouseMove);
      container.removeEventListener('mousedown', handleMouseDown);
      container.removeEventListener('click', handleCanvasClick);
      container.removeEventListener('wheel', handleWheel);
      container.removeEventListener('touchstart', handleTouchStart);
      container.removeEventListener('touchmove', handleTouchMove);
      container.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('mouseup', handleMouseUp);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);

      disposeCheekOverlays();
      faceMorphTargetsRef.current = {};
      if (currentVrmRef.current && sceneRef.current) {
        sceneRef.current.remove(currentVrmRef.current.scene);
        VRMUtils.deepDispose(currentVrmRef.current.scene);
        currentVrmRef.current = null;
      }
      sceneRef.current = null;
      rendererRef.current = null;
      cameraRef.current = null;
      overlayRT?.dispose();
      overlayQuadGeo?.dispose();
      overlayBlitMat?.dispose();
      loadedUrlRef.current = null;
      renderer.dispose();
    };
  }, []); // Run ONCE on mount

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (onUploadVrmFile) {
      suppressNextCustomUrlRef.current = true;
    }
    loadVRMModel(file);
    if (onUploadVrmFile) onUploadVrmFile(file);
  };

  const handleResetPosition = () => {
    hasManualZoomRef.current = false;
    setUserHeightOffset(0);
    setUserScaleMultiplier(1.0);
    targetRotationYRef.current = defaultRotationYRef.current;
    targetCameraDistanceRef.current = getResponsiveCameraDistance(
      'full',
      containerAspectRef.current
    );
    targetCameraPosYRef.current = -0.06;
    setCameraFraming('full');
  };

  const handleZoom = (delta: number) => {
    hasManualZoomRef.current = true;
    targetCameraDistanceRef.current = THREE.MathUtils.clamp(
      targetCameraDistanceRef.current + delta,
      1.15,
      4.8
    );
  };

  return (
    <div
      id="vrm-character-viewport"
      className={`relative w-full h-full min-h-0 flex items-center justify-center select-none overflow-hidden ${
        osStageMode ? 'pointer-events-none' : ''
      }`}
    >
      {/* Hidden File Input for Custom VRM Loading */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".vrm,.glb"
        className="hidden"
        onChange={handleFileChange}
      />

      {/* 3D WebGL Canvas Mount */}
      <div
        ref={mountRef}
        className={`w-full h-full ${
          osStageMode ? 'pointer-events-none' : 'touch-none cursor-pointer active:cursor-grabbing'
        }`}
      />

      {/* Interactive Character Body Hit Target for Living OS Mode (lets empty screen taps pass cleanly to icons/windows!) */}
      {osStageMode && modelLoaded && (
        <div
          ref={osHitBoxRef}
          role="button"
          tabIndex={0}
          aria-label={`Interact with ${character.name}`}
          onClick={(e) => {
            if (Math.abs(e.clientX - osDragRef.current.startX) > 8) return;
            const box = e.currentTarget.getBoundingClientRect();
            const relY = (e.clientY - box.top) / Math.max(1, box.height);
            const relX = (e.clientX - box.left) / Math.max(1, box.width);
            if (relY < 0.34) {
              triggerPhysicalReaction('pat', 50, 28);
            } else if (relY < 0.56) {
              triggerPhysicalReaction(relX < 0.5 ? 'poke_left' : 'poke_right', relX * 100, 44);
            } else {
              triggerPhysicalReaction('shy', 50, 56);
            }
          }}
          onPointerDown={(e) => {
            osDragRef.current = {
              active: true,
              startX: e.clientX,
              startRotY: targetRotationYRef.current,
            };
          }}
          onPointerMove={(e) => {
            if (!osDragRef.current.active) return;
            const dx = e.clientX - osDragRef.current.startX;
            if (Math.abs(dx) > 6) {
              targetRotationYRef.current = osDragRef.current.startRotY + dx * 0.01;
            }
          }}
          onPointerUp={() => {
            osDragRef.current.active = false;
          }}
          onPointerCancel={() => {
            osDragRef.current.active = false;
          }}
          className="absolute top-0 left-0 w-[108px] h-[200px] sm:w-[132px] sm:h-[240px] pointer-events-auto cursor-grab active:cursor-grabbing rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
          style={{ willChange: 'transform', touchAction: 'none' }}
        />
      )}

      {/* Sleek Floating Camera Controls Pill - Hidden in clean Light Studio & OS Stage modes */}
      {!isLightStudio && !osStageMode && (
        <div className="absolute top-2 right-2 sm:top-4 sm:right-4 lg:top-6 lg:right-6 z-20 flex flex-col items-center gap-1.5 p-1.5 rounded-2xl bg-slate-950/85 backdrop-blur-2xl border border-white/15 shadow-2xl shadow-black/60">
          <button
            onClick={() => setCameraFraming(cameraFraming === 'full' ? 'portrait' : 'full')}
            title={cameraFraming === 'full' ? 'Switch to Portrait Mode (Face Focus)' : 'Switch to Full Body Mode'}
            className={`w-10 h-10 rounded-xl transition-all cursor-pointer flex items-center justify-center active:scale-95 ${
              cameraFraming === 'portrait'
                ? 'bg-gradient-to-br from-pink-500 to-rose-600 text-white shadow-lg shadow-pink-500/40 ring-1 ring-pink-300'
                : 'bg-gradient-to-br from-cyan-500/30 to-blue-600/30 text-cyan-200 hover:from-cyan-500/50 hover:to-blue-600/50 border border-cyan-400/40 shadow-sm'
            }`}
          >
            {cameraFraming === 'full' ? <Maximize2 className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
          </button>

          <div className="w-4 h-[1px] bg-white/20 my-0.5" />

          <button
            onClick={() => handleZoom(-0.35)}
            title="Zoom In"
            className="w-10 h-10 rounded-xl text-white/70 hover:text-cyan-300 hover:bg-white/10 transition-all cursor-pointer flex items-center justify-center active:scale-95"
          >
            <ZoomIn className="w-4 h-4" />
          </button>

          <button
            onClick={() => handleZoom(0.35)}
            title="Zoom Out"
            className="w-10 h-10 rounded-xl text-white/70 hover:text-cyan-300 hover:bg-white/10 transition-all cursor-pointer flex items-center justify-center active:scale-95"
          >
            <ZoomOut className="w-4 h-4" />
          </button>

          <button
            onClick={handleResetPosition}
            title="Reset Camera & View"
            className="w-10 h-10 rounded-xl text-white/70 hover:text-pink-300 hover:bg-white/10 transition-all cursor-pointer flex items-center justify-center active:scale-95"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Floating Reaction Speech Bubble */}
      {reactionText && !isLightStudio && (
        <div className="absolute top-3 sm:top-6 inset-x-4 sm:inset-x-6 z-30 flex justify-center pointer-events-none animate-in zoom-in-95 fade-in duration-200">
          <div className="px-4 py-1.5 rounded-full cyber-panel-glow border-pink-500/50 text-white text-xs font-semibold shadow-xl shadow-pink-500/30 text-center max-w-sm">
            <span className="text-pink-300 font-mono tracking-wide">{reactionText}</span>
          </div>
        </div>
      )}

      {/* Floating Burst Particles */}
      {particles.map((p) => (
        <div
          key={p.id}
          className="absolute z-30 pointer-events-none text-2xl animate-bounce duration-700 transition-all transform -translate-x-1/2 -translate-y-1/2"
          style={{
            left: `${p.x}%`,
            top: `${p.y}%`,
            textShadow: `0 0 12px ${p.color}`,
          }}
        >
          {p.icon}
        </div>
      ))}

      {/* Discreet Model Loading Indicator (Non-blocking, no backdrop-filter over WebGL) */}
      {isLoadingModel && (
        <div
          className={`absolute top-14 sm:top-16 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2.5 px-3.5 py-1.5 sm:px-4 sm:py-2 rounded-full border shadow-lg pointer-events-none animate-in fade-in slide-in-from-top-2 max-w-[90%] ${
            isLightStudio
              ? 'bg-white/95 border-slate-200 text-slate-700 shadow-slate-900/5'
              : 'bg-slate-950/90 border-cyan-500/40 shadow-cyan-500/20 text-white'
          }`}
        >
          <RefreshCw className={`w-3.5 h-3.5 animate-spin shrink-0 ${isLightStudio ? 'text-slate-600' : 'text-cyan-400'}`} />
          <span className={`text-[11px] sm:text-xs font-mono truncate ${isLightStudio ? 'text-slate-700' : 'text-cyan-200'}`}>
            {loadingProgress >= 100
              ? 'Rendering VRM Avatar...'
              : loadingProgress >= 95
              ? `Preparing 3D Scene... ${loadingProgress}%`
              : loadingProgress >= 80
              ? `Building 3D Skeleton... ${loadingProgress}%`
              : `Loading 3D VRM... ${loadingProgress}%`}
          </span>
          <div className={`w-12 sm:w-16 h-1 rounded-full overflow-hidden shrink-0 ${isLightStudio ? 'bg-slate-200' : 'bg-white/20'}`}>
            <div
              className={`h-full transition-all duration-150 ${isLightStudio ? 'bg-slate-700' : 'bg-gradient-to-r from-cyan-400 to-pink-500'}`}
              style={{ width: `${Math.max(10, loadingProgress)}%` }}
            />
          </div>
        </div>
      )}

      {/* Avatar Switcher - Hidden in clean Light Studio & OS Stage modes (expressions are auto-driven by voice) */}
      {!isLightStudio && !osStageMode && (
        <div className="no-scrollbar absolute bottom-2 sm:bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 p-1.5 rounded-2xl bg-slate-950/85 backdrop-blur-2xl border border-white/15 shadow-2xl shadow-black/70 overflow-x-auto max-w-[calc(100%-1rem)] sm:max-w-[92%] lg:max-w-3xl">
          {/* Quick Avatar Preset Model Selectors */}
          <button
            onClick={() => loadVRMModel('/avatar_c.vrm')}
            title="Victoria Avatar (Default VRM)"
            className="px-3 py-2 min-h-[38px] rounded-xl text-[11px] font-bold bg-gradient-to-r from-pink-500/30 to-rose-500/30 hover:from-pink-500/50 hover:to-rose-500/50 text-pink-200 border border-pink-400/50 shadow-sm transition-all cursor-pointer whitespace-nowrap active:scale-95"
          >
            Victoria
          </button>
          <button
            onClick={() => loadVRMModel('/avatar_b.vrm')}
            title="Seed-san Avatar (VRM)"
            className="px-3 py-2 min-h-[38px] rounded-xl text-[11px] font-bold bg-gradient-to-r from-cyan-500/30 to-blue-500/30 hover:from-cyan-500/50 hover:to-blue-500/50 text-cyan-200 border border-cyan-400/50 shadow-sm transition-all cursor-pointer whitespace-nowrap active:scale-95"
          >
            Seed-san
          </button>
          <button
            onClick={() => loadVRMModel('/avatar.vrm')}
            title="Base Studio Avatar (VRM)"
            className="px-3 py-2 min-h-[38px] rounded-xl text-[11px] font-bold bg-gradient-to-r from-purple-500/30 to-indigo-500/30 hover:from-purple-500/50 hover:to-indigo-500/50 text-purple-200 border border-purple-400/50 shadow-sm transition-all cursor-pointer whitespace-nowrap active:scale-95"
          >
            Base VRM
          </button>

          <button
            onClick={() => fileInputRef.current?.click()}
            title="Upload custom .VRM or .GLB 3D Model"
            className="px-3 py-2 min-h-[38px] rounded-xl text-xs font-bold bg-gradient-to-r from-violet-600/40 via-purple-600/40 to-indigo-600/40 hover:from-violet-600/60 hover:to-indigo-600/60 text-purple-200 border border-purple-400/60 transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap active:scale-95 shadow-md shadow-purple-950/40"
          >
            <Upload className="w-3.5 h-3.5 text-purple-300" />
            <span className="text-[11px] font-extrabold">{isCustomVRM ? 'Custom VRM' : 'Upload VRM'}</span>
          </button>
        </div>
      )}

      {/* Error Message Toast */}
      {errorMessage && (
        <div className="absolute bottom-6 inset-x-6 z-30 p-3 rounded-2xl bg-red-950/90 border border-red-500/50 flex items-center gap-3 text-red-200 text-xs shadow-xl animate-in fade-in">
          <AlertCircle className="w-4 h-4 text-red-400 flex-shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="font-semibold text-xs">Model Notice</p>
            <p className="text-red-300/80 text-[10px]">{errorMessage}</p>
          </div>
          <button
            onClick={() => loadVRMModel(DEFAULT_VRM_PATH)}
            className="px-2 py-1 bg-white/10 rounded text-[10px] hover:bg-white/20 cursor-pointer font-mono"
          >
            Retry Default VRM
          </button>
        </div>
      )}
    </div>
  );
};
