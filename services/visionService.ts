import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";
import { computeExpansion } from "./handGeometry";
import { HAND_LANDMARKER_MODEL_URL, MEDIAPIPE_WASM_URL } from "./mediapipeConfig";

// 等待视频首帧的最长时间（毫秒）
export const VIDEO_READY_TIMEOUT_MS = 10_000;

export class VisionService {
  private handLandmarker: HandLandmarker | null = null;
  private video: HTMLVideoElement | null = null;
  private lastVideoTime = -1;
  private animationId: number | null = null;
  private stopped = false;
  private cancelVideoReady: (() => void) | null = null;

  constructor(private onResults: (expansion: number, hasHands: boolean) => void) {}

  async initialize() {
    if (this.stopped) return;
    const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
    if (this.stopped) return;

    const create = (delegate: "CPU" | "GPU") =>
      HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: HAND_LANDMARKER_MODEL_URL,
          delegate,
        },
        runningMode: "VIDEO",
        numHands: 2,
      });

    let landmarker: HandLandmarker;
    try {
      landmarker = await create('GPU');
    } catch (gpuError) {
      if (this.stopped) return;
      // 虚拟机、部分集成显卡、关掉了硬件加速的浏览器都不支持 GPU 委托，
      // 退回 CPU 仍能运行，只是慢一些
      console.warn('HandLandmarker 的 GPU 委托不可用，回退到 CPU：', gpuError);
      landmarker = await create('CPU');
    }

    // 创建模型的 Promise 无法取消，卸载后才返回的模型必须立刻释放。
    if (this.stopped) {
      landmarker.close();
      return;
    }
    this.handLandmarker = landmarker;
  }

  async start(videoElement: HTMLVideoElement) {
    if (this.stopped) return;
    this.video = videoElement;

    if (videoElement.readyState < 2) {
      await this.waitForVideoReady(videoElement);
    }

    if (!this.stopped) this.predictLoop();
  }

  // 等待视频首帧。摄像头被其他程序占用、或授权后被系统收回时 loadeddata 可能永远不触发，
  // 没有超时的话 start() 会一直挂起，界面停在「加载中」
  private waitForVideoReady(video: HTMLVideoElement): Promise<void> {
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        if (video.onloadeddata === finish) video.onloadeddata = null;
        this.cancelVideoReady = null;
      };
      const finish = () => {
        cleanup();
        resolve();
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(
          new Error(`摄像头画面在 ${VIDEO_READY_TIMEOUT_MS / 1000} 秒内没有就绪，请检查摄像头是否被其他程序占用`)
        );
      }, VIDEO_READY_TIMEOUT_MS);

      video.onloadeddata = finish;
      this.cancelVideoReady = finish;
    });
  }

  private predictLoop = () => {
    // Safety check: ensure landmarker instance exists and wasn't cleared by stop()
    if (!this.handLandmarker || !this.video) return;

    let startTimeMs = performance.now();
    
    if (this.video.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = this.video.currentTime;
      try {
        const results = this.handLandmarker.detectForVideo(this.video, startTimeMs);

        // 只要检测到手就算 hasHands，展开程度只统计关键点可信的手
        const hasHands = (results.landmarks?.length ?? 0) > 0;
        this.onResults(computeExpansion(results), hasHands);
      } catch (e) {
        // Warning suppression: detectForVideo might fail if context is lost
        console.warn("Vision detection error:", e);
      }
    }

    this.animationId = requestAnimationFrame(this.predictLoop);
  };

  stop() {
    this.stopped = true;
    this.cancelVideoReady?.();
    if (this.animationId !== null) {
      cancelAnimationFrame(this.animationId);
      this.animationId = null;
    }
    this.video = null;
    const landmarker = this.handLandmarker;
    this.handLandmarker = null;
    landmarker?.close();
  }
}
