import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { startHandTracking } from './handTracking';

vi.mock('@mediapipe/tasks-vision', () => ({
  FilesetResolver: { forVisionTasks: vi.fn(async () => ({})) },
  HandLandmarker: { createFromOptions: vi.fn() },
}));

const createLandmarker = vi.mocked(HandLandmarker.createFromOptions);
const resolveFileset = vi.mocked(FilesetResolver.forVisionTasks);
const makeLandmarker = () => ({ close: vi.fn(), detectForVideo: () => ({ landmarks: [] }) });
const makeVideo = (play: HTMLVideoElement['play'] = vi.fn(async () => {})) =>
  ({ srcObject: null, readyState: 4, currentTime: 0, play }) as unknown as HTMLVideoElement;
const makeStream = () => {
  const tracks = [{ stop: vi.fn() }, { stop: vi.fn() }];
  return { stream: { getTracks: () => tracks } as unknown as MediaStream, tracks };
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function mount(video = makeVideo()) {
  const onReady = vi.fn();
  const onError = vi.fn();
  const stop = startHandTracking({ video, onReady, onError, onResults: () => {} });
  return { video, stop, onReady, onError };
}

const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));
const getUserMedia = vi.fn<MediaDevices['getUserMedia']>();

beforeEach(() => {
  resolveFileset.mockClear();
  createLandmarker.mockReset();
  createLandmarker.mockImplementation(async () => makeLandmarker() as unknown as HandLandmarker);
  getUserMedia.mockReset();
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
});

afterEach(() => { vi.unstubAllGlobals(); });

it('StrictMode 同步清理探测用的会话时，只初始化实际保留的一次', async () => {
  const { stream } = makeStream();
  getUserMedia.mockResolvedValue(stream);
  const first = mount();
  first.stop();
  const current = mount(first.video);
  await nextTurn();

  expect(resolveFileset).toHaveBeenCalledTimes(1);
  expect(getUserMedia).toHaveBeenCalledTimes(1);
  expect(current.onReady).toHaveBeenCalledTimes(1);
  current.stop();
});

it('正常启动后只通知一次，关闭时释放全部轨道并解绑视频', async () => {
  const { stream, tracks } = makeStream();
  getUserMedia.mockResolvedValue(stream);
  const { stop, video, onReady } = mount();
  await nextTurn();

  expect(onReady).toHaveBeenCalledTimes(1);
  expect(getUserMedia).toHaveBeenCalledTimes(1);
  expect(video.srcObject).toBe(stream);
  stop();
  stop();
  expect(video.srcObject).toBeNull();
  for (const track of tracks) expect(track.stop).toHaveBeenCalledTimes(1);
});

it('组件卸载后才返回的流会全部关闭，且不会播放或发出就绪通知', async () => {
  const pending = deferred<MediaStream>();
  getUserMedia.mockReturnValue(pending.promise);
  const { stop, video, onReady, onError } = mount();
  await nextTurn();
  expect(getUserMedia).toHaveBeenCalledTimes(1);

  stop();
  const { stream, tracks } = makeStream();
  pending.resolve(stream);
  await nextTurn();

  for (const track of tracks) expect(track.stop).toHaveBeenCalledTimes(1);
  expect(video.srcObject).toBeNull();
  expect(video.play).not.toHaveBeenCalled();
  expect(onReady).not.toHaveBeenCalled();
  expect(onError).not.toHaveBeenCalled();
});

it('等待模型时卸载，不再申请摄像头', async () => {
  const pending = deferred<HandLandmarker>();
  createLandmarker.mockReturnValue(pending.promise);
  const { stop, onReady } = mount();
  await nextTurn();
  expect(createLandmarker).toHaveBeenCalledTimes(1);

  stop();
  pending.resolve(makeLandmarker() as unknown as HandLandmarker);
  await nextTurn();

  expect(getUserMedia).not.toHaveBeenCalled();
  expect(onReady).not.toHaveBeenCalled();
});

it('重新开启后，旧的摄像头请求到达也不会碰新的视频流', async () => {
  const pending = deferred<MediaStream>();
  const current = makeStream();
  getUserMedia.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(current.stream);
  const first = mount();
  await nextTurn();
  first.stop();
  const second = mount(first.video);
  await nextTurn();

  const stale = makeStream();
  pending.resolve(stale.stream);
  await nextTurn();

  expect(second.video.srcObject).toBe(current.stream);
  for (const track of stale.tracks) expect(track.stop).toHaveBeenCalledTimes(1);
  for (const track of current.tracks) expect(track.stop).not.toHaveBeenCalled();
  expect(first.onReady).not.toHaveBeenCalled();
  expect(second.onReady).toHaveBeenCalledTimes(1);
  second.stop();
});

it('播放失败时主动释放媒体流并报告错误', async () => {
  const error = new Error('视频无法播放');
  const { stream, tracks } = makeStream();
  getUserMedia.mockResolvedValue(stream);
  const { video, onError, onReady } = mount(makeVideo(async () => { throw error; }));
  await nextTurn();

  expect(onError).toHaveBeenCalledWith(error);
  expect(onReady).not.toHaveBeenCalled();
  for (const track of tracks) expect(track.stop).toHaveBeenCalledTimes(1);
  expect(video.srcObject).toBeNull();
});
