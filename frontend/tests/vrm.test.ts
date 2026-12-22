import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import * as THREE from 'three';
import { AudioLipSyncAnalyzer } from '../lib/vrm/audio-lip-sync';
import {
  type VrmStatusUpdate,
  getAvatarStateLabel,
  getConnectionStatusMessage,
  normalizeAvatarState,
} from '../lib/vrm/types';
import { VrmAvatarController, type VrmLoaderLike } from '../lib/vrm/vrm-controller';

const originalFetch = globalThis.fetch;
const originalWindow = globalThis.window;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalWindow === undefined) {
    delete (globalThis as { window?: unknown }).window;
  } else {
    globalThis.window = originalWindow;
  }
});

function createMockContainer(): HTMLElement {
  return {
    clientWidth: 320,
    clientHeight: 320,
    replaceChildren: () => {},
  } as unknown as HTMLElement;
}

function createMockRenderer(): {
  renderer: THREE.WebGLRenderer;
  wasDisposed: () => boolean;
} {
  let disposed = false;
  const domElement = {
    className: '',
    addEventListener: () => {},
    removeEventListener: () => {},
    remove: () => {},
  };
  const renderer = {
    domElement,
    outputColorSpace: '',
    setPixelRatio: () => {},
    setSize: () => {},
    render: () => {},
    dispose: () => {
      disposed = true;
    },
  } as unknown as THREE.WebGLRenderer;

  return {
    renderer,
    wasDisposed: () => disposed,
  };
}

function createDisposableTestScene(): {
  scene: THREE.Group;
  geometryDisposed: () => boolean;
  materialDisposed: () => boolean;
} {
  let geometryDisposed = false;
  let materialDisposed = false;

  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const originalGeoDispose = geometry.dispose.bind(geometry);
  geometry.dispose = () => {
    geometryDisposed = true;
    originalGeoDispose();
  };

  const material = new THREE.MeshBasicMaterial();
  const originalMatDispose = material.dispose.bind(material);
  material.dispose = () => {
    materialDisposed = true;
    originalMatDispose();
  };

  const scene = new THREE.Group();
  scene.add(new THREE.Mesh(geometry, material));

  return {
    scene,
    geometryDisposed: () => geometryDisposed,
    materialDisposed: () => materialDisposed,
  };
}

function setupMockWindow(): void {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: {
      devicePixelRatio: 1,
      requestAnimationFrame: () => 1,
      cancelAnimationFrame: () => {},
    },
  });
}

describe('normalizeAvatarState', () => {
  it('maps known LiveKit voice assistant states', () => {
    assert.equal(normalizeAvatarState('speaking'), 'speaking');
    assert.equal(normalizeAvatarState('listening'), 'listening');
    assert.equal(normalizeAvatarState('thinking'), 'thinking');
    assert.equal(normalizeAvatarState('connecting'), 'connecting');
    assert.equal(normalizeAvatarState('initializing'), 'initializing');
    assert.equal(normalizeAvatarState('pre-connect-buffering'), 'initializing');
    assert.equal(normalizeAvatarState('idle'), 'idle');
  });

  it('defaults undefined or unknown states to disconnected', () => {
    assert.equal(normalizeAvatarState(undefined), 'disconnected');
    assert.equal(normalizeAvatarState(''), 'disconnected');
    assert.equal(normalizeAvatarState('something-else'), 'disconnected');
  });
});

describe('getAvatarStateLabel', () => {
  it('returns clear neutral labels for every avatar state', () => {
    assert.equal(getAvatarStateLabel('speaking'), 'Speaking');
    assert.equal(getAvatarStateLabel('listening'), 'Listening');
    assert.equal(getAvatarStateLabel('thinking'), 'Thinking');
    assert.equal(getAvatarStateLabel('connecting'), 'Connecting');
    assert.equal(getAvatarStateLabel('initializing'), 'Initializing');
    assert.equal(getAvatarStateLabel('idle'), 'Ready');
    assert.equal(getAvatarStateLabel('disconnected'), 'Disconnected');
  });
});

describe('getConnectionStatusMessage', () => {
  it('prioritizes room connection states over agent state', () => {
    assert.match(getConnectionStatusMessage('connecting', 'idle'), /connecting/i);
    assert.match(getConnectionStatusMessage('reconnecting', 'listening'), /reconnecting/i);
    assert.match(getConnectionStatusMessage('signalReconnecting', 'speaking'), /reconnecting/i);
    assert.match(getConnectionStatusMessage('disconnected', 'idle'), /disconnected/i);
  });

  it('falls back to agent state messaging when connected', () => {
    assert.match(getConnectionStatusMessage('connected', 'listening'), /listening/i);
    assert.match(getConnectionStatusMessage('connected', 'thinking'), /thinking/i);
    assert.match(getConnectionStatusMessage('connected', 'speaking'), /speaking/i);
    assert.match(getConnectionStatusMessage('connected', 'initializing'), /preparing/i);
    assert.match(getConnectionStatusMessage('connected', 'idle'), /ready/i);
    assert.match(getConnectionStatusMessage(undefined, 'disconnected'), /waiting/i);
  });
});

describe('AudioLipSyncAnalyzer', () => {
  it('returns silence when no track is attached', () => {
    const analyzer = new AudioLipSyncAnalyzer();
    assert.deepEqual(analyzer.sample(0.016), { openness: 0, roundness: 0 });
    analyzer.dispose();
  });

  it('follows audio energy and decays cleanly back to silence', () => {
    let timeAmplitude = 0;
    let closed = false;
    let sourceDisconnected = false;
    let analyserDisconnected = false;

    const fakeAnalyser = {
      fftSize: 256,
      frequencyBinCount: 128,
      smoothingTimeConstant: 0.55,
      getByteTimeDomainData: (arr: Uint8Array) => {
        for (let i = 0; i < arr.length; i += 1) {
          arr[i] = i % 2 === 0 ? 128 + timeAmplitude : 128 - timeAmplitude;
        }
      },
      getByteFrequencyData: (arr: Uint8Array) => {
        arr.fill(timeAmplitude > 0 ? 120 : 0);
      },
      disconnect: () => {
        analyserDisconnected = true;
      },
    };

    const fakeSource = {
      connect: () => {},
      disconnect: () => {
        sourceDisconnected = true;
      },
    };

    class FakeAudioContext {
      state: AudioContextState = 'running';
      createMediaStreamSource() {
        return fakeSource;
      }
      createAnalyser() {
        return fakeAnalyser;
      }
      resume() {
        return Promise.resolve();
      }
      close() {
        closed = true;
        return Promise.resolve();
      }
    }

    const originalMediaStream = globalThis.MediaStream;
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: { AudioContext: FakeAudioContext },
    });
    Object.defineProperty(globalThis, 'MediaStream', {
      configurable: true,
      writable: true,
      value: class FakeMediaStream {},
    });

    try {
      const analyzer = new AudioLipSyncAnalyzer();
      analyzer.attachTrack({ id: 'track-1', readyState: 'live' } as unknown as MediaStreamTrack);

      // Silent input stays at 0
      assert.deepEqual(analyzer.sample(0.05), { openness: 0, roundness: 0 });

      // Active speech raises mouth openness above 0
      timeAmplitude = 32;
      const speakingSample = analyzer.sample(0.05);
      assert.ok(
        speakingSample.openness > 0.2,
        `expected openness > 0.2, got ${speakingSample.openness}`
      );

      // Drop back to silence and verify smooth decay to exact zero
      timeAmplitude = 0;
      let sample = speakingSample;
      for (let i = 0; i < 20; i += 1) {
        sample = analyzer.sample(0.05);
      }
      assert.deepEqual(sample, { openness: 0, roundness: 0 });

      analyzer.dispose();
      assert.equal(sourceDisconnected, true);
      assert.equal(analyserDisconnected, true);
      assert.equal(closed, true);
      assert.deepEqual(analyzer.sample(0.05), { openness: 0, roundness: 0 });
    } finally {
      if (originalMediaStream === undefined) {
        delete (globalThis as { MediaStream?: unknown }).MediaStream;
      } else {
        Object.defineProperty(globalThis, 'MediaStream', {
          configurable: true,
          writable: true,
          value: originalMediaStream,
        });
      }
    }
  });
});

describe('VrmAvatarController', () => {
  it('reports missing status on 404 without initializing WebGL', async () => {
    globalThis.fetch = (async () => ({ status: 404, ok: false })) as unknown as typeof fetch;
    const statuses: VrmStatusUpdate[] = [];
    let rendererCreated = false;

    const controller = new VrmAvatarController({
      container: createMockContainer(),
      modelUrl: '/models/avatar.vrm',
      onStatusChange: (u) => statuses.push(u),
      rendererFactory: () => {
        rendererCreated = true;
        return createMockRenderer().renderer;
      },
    });

    await controller.initialize();
    controller.dispose();

    assert.equal(rendererCreated, false);
    assert.equal(statuses.at(-1)?.status, 'missing');
  });

  it('reports error status when HEAD probe fails', async () => {
    globalThis.fetch = (async () => ({ status: 500, ok: false })) as unknown as typeof fetch;
    const statuses: VrmStatusUpdate[] = [];

    const controller = new VrmAvatarController({
      container: createMockContainer(),
      modelUrl: '/models/avatar.vrm',
      onStatusChange: (u) => statuses.push(u),
    });

    await controller.initialize();
    controller.dispose();

    assert.equal(statuses.at(-1)?.status, 'error');
  });

  it('disposes invalid GLTF scene and reports error when VRM metadata is absent', async () => {
    setupMockWindow();
    globalThis.fetch = (async () => ({ status: 200, ok: true })) as unknown as typeof fetch;
    const statuses: VrmStatusUpdate[] = [];
    const { scene, geometryDisposed, materialDisposed } = createDisposableTestScene();
    const { renderer, wasDisposed } = createMockRenderer();

    const loader: VrmLoaderLike = {
      register: () => {},
      load: (_url, onLoad) => {
        onLoad({ scene, userData: {} });
      },
    };

    const controller = new VrmAvatarController({
      container: createMockContainer(),
      modelUrl: '/models/invalid.vrm',
      onStatusChange: (u) => statuses.push(u),
      loaderFactory: () => loader,
      rendererFactory: () => renderer,
    });

    await controller.initialize();
    controller.dispose();

    assert.equal(statuses.at(-1)?.status, 'error');
    assert.equal(geometryDisposed(), true);
    assert.equal(materialDisposed(), true);
    assert.equal(wasDisposed(), true);
  });

  it('disposes late-loaded VRM resources if disposed while loading', async () => {
    setupMockWindow();
    globalThis.fetch = (async () => ({ status: 200, ok: true })) as unknown as typeof fetch;
    const statuses: VrmStatusUpdate[] = [];
    const { scene, geometryDisposed, materialDisposed } = createDisposableTestScene();
    const { renderer, wasDisposed } = createMockRenderer();

    type LoadCallback = (gltf: {
      scene: THREE.Object3D;
      userData: Record<string, unknown>;
    }) => void;
    const capture: { onLoad?: LoadCallback } = {};

    const loader: VrmLoaderLike = {
      register: () => {},
      load: (_url, onLoad) => {
        capture.onLoad = onLoad;
      },
    };

    const controller = new VrmAvatarController({
      container: createMockContainer(),
      modelUrl: '/models/slow.vrm',
      onStatusChange: (u) => statuses.push(u),
      loaderFactory: () => loader,
      rendererFactory: () => renderer,
    });

    const initPromise = controller.initialize();
    await new Promise((resolve) => setTimeout(resolve, 10));

    // Dispose before GLTFLoader finishes
    controller.dispose();
    assert.equal(wasDisposed(), true);

    // Simulate late GLTF completion after dispose
    assert.ok(capture.onLoad, 'expected loader.load to be called');
    capture.onLoad({ scene, userData: { vrm: { scene } } });
    await initPromise;

    assert.equal(geometryDisposed(), true);
    assert.equal(materialDisposed(), true);
    assert.ok(
      statuses.every((u) => u.status !== 'ready'),
      'disposed controller must never emit ready'
    );
  });

  it('handles loader errors cleanly and ignores errors after disposal', async () => {
    setupMockWindow();
    globalThis.fetch = (async () => ({ status: 200, ok: true })) as unknown as typeof fetch;
    const statuses: VrmStatusUpdate[] = [];
    const { renderer, wasDisposed } = createMockRenderer();

    const loader: VrmLoaderLike = {
      register: () => {},
      load: (_url, _onLoad, _onProgress, onError) => {
        onError?.(new Error('network boom'));
      },
    };

    const controller = new VrmAvatarController({
      container: createMockContainer(),
      modelUrl: '/models/broken.vrm',
      onStatusChange: (u) => statuses.push(u),
      loaderFactory: () => loader,
      rendererFactory: () => renderer,
    });

    await controller.initialize();
    assert.equal(statuses.at(-1)?.status, 'error');
    assert.match(statuses.at(-1)?.message ?? '', /network boom/);
    assert.equal(wasDisposed(), true);

    // Calling dispose again is safe and idempotent
    controller.dispose();
    controller.dispose();
  });
});
