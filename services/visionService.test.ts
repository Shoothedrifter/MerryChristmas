import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// MediaPipe 的真实实现要加载 WASM 和模型文件，单元测试里用替身
vi.mock('@mediapipe/tasks-vision', () => ({
  FilesetResolver: { forVisionTasks: vi.fn(async () => ({})) },
  HandLandmarker: { createFromOptions: vi.fn() },
}));

import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { VIDEO_READY_TIMEOUT_MS, VisionService } from './visionService';
import { MEDIAPIPE_WASM_URL } from './mediapipeConfig';

const forVisionTasks = vi.mocked(FilesetResolver.forVisionTasks);
const createFromOptions = vi.mocked(HandLandmarker.createFromOptions);

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

// 第 call 次创建时使用的 delegate
const delegateOf = (call: number) => createFromOptions.mock.calls[call][1].baseOptions?.delegate;

describe('VisionService.initialize', () => {
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    forVisionTasks.mockClear();
    createFromOptions.mockReset();
    // 回退到 CPU 时会打一条警告，测试里静音以免刷屏
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it('用配置里的 WASM 地址，并优先以 GPU 创建', async () => {
    createFromOptions.mockResolvedValue({} as HandLandmarker);

    await new VisionService(() => {}).initialize();

    expect(forVisionTasks).toHaveBeenCalledWith(MEDIAPIPE_WASM_URL);
    expect(createFromOptions).toHaveBeenCalledTimes(1);
    expect(delegateOf(0)).toBe('GPU');
  });

  it('GPU 创建失败时改用 CPU 重试', async () => {
    createFromOptions
      .mockRejectedValueOnce(new Error('GPU is not available'))
      .mockResolvedValueOnce({} as HandLandmarker);

    await new VisionService(() => {}).initialize();

    expect(createFromOptions).toHaveBeenCalledTimes(2);
    expect(delegateOf(1)).toBe('CPU');
  });

  it('CPU 也失败时抛出错误，而不是留下一个不可用的实例', async () => {
    createFromOptions
      .mockRejectedValueOnce(new Error('GPU is not available'))
      .mockRejectedValueOnce(new Error('CPU is not available either'));

    const service = new VisionService(() => {});

    await expect(service.initialize()).rejects.toThrow('CPU is not available either');
  });

  it('WASM 准备期间停止后不再创建模型', async () => {
    const fileset = deferred<Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>>();
    forVisionTasks.mockReturnValueOnce(fileset.promise);
    const service = new VisionService(() => {});
    const initializing = service.initialize();

    service.stop();
    fileset.resolve({ wasmLoaderPath: '', wasmBinaryPath: '' });
    await initializing;

    expect(createFromOptions).not.toHaveBeenCalled();
  });

  it.each(['GPU', 'CPU'] as const)('停止后才创建成功的 %s 模型会被释放', async (delegate) => {
    if (delegate === 'CPU') createFromOptions.mockRejectedValueOnce(new Error('GPU is not available'));
    const model = deferred<HandLandmarker>();
    const requested = deferred<void>();
    const close = vi.fn();
    createFromOptions.mockImplementationOnce(() => {
      requested.resolve();
      return model.promise;
    });
    const service = new VisionService(() => {});
    const initializing = service.initialize();
    await requested.promise;

    service.stop();
    model.resolve({ close } as unknown as HandLandmarker);
    await initializing;

    expect(close).toHaveBeenCalledTimes(1);
  });

  it('取消后才收到 GPU 失败结果时不再请求 CPU 模型', async () => {
    const model = deferred<HandLandmarker>();
    const requested = deferred<void>();
    createFromOptions.mockImplementationOnce(() => {
      requested.resolve();
      return model.promise;
    }).mockResolvedValueOnce({} as HandLandmarker);
    const service = new VisionService(() => {});
    const initializing = service.initialize();
    await requested.promise;

    service.stop();
    model.reject(new Error('GPU is not available'));
    await initializing;

    expect(createFromOptions).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('VisionService.start', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  // 最小的 video 替身：只包含 start() 会读写的字段
  const makeVideo = (readyState: number) =>
    ({ readyState, currentTime: 0, onloadeddata: null }) as unknown as HTMLVideoElement & {
      onloadeddata: ((this: HTMLVideoElement, ev: Event) => unknown) | null;
    };

  // 带检测替身的 service：predictLoop 每帧靠 requestAnimationFrame 续命，node 里没有，一并替换
  const makeDetecting = (readyState: number) => {
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
    const detectForVideo = vi.fn(() => ({ landmarks: [] }));
    const service = new VisionService(() => {});
    (service as unknown as { handLandmarker: unknown }).handLandmarker = { detectForVideo, close: vi.fn() };
    return { service, detectForVideo, video: makeVideo(readyState) };
  };

  it('视频一直不就绪时，超时后 reject', async () => {
    const service = new VisionService(() => {});

    const started = service.start(makeVideo(0));

    // 提前登记 settle 情况：到点之前不该放弃
    let settled = false;
    started.then(() => { settled = true; }, () => { settled = true; });
    vi.advanceTimersByTime(VIDEO_READY_TIMEOUT_MS - 1);
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);

    vi.advanceTimersByTime(1);
    await expect(started).rejects.toThrow(/没有就绪/);
  }, 2000);

  it('视频在超时前就绪时开始检测', async () => {
    const { service, detectForVideo, video } = makeDetecting(0);

    const started = service.start(video);
    video.onloadeddata?.call(video, new Event('loadeddata'));
    await started;

    expect(detectForVideo).toHaveBeenCalledTimes(1);
  });

  it('视频已经就绪时不等 loadeddata，直接开始检测', async () => {
    const { service, detectForVideo, video } = makeDetecting(4);

    await service.start(video);

    expect(detectForVideo).toHaveBeenCalledTimes(1);
  });

  it('等待视频首帧时停止，解除监听和超时且不进入检测循环', async () => {
    const { service, detectForVideo, video } = makeDetecting(0);
    const started = service.start(video);

    service.stop();

    expect(video.onloadeddata).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    await started;
    expect(detectForVideo).not.toHaveBeenCalled();
    expect(requestAnimationFrame).not.toHaveBeenCalled();
  });
});
