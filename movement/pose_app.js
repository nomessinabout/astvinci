/**
 * ============================================================================
 * ASTvinci - Pose Detection Module (ESM Module)
 * ============================================================================
 * 
 * --- IMPORT EXPLANATION & EXPLANATIONS FOR CDN USAGE ---
 * 
 * 1. Why esm.sh CDN?
 *    Standard NPM packages cannot be imported directly by browsers without a compilation
 *    step (such as Vite, Webpack, or Rollup). However, CDNs like esm.sh resolve this by automatically 
 *    transforming npm packages into standard ECMAScript modules (ESM).
 *    This allows us to import them directly using browser-native `import` statements!
 * 
 * 2. Imported packages:
 *    - PoseLandmarker: The core class to load a pose tracking model and perform inference on images/video.
 *    - FilesetResolver: A utility to download and resolve WebAssembly (WASM) binaries and helpers that
 *      MediaPipe runs in the background. MediaPipe uses WASM under the hood for near-native performance.
 *    - DrawingUtils: A set of helper drawing utilities provided by MediaPipe to easily render landmark points 
 *      and skeletal connections on HTML5 canvases.
 */
import {
  PoseLandmarker,
  FilesetResolver,
  DrawingUtils
} from "https://esm.sh/@mediapipe/tasks-vision@0.10.8";

export class PoseDetector {
  /**
   * @param {HTMLVideoElement} videoElement - The webcam video feed element.
   * @param {HTMLCanvasElement} canvasElement - The canvas overlay element.
   * @param {Object} config - Configuration options.
   * @param {Function} config.onResults - Callback when pose results are detected.
   * @param {Function} config.onStatusChange - Callback when model loading status changes ('loading', 'ready', 'error').
   */
  constructor(videoElement, canvasElement, config = {}) {
    this.video = videoElement;
    this.canvas = canvasElement;
    this.ctx = canvasElement.getContext("2d");
    
    // Callback hooks
    this.onResults = config.onResults || (() => {});
    this.onStatusChange = config.onStatusChange || (() => {});

    // State parameters
    this.poseLandmarker = null;
    this.webcamRunning = false;
    this.stream = null;
    this.lastVideoTime = -1;
    this.animationFrameId = null;

    // Performance tracking
    this.fps = 0;
    this.inferenceMs = 0;
    this.frameCount = 0;
    this.lastFpsUpdate = performance.now();

    // Default configuration options
    this.config = {
      modelComplexity: "lite", // 'lite', 'full', 'heavy'
      numPoses: 1,
      minDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5,
      delegate: "GPU", // 'GPU' or 'CPU'
      drawKeypoints: true,
      drawConnectors: true,
      drawLabels: false,
      ...config
    };

    // Paths to models (local relative to index.html, with fallbacks)
    // NOTE: Model files (.task) contain the pre-trained weights for the pose network.
    this.modelPaths = {
      lite: {
        local: "pose_landmarker_lite.task",
        cdn: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task"
      },
      full: {
        local: "pose_landmarker_full.task", // If downloaded locally in the future
        cdn: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task"
      },
      heavy: {
        local: "pose_landmarker_heavy.task", // If downloaded locally in the future
        cdn: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task"
      }
    };
  }

  /**
   * Initializes the FilesetResolver and downloads the MediaPipe WASM and model files.
   */
  async init() {
    this.onStatusChange("loading", "Initializing WebAssembly runtime...");
    try {
      // 1. Resolve and load the WASM assets from CDN.
      // MediaPipe compiles its performance-critical C++ logic to WebAssembly,
      // which runs in the browser at near-native speed. FilesetResolver fetches these WASM binaries.
      const vision = await FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.8/wasm"
      );

      this.onStatusChange("loading", `Loading model weights (${this.config.modelComplexity})...`);

      // 2. Determine the model path (check local availability first, fallback to CDN)
      const selectedModel = this.modelPaths[this.config.modelComplexity] || this.modelPaths.lite;
      let modelAssetPath = selectedModel.local;

      try {
        // Attempt a HEAD request to check if the local file exists and is accessible.
        // This fails if the page is opened directly via file:// due to browser CORS policies.
        const response = await fetch(modelAssetPath, { method: "HEAD" });
        if (!response.ok) {
          throw new Error(`Local file not found, response status: ${response.status}`);
        } else {
          console.log(`Local model asset '${modelAssetPath}' found and will be used.`);
        }
      } catch (err) {
        console.warn(`Local model asset '${modelAssetPath}' not accessible. Falling back to public CDN...`, err);
        modelAssetPath = selectedModel.cdn;
      }

      // 3. Create the landmarker instance with the loaded WASM runtime and model configuration.
      // Check if an instance already exists (e.g. from a previous init or config change) and close it to free resources before creating a new one.
      if (this.poseLandmarker) {
        this.poseLandmarker.close();
      }

      this.poseLandmarker = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: modelAssetPath,
          delegate: this.config.delegate
        },
        runningMode: "VIDEO", // Mode tailored for continuous camera streams
        numPoses: this.config.numPoses,
        minPosePresenceConfidence: this.config.minDetectionConfidence,
        minPoseTrackingConfidence: this.config.minTrackingConfidence
      });

      this.onStatusChange("ready", "Pose detector ready!");
    } catch (error) {
      console.error("Failed to initialize PoseDetector:", error);
      this.onStatusChange("error", `Initialization failed: ${error.message}`);
    }
  }

  /**
   * Updates configuration dynamically and reinitializes if necessary (e.g. model change)
   * @param {Object} newConfig 
   */
  async updateConfig(newConfig) {
    const modelComplexityChanged = newConfig.modelComplexity && newConfig.modelComplexity !== this.config.modelComplexity;
    const delegateChanged = newConfig.delegate && newConfig.delegate !== this.config.delegate;
    
    this.config = { ...this.config, ...newConfig };

    if (this.poseLandmarker) {
      if (modelComplexityChanged || delegateChanged) {
        // Changing models or execution delegate requires reinitializing the model instance
        const wasRunning = this.webcamRunning;
        if (wasRunning) this.stopWebcam();
        await this.init();
        if (wasRunning) this.startWebcam();
      } else {
        // Standard parameters can be updated in-place on the running instance
        await this.poseLandmarker.setOptions({
          numPoses: this.config.numPoses,
          minPosePresenceConfidence: this.config.minDetectionConfidence,
          minPoseTrackingConfidence: this.config.minTrackingConfidence
        });
      }
    }
  }

  /**
   * Triggers the webcam stream activation and initiates the prediction loop
   */
  async startWebcam() {
    if (this.webcamRunning) return;

    if (!this.poseLandmarker) {
      console.warn("PoseDetector is not initialized yet.");
      return;
    }

    try {
      const constraints = {
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: "user"
        },
        audio: false
      };

      this.stream = await navigator.mediaDevices.getUserMedia(constraints);
      this.video.srcObject = this.stream;
      
      this.video.onloadedmetadata = () => {
        this.video.play();
        // Adjust overlay canvas sizing to match the incoming video feed dimensions
        this.canvas.width = this.video.videoWidth;
        this.canvas.height = this.video.videoHeight;
        
        this.webcamRunning = true;
        this.lastVideoTime = -1;
        this.predictLoop();
      };
      console.log("Webcam stream started successfully.");
    } catch (err) {
      console.error("Error accessing webcam:", err);
      this.onStatusChange("error", `Webcam access denied: ${err.message}`);
    }
  }

  /**
   * Stops the webcam stream and halts the animation loop
   */
  stopWebcam() {
    this.webcamRunning = false;
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }

    if (this.stream) {
      this.stream.getTracks().forEach(track => track.stop());
      this.stream = null;
    }

    this.video.srcObject = null;
    this.clearCanvas();
  }

  /**
   * Continuous requestAnimationFrame detection loop
   */
  predictLoop() {
    if (!this.webcamRunning) return;

    if (this.video.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = this.video.currentTime;
      const startTime = performance.now();

      // MediaPipe detectForVideo processes a specific video frame timestamped in milliseconds
      this.poseLandmarker.detectForVideo(this.video, startTime, (result) => {
        this.inferenceMs = performance.now() - startTime;
        
        // Compute FPS
        this.frameCount++;
        const now = performance.now();
        if (now - this.lastFpsUpdate >= 1000) {
          this.fps = Math.round((this.frameCount * 1000) / (now - this.lastFpsUpdate));
          this.frameCount = 0;
          this.lastFpsUpdate = now;
        }

        // Draw and trigger UI update callbacks
        this.renderOverlay(result);
        this.onResults(result, {
          fps: this.fps,
          latency: Math.round(this.inferenceMs),
          resolution: `${this.video.videoWidth}x${this.video.videoHeight}`
        });
      });
    }

    this.animationFrameId = requestAnimationFrame(() => this.predictLoop());
  }

  /**
   * Clears the overlay canvas
   */
  clearCanvas() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /**
   * Handles drawing skeletons on top of the webcam feed
   * @param {Object} result - Detection result from MediaPipe PoseLandmarker
   */
  renderOverlay(result) {
    this.clearCanvas();

    if (!result.landmarks || result.landmarks.length === 0) return;

    const drawingUtils = new DrawingUtils(this.ctx);

    // Loop through each detected pose skeleton
    for (const landmarks of result.landmarks) {
      // Use MediaPipe's standard rendering
      if (this.config.drawConnectors) {
        drawingUtils.drawConnectors(landmarks, PoseLandmarker.POSE_CONNECTIONS, {
          color: "#00FF00",
          lineWidth: 4
        });
      }
      if (this.config.drawKeypoints) {
        drawingUtils.drawLandmarks(landmarks, {
          color: "#FF0000",
          lineWidth: 2,
          radius: 5
        });
      }
    }
  }


}
