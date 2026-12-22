import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { type VRM, VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { AudioLipSyncAnalyzer } from './audio-lip-sync';
import { type AvatarAgentState, type VrmStatusUpdate, isWebGLAvailable } from './types';

export interface VrmLoaderLike {
  register(callback: (parser: unknown) => unknown): void;
  load(
    url: string,
    onLoad: (gltf: { scene: THREE.Object3D; userData: Record<string, unknown> }) => void,
    onProgress?: (event: ProgressEvent<EventTarget>) => void,
    onError?: (error: unknown) => void
  ): void;
}

export interface VrmControllerOptions {
  container: HTMLElement;
  modelUrl: string;
  onStatusChange?: (update: VrmStatusUpdate) => void;
  /** Optional loader factory for custom GLTF loaders or unit tests. */
  loaderFactory?: () => VrmLoaderLike;
  /** Optional WebGL renderer factory for testing in headless environments. */
  rendererFactory?: () => THREE.WebGLRenderer;
}

const DEFAULT_CAMERA_POSITION = new THREE.Vector3(0, 1.38, 1.65);
const DEFAULT_CAMERA_TARGET = new THREE.Vector3(0, 1.32, 0);

/**
 * Plain Three.js + @pixiv/three-vrm controller owning scene lifecycle, model
 * loading, state-driven animation, audio lip-sync, resize handling, and cleanup.
 */
export class VrmAvatarController {
  private readonly container: HTMLElement;
  private readonly modelUrl: string;
  private readonly onStatusChange?: (update: VrmStatusUpdate) => void;
  private readonly loaderFactory?: () => VrmLoaderLike;
  private readonly rendererFactory?: () => THREE.WebGLRenderer;
  private readonly abortController = new AbortController();
  private readonly lipSync = new AudioLipSyncAnalyzer();

  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private vrm: VRM | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private rafId: number | null = null;
  private clock = new THREE.Clock();

  private agentState: AvatarAgentState = 'idle';
  private disposed = false;
  private contextLost = false;

  // Animation timers
  private elapsed = 0;
  private nextBlinkAt = 2.8;
  private blinkProgress = -1;

  constructor(options: VrmControllerOptions) {
    this.container = options.container;
    this.modelUrl = options.modelUrl;
    this.onStatusChange = options.onStatusChange;
    this.loaderFactory = options.loaderFactory;
    this.rendererFactory = options.rendererFactory;
  }

  setAgentState(state: AvatarAgentState): void {
    this.agentState = state;
  }

  setAudioTrack(track?: MediaStreamTrack | null): void {
    this.lipSync.attachTrack(track);
  }

  async initialize(): Promise<void> {
    if (this.disposed) return;

    this.emitStatus({ status: 'loading', message: 'Checking VRM model availability...' });

    const availability = await this.checkModelAvailability();
    if (this.disposed) return;

    if (availability === 'missing') {
      this.emitStatus({
        status: 'missing',
        message: `No VRM model found at ${this.modelUrl}. Using AudioVisualizer fallback.`,
      });
      return;
    }

    if (availability === 'error') {
      this.emitStatus({
        status: 'error',
        message: `Could not reach VRM model at ${this.modelUrl}.`,
      });
      return;
    }

    if (!this.rendererFactory && !isWebGLAvailable()) {
      this.emitStatus({
        status: 'error',
        message: 'WebGL is not available in this browser environment.',
      });
      return;
    }

    try {
      this.setupScene();
      await this.loadVrm();
      if (this.disposed) return;

      this.startLoop();
      this.emitStatus({ status: 'ready' });
    } catch (error) {
      if (this.disposed) return;
      const message = error instanceof Error ? error.message : 'Failed to initialize VRM avatar.';
      this.cleanupScene();
      this.emitStatus({ status: 'error', message });
    }
  }

  private async checkModelAvailability(): Promise<'present' | 'missing' | 'error'> {
    try {
      const response = await fetch(this.modelUrl, {
        method: 'HEAD',
        signal: this.abortController.signal,
        cache: 'no-cache',
      });

      if (response.status === 404) {
        return 'missing';
      }
      if (response.status === 405) {
        // Server does not support HEAD; proceed to GLTFLoader.
        return 'present';
      }
      if (!response.ok) {
        return 'error';
      }
      return 'present';
    } catch (error) {
      if (this.abortController.signal.aborted) {
        return 'error';
      }
      // Network error or CORS issue when probing.
      console.warn('VRM availability check failed:', error);
      return 'error';
    }
  }

  private setupScene(): void {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);

    const renderer =
      this.rendererFactory?.() ??
      new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'default',
      });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.className = 'block h-full w-full';
    renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);
    renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    this.container.replaceChildren(renderer.domElement);

    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(28, width / height, 0.1, 20);
    camera.position.copy(DEFAULT_CAMERA_POSITION);
    camera.lookAt(DEFAULT_CAMERA_TARGET);

    const hemisphere = new THREE.HemisphereLight(0xffffff, 0x444455, 1.35);
    hemisphere.position.set(0, 2, 0);
    scene.add(hemisphere);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.15);
    keyLight.position.set(1.2, 2.2, 1.8);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xffb88c, 0.45);
    rimLight.position.set(-1.4, 1.6, -1.2);
    scene.add(rimLight);

    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.container);
    }
  }

  private loadVrm(): Promise<void> {
    if (!this.scene) {
      return Promise.reject(new Error('Scene is not initialized.'));
    }

    const loader: VrmLoaderLike = this.loaderFactory
      ? this.loaderFactory()
      : (new GLTFLoader() as unknown as VrmLoaderLike);
    loader.register(
      (parser) => new VRMLoaderPlugin(parser as ConstructorParameters<typeof VRMLoaderPlugin>[0])
    );

    return new Promise((resolve, reject) => {
      loader.load(
        this.modelUrl,
        (gltf) => {
          const vrm = gltf.userData.vrm as VRM | undefined;

          if (this.disposed || !this.scene) {
            this.disposeLoadedScene(vrm?.scene ?? gltf.scene);
            if (vrm?.scene && vrm.scene !== gltf.scene) {
              this.disposeLoadedScene(gltf.scene);
            }
            resolve();
            return;
          }

          if (!vrm) {
            this.disposeLoadedScene(gltf.scene);
            reject(new Error('Loaded file does not contain a valid VRM model.'));
            return;
          }

          VRMUtils.removeUnnecessaryVertices(gltf.scene);
          VRMUtils.combineSkeletons(gltf.scene);
          VRMUtils.rotateVRM0(vrm);

          vrm.scene.traverse((obj) => {
            obj.frustumCulled = false;
          });

          this.scene.add(vrm.scene);
          this.vrm = vrm;
          this.frameCameraOnHead(vrm);
          resolve();
        },
        undefined,
        (err) => {
          if (this.disposed) {
            resolve();
            return;
          }
          reject(err instanceof Error ? err : new Error('Failed to load VRM asset.'));
        }
      );
    });
  }

  private frameCameraOnHead(vrm: VRM): void {
    if (!this.camera) return;

    const head = vrm.humanoid?.getNormalizedBoneNode('head');
    if (head) {
      const headWorldPos = new THREE.Vector3();
      head.getWorldPosition(headWorldPos);
      const targetY = Math.max(0.8, headWorldPos.y - 0.06);
      this.camera.position.set(0, targetY + 0.05, 1.45);
      this.camera.lookAt(0, targetY, 0);
    }
  }

  private startLoop(): void {
    this.clock.start();
    const tick = () => {
      if (this.disposed) return;
      this.rafId = window.requestAnimationFrame(tick);

      if (this.contextLost || !this.renderer || !this.scene || !this.camera) {
        return;
      }

      const delta = Math.min(this.clock.getDelta(), 0.05);
      this.elapsed += delta;

      if (this.vrm) {
        this.updateAvatar(this.vrm, delta);
        this.vrm.update(delta);
      }

      this.renderer.render(this.scene, this.camera);
    };

    this.rafId = window.requestAnimationFrame(tick);
  }

  private updateAvatar(vrm: VRM, delta: number): void {
    const humanoid = vrm.humanoid;
    const expressions = vrm.expressionManager;

    // 1. Subtle idle breathing & state-driven posture
    const spine = humanoid?.getNormalizedBoneNode('spine');
    if (spine) {
      const breathRate = this.agentState === 'speaking' ? 2.4 : 1.5;
      spine.rotation.x = Math.sin(this.elapsed * breathRate) * 0.018;
    }

    const head = humanoid?.getNormalizedBoneNode('head');
    if (head) {
      if (this.agentState === 'thinking') {
        head.rotation.z = THREE.MathUtils.lerp(head.rotation.z, 0.08, delta * 3);
        head.rotation.x = THREE.MathUtils.lerp(head.rotation.x, -0.05, delta * 3);
        head.rotation.y = Math.sin(this.elapsed * 0.9) * 0.06;
      } else if (this.agentState === 'listening') {
        head.rotation.z = THREE.MathUtils.lerp(head.rotation.z, -0.04, delta * 4);
        head.rotation.x = THREE.MathUtils.lerp(head.rotation.x, 0.04, delta * 4);
        head.rotation.y = THREE.MathUtils.lerp(head.rotation.y, 0, delta * 3);
      } else if (this.agentState === 'speaking') {
        head.rotation.z = THREE.MathUtils.lerp(
          head.rotation.z,
          Math.sin(this.elapsed * 2.1) * 0.035,
          delta * 5
        );
        head.rotation.x = THREE.MathUtils.lerp(
          head.rotation.x,
          Math.sin(this.elapsed * 3.2) * 0.025,
          delta * 5
        );
        head.rotation.y = Math.sin(this.elapsed * 1.4) * 0.04;
      } else {
        head.rotation.z = THREE.MathUtils.lerp(head.rotation.z, 0, delta * 3);
        head.rotation.x = THREE.MathUtils.lerp(
          head.rotation.x,
          Math.sin(this.elapsed * 0.8) * 0.015,
          delta * 3
        );
        head.rotation.y = Math.sin(this.elapsed * 0.5) * 0.025;
      }
    }

    if (!expressions) return;

    // 2. Natural periodic blink
    const blinkValue = this.computeBlink(delta);
    this.trySetExpression(expressions, 'blink', blinkValue);

    // 3. Audio-driven lip-sync (strictly follows actual audio energy; returns to neutral on silence)
    const lip = this.lipSync.sample(delta);
    const activeSpeech = this.agentState === 'speaking' ? lip.openness : 0;
    const aaValue = Math.min(1, activeSpeech * (1 - lip.roundness * 0.35));
    const ohValue = Math.min(1, activeSpeech * lip.roundness * 0.75);

    this.trySetExpression(expressions, 'aa', aaValue);
    this.trySetExpression(expressions, 'oh', ohValue);

    // 4. Subtle state-driven expression weights
    const relaxedTarget = this.agentState === 'listening' ? 0.2 : 0;
    const neutralTarget = this.agentState === 'thinking' ? 0.3 : 0;
    this.trySetExpression(expressions, 'relaxed', relaxedTarget);
    this.trySetExpression(expressions, 'neutral', neutralTarget);
  }

  private computeBlink(delta: number): number {
    if (this.blinkProgress >= 0) {
      this.blinkProgress += delta * 6.5;
      if (this.blinkProgress >= 2) {
        this.blinkProgress = -1;
        this.nextBlinkAt = this.elapsed + 2.6 + Math.random() * 2.8;
        return 0;
      }
      return this.blinkProgress <= 1 ? this.blinkProgress : 2 - this.blinkProgress;
    }

    if (this.elapsed >= this.nextBlinkAt) {
      this.blinkProgress = 0;
    }

    return 0;
  }

  private trySetExpression(
    expressions: NonNullable<VRM['expressionManager']>,
    name: string,
    value: number
  ): void {
    try {
      expressions.setValue(name, value);
    } catch {
      // Ignore expression names unsupported by a given VRM asset.
    }
  }

  private handleResize(): void {
    if (this.disposed || !this.renderer || !this.camera) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  private readonly handleContextLost = (event: Event): void => {
    event.preventDefault();
    this.contextLost = true;
    this.emitStatus({ status: 'error', message: 'WebGL rendering context was lost.' });
  };

  private readonly handleContextRestored = (): void => {
    this.contextLost = false;
    if (this.vrm) {
      this.emitStatus({ status: 'ready' });
    }
  };

  private emitStatus(update: VrmStatusUpdate): void {
    if (!this.disposed) {
      this.onStatusChange?.(update);
    }
  }

  private disposeLoadedScene(target: THREE.Object3D): void {
    try {
      VRMUtils.deepDispose(target);
    } catch {
      // Fallback cleanup if deepDispose fails on a partial scene.
    }
  }

  private cleanupScene(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    if (this.vrm) {
      this.disposeLoadedScene(this.vrm.scene);
      this.vrm = null;
    }

    if (this.renderer) {
      this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
      this.renderer.domElement.removeEventListener(
        'webglcontextrestored',
        this.handleContextRestored
      );
      this.renderer.dispose();
      this.renderer.domElement.remove();
      this.renderer = null;
    }

    this.scene = null;
    this.camera = null;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.abortController.abort();
    this.lipSync.dispose();
    this.cleanupScene();
  }
}
