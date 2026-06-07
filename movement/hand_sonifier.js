/**
 * ============================================================================
 * Hand Sonifier Module
 * ============================================================================
 * 
 * Converts right hand vertical position to musical notes using the C Major scale.
 * Lower hand position = lower notes, higher hand position = higher notes.
 * 
 * Usage:
 *   const sonifier = new HandSonifier(canvasWidth, canvasHeight);
 *   sonifier.initScale(['C2', 'D2', 'E2', 'F2', 'G2', 'A2', 'B2', ...]);
 *   // Then call sonifier.processFrame(landmarks) from pose detection callback
 */

export class HandSonifier {
  /**
   * @param {number} canvasWidth - Canvas width for normalization
   * @param {number} canvasHeight - Canvas height for normalization
   * @param {Object} config - Configuration options
   * @param {Function} config.onNoteChange - Callback when note changes (receives {note, index, confidence})
   */
  constructor(canvasWidth, canvasHeight, config = {}) {
    this.canvasWidth = canvasWidth;
    this.canvasHeight = canvasHeight;
    this.onNoteChange = config.onNoteChange || (() => {});

    // C Major Bright scale - 25 notes from C2 to G5
    this.scale = [
      'C2',  'E2', 'G2', 'B2',
      'C3',  'E3', 'G3', 'B3',
      'C4',  'E4', 'G4', 'B4',
      'C5',  'E5', 'G5'
    ];

    // Smoothing parameters to reduce jittery note changes
    this.smoothingWindow = 5; // frames
    this.yPositionHistory = [];
    this.currentNoteIndex = -1;
    this.currentNote = null;

    // MediaPipe landmark indices for right hand
    this.RIGHT_HAND_WRIST = 16; // Right wrist landmark

    // Minimum confidence threshold for hand detection
    this.minConfidence = 0.5;
  }

  /**
   * Set a custom scale
   * @param {Array<string>} scaleArray - Array of note names (e.g., ['C2', 'D2', 'E2', ...])
   */
  initScale(scaleArray) {
    this.scale = scaleArray;
    this.currentNoteIndex = -1;
    this.currentNote = null;
    this.yPositionHistory = [];
  }

  /**
   * Normalize Y position to 0-1 range
   * 0 = top of canvas (highest note)
   * 1 = bottom of canvas (lowest note)
   * 
   * @param {number} yPixel - Y coordinate in pixels
   * @returns {number} Normalized value 0-1
   */
  normalizeYPosition(yPixel) {
    return Math.max(0, Math.min(1, yPixel / this.canvasHeight));
  }

  /**
   * Normalize X position to 0-1 range
   * 0 = left of canvas
   * 1 = right of canvas
   * 
   * @param {number} xPixel - X coordinate in pixels
   * @returns {number} Normalized value 0-1
   */
  normalizeXPosition(xPixel) {
    return Math.max(0, Math.min(1, xPixel / this.canvasWidth));
  }

  /**
   * Calculate reverb amount based on X position
   * Center (x=0.5) = 0 reverb
   * Sides (x=0 or x=1) = max reverb
   * 
   * @param {number} normalizedX - Normalized X position (0-1)
   * @returns {number} Reverb amount (0-1)
   */
  calculateReverbFromX(normalizedX) {
    // Distance from center (0.5), doubled to get 0-1 range
    const distanceFromCenter = Math.abs(normalizedX - 0.5) * 2;
    return Math.max(0, Math.min(1, distanceFromCenter));
  }

  /**
   * Map normalized Y position (0-1) to scale index
   * 0 (top) = highest note (end of scale)
   * 1 (bottom) = lowest note (start of scale)
   * 
   * @param {number} normalizedY - Normalized Y position (0-1)
   * @returns {number} Index in scale array
   */
  mapYPositionToScaleIndex(normalizedY) {
    // Invert: lower Y pixel value (top) = higher note index
    const invertedY = 1 - normalizedY;
    const rawIndex = invertedY * (this.scale.length - 1);
    return Math.round(rawIndex);
  }

  /**
   * Apply smoothing to reduce jittery note changes
   * @param {number} yPixel - Current Y position
   * @returns {number} Smoothed Y position
   */
  smoothYPosition(yPixel) {
    this.yPositionHistory.push(yPixel);
    if (this.yPositionHistory.length > this.smoothingWindow) {
      this.yPositionHistory.shift();
    }

    const avg = this.yPositionHistory.reduce((a, b) => a + b, 0) / this.yPositionHistory.length;
    return avg;
  }

  /**
   * Get note name from scale index
   * @param {number} index - Index in scale array
   * @returns {string} Note name (e.g., 'C4')
   */
  getNoteFromIndex(index) {
    const clampedIndex = Math.max(0, Math.min(this.scale.length - 1, index));
    return this.scale[clampedIndex];
  }

  /**
   * Play a note using ASTAudio
   * @param {string} note - Note name (e.g., 'C4')
   * @param {number} velocity - Note velocity/volume (0-1, where 0=silent, 1=loudest)
   * @param {number} reverb - Reverb amount (0-1, where 0=no reverb, 1=max reverb)
   */
  async playNote(note, velocity = 0.5, reverb = 0) {
    try {
      const instrument = window.ASTAudio?.instrument || window.ASTAudio?.synth;
      if (instrument && instrument.triggerAttackRelease) {
        // Play note for a short duration with velocity control
        instrument.triggerAttackRelease(note, '8n', undefined, velocity);
      }
      
      // Apply reverb if available
      if (instrument && instrument.reverb && typeof reverb === 'number') {
        instrument.reverb.wet.value = reverb;
        console.log(`[HandSonifier] Playing note: ${note}, velocity: ${velocity.toFixed(2)}, reverb: ${reverb.toFixed(2)}`);
      }
    } catch (err) {
      console.warn('[HandSonifier] Error playing note:', err);
    }
  }

  /**
   * Process pose landmarks and extract right hand position
   * @param {Array} landmarks - Array of landmarks from pose detection (33 landmarks)
   */
  processFrame(landmarks) {
    if (!landmarks || landmarks.length <= this.RIGHT_HAND_WRIST) {
      return;
    }

    const wristLandmark = landmarks[this.RIGHT_HAND_WRIST];

    // Check confidence threshold
    if (!wristLandmark || wristLandmark.visibility < this.minConfidence) {
      return;
    }

    // Convert normalized coordinates (0-1) to pixel coordinates
    const yPixel = wristLandmark.y * this.canvasHeight;
    const xPixel = wristLandmark.x * this.canvasWidth;

    // Apply smoothing to reduce jitter
    const smoothedY = this.smoothYPosition(yPixel);

    // Normalize to 0-1 range
    const normalizedY = this.normalizeYPosition(smoothedY);
    const normalizedX = this.normalizeXPosition(xPixel);

    // Map to scale index
    const newNoteIndex = this.mapYPositionToScaleIndex(normalizedY);

    // Only trigger note change if index actually changed
    if (newNoteIndex !== this.currentNoteIndex) {
      this.currentNoteIndex = newNoteIndex;
      this.currentNote = this.getNoteFromIndex(newNoteIndex);

      // Calculate velocity based on Y position
      // Inverted: top of screen (low normalizedY) = louder, bottom (high normalizedY) = quieter
      const velocity = 1 - normalizedY; // Range: 0.2-1.0 after clamping
      const clampedVelocity = Math.max(0.2, Math.min(1.0, velocity));

      // Calculate reverb based on X position
      // Center (x=0.5) = no reverb, sides (x=0 or x=1) = high reverb
      const reverb = this.calculateReverbFromX(normalizedX);

      // Play the note with velocity and reverb
      this.playNote(this.currentNote, clampedVelocity, reverb);

      // Notify listeners
      this.onNoteChange({
        note: this.currentNote,
        index: newNoteIndex,
        confidence: wristLandmark.visibility,
        normalizedY: normalizedY,
        normalizedX: normalizedX,
        velocity: clampedVelocity,
        reverb: reverb
      });
    }
  }

  /**
   * Get current note being played
   * @returns {string|null} Current note name or null if no note is active
   */
  getCurrentNote() {
    return this.currentNote;
  }

  /**
   * Get current scale index
   * @returns {number} Current index in scale
   */
  getCurrentIndex() {
    return this.currentNoteIndex;
  }

  /**
   * Reset state
   */
  reset() {
    this.yPositionHistory = [];
    this.currentNoteIndex = -1;
    this.currentNote = null;
  }
}
