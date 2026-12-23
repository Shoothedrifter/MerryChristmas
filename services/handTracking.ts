import { VisionService } from './visionService';

interface HandTrackingOptions {
  video: HTMLVideoElement;
  onResults: (expansion: number, hasHands: boolean) => void;
  onReady: () => void;
  onError: (error: unknown) => void;
}

function stopTracks(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop();
}

export function startHandTracking({ video, onResults, onReady, onError }: HandTrackingOptions): () => void {
  const vision = new VisionService(onResults);
  let stopped = false;
  let stream: MediaStream | undefined;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (stream) {
      stopTracks(stream);
      if (video.srcObject === stream) video.srcObject = null;
      stream = undefined;
    }
    vision.stop();
  };

  const start = async () => {
    if (stopped) return;
    try {
      await vision.initialize();
      if (stopped) return;

      const opened = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480, frameRate: { ideal: 30 } },
      });
      // getUserMedia 无法主动取消，晚到的流也必须关闭，避免继续占用设备。
      if (stopped) {
        stopTracks(opened);
        return;
      }

      stream = opened;
      video.srcObject = stream;
      await Promise.all([video.play(), vision.start(video)]);
      if (!stopped) onReady();
    } catch (error) {
      if (stopped) return;
      stop();
      onError(error);
    }
  };

  // StrictMode 可能在同一轮先挂载再清理，不必为已取消的会话加载模型。
  queueMicrotask(() => void start());
  return stop;
}
