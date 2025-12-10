import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";

export class VisionService {
  private handLandmarker: HandLandmarker | null = null;
  private video: HTMLVideoElement | null = null;
  private lastVideoTime = -1;
  private animationId: number | null = null;

  constructor(private onResults: (expansion: number, hasHands: boolean) => void) {}

  async initialize() {
    const vision = await FilesetResolver.forVisionTasks(
      "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.0/wasm"
    );

    this.handLandmarker = await HandLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: `https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`,
        delegate: "GPU",
      },
      runningMode: "VIDEO",
      numHands: 2,
    });
  }

  async start(videoElement: HTMLVideoElement) {
    this.video = videoElement;
    
    // Wait for video to be ready
    if (this.video.readyState < 2) {
      await new Promise((resolve) => {
        if(this.video) this.video.onloadeddata = resolve;
      });
    }

    this.predictLoop();
  }

  private predictLoop = () => {
    // Safety check: ensure landmarker instance exists and wasn't cleared by stop()
    if (!this.handLandmarker || !this.video) return;

    let startTimeMs = performance.now();
    
    if (this.video.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = this.video.currentTime;
      try {
        const results = this.handLandmarker.detectForVideo(this.video, startTimeMs);

        let expansion = 0;
        let hasHands = false;

        if (results.landmarks && results.landmarks.length > 0) {
          hasHands = true;
          let totalOpenness = 0;

          // Iterate through all detected hands (1 or 2)
          for (const landmarks of results.landmarks) {
              // 0 = Wrist
              // 9 = Middle Finger MCP (Knuckle) -> Use distance from Wrist to MCP as a scale reference
              const wrist = landmarks[0];
              const middleMCP = landmarks[9];
              
              // Calculate scale reference (size of palm essentially)
              const scaleDist = Math.sqrt(
                  Math.pow(middleMCP.x - wrist.x, 2) + 
                  Math.pow(middleMCP.y - wrist.y, 2)
              );

              // Check distance of fingertips to wrist
              // 8: Index Tip, 12: Middle Tip, 16: Ring Tip, 20: Pinky Tip
              const tips = [8, 12, 16, 20];
              let avgTipDist = 0;

              for (const tipIdx of tips) {
                  const tip = landmarks[tipIdx];
                  const d = Math.sqrt(
                      Math.pow(tip.x - wrist.x, 2) + 
                      Math.pow(tip.y - wrist.y, 2)
                  );
                  avgTipDist += d;
              }
              avgTipDist /= 4;

              // Calculate ratio: How far are tips compared to the palm size?
              // Fist: Tips are close to wrist. Ratio ~0.8 - 1.2
              // Open: Tips are far. Ratio ~2.0 - 2.5
              const ratio = avgTipDist / scaleDist;

              // Map ratio to 0..1 expansion
              // We set the threshold: < 1.4 is definitely closed, > 2.2 is fully open
              let handOpenness = (ratio - 1.4) / (2.2 - 1.4);
              handOpenness = Math.max(0, Math.min(1, handOpenness));
              
              totalOpenness += handOpenness;
          }

          // Average the openness if two hands, or just take the one
          expansion = totalOpenness / results.landmarks.length;
        }

        this.onResults(expansion, hasHands);
      } catch (e) {
        // Warning suppression: detectForVideo might fail if context is lost
        console.warn("Vision detection error:", e);
      }
    }

    this.animationId = requestAnimationFrame(this.predictLoop);
  };

  stop() {
    if (this.animationId) {
      cancelAnimationFrame(this.animationId);
    }
    // Close and nullify to prevent predictLoop from running on a closed instance
    this.handLandmarker?.close();
    this.handLandmarker = null;
  }
}