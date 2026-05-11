/**
 * audio.js — Shared audio engine for ASTvinci.
 *
 * Provides a Salamander grand-piano sampler as the default instrument,
 * with a fallback PolySynth available immediately while samples load.
 *
 * USAGE:
 *   1. Include Tone.js BEFORE this script:
 *        <script src="https://cdnjs.cloudflare.com/ajax/libs/tone/14.8.49/Tone.js"></script>
 *        <script src="audio.js"></script>
 *
 *   2. Wait for the piano to load, then use the instrument:
 *        ASTAudio.ready.then(() => {
 *            // ASTAudio.instrument is now the piano sampler
 *            ASTAudio.instrument.triggerAttackRelease('C4', '8n');
 *        });
 *
 *      Or use it immediately (falls back to synth while piano loads):
 *        ASTAudio.instrument.triggerAttackRelease('C4', '8n');
 *
 *   3. Optional FX are pre-wired (reverb → delay → destination):
 *        ASTAudio.reverb.wet.rampTo(0.5, 0.1);
 *        ASTAudio.delay.wet.rampTo(0.3, 0.1);
 *
 * EXPORTS (on window.ASTAudio):
 *   .instrument  — the currently active Tone.js instrument (piano or synth)
 *   .piano       — the Tone.Sampler (null until loaded)
 *   .synth       — the fallback Tone.PolySynth (always available)
 *   .reverb      — Tone.Reverb  (wet: 0 by default)
 *   .delay       — Tone.FeedbackDelay (wet: 0 by default)
 *   .ready       — Promise that resolves when the piano is loaded
 *   .isReady     — boolean, true after piano has loaded
 */
(function () {
    'use strict';

    /* ---------------------------------------------------------
       FX chain: instrument → delay → reverb → destination
       --------------------------------------------------------- */
    const reverb = new Tone.Reverb({ decay: 3, wet: 0 }).toDestination();
    const delay  = new Tone.FeedbackDelay('8n', 0.5).connect(reverb);
    delay.wet.value = 0;

    /* ---------------------------------------------------------
       Fallback synth (available immediately)
       --------------------------------------------------------- */
    const synth = new Tone.PolySynth(Tone.Synth, {
        envelope: { attack: 0.05, decay: 0.1, sustain: 0.3, release: 1 }
    }).connect(delay);

    /* ---------------------------------------------------------
       Salamander Grand Piano sampler
       --------------------------------------------------------- */
    let piano = null;
    let isReady = false;

    // The public handle — starts as the synth, swaps to piano when loaded
    let instrument = synth;

    const readyPromise = new Promise((resolve) => {
        piano = new Tone.Sampler({
            urls: {
                A0:    'A0.mp3',
                C1:    'C1.mp3',
                'D#1': 'Ds1.mp3',
                'F#1': 'Fs1.mp3',
                A1:    'A1.mp3',
                C2:    'C2.mp3',
                'D#2': 'Ds2.mp3',
                'F#2': 'Fs2.mp3',
                A2:    'A2.mp3',
                C3:    'C3.mp3',
                'D#3': 'Ds3.mp3',
                'F#3': 'Fs3.mp3',
                A3:    'A3.mp3',
                C4:    'C4.mp3',
                'D#4': 'Ds4.mp3',
                'F#4': 'Fs4.mp3',
                A4:    'A4.mp3',
                C5:    'C5.mp3',
                'D#5': 'Ds5.mp3',
                'F#5': 'Fs5.mp3',
                A5:    'A5.mp3',
                C6:    'C6.mp3',
                'D#6': 'Ds6.mp3',
                'F#6': 'Fs6.mp3',
                A6:    'A6.mp3',
                C7:    'C7.mp3',
                'D#7': 'Ds7.mp3',
                'F#7': 'Fs7.mp3',
                A7:    'A7.mp3',
                C8:    'C8.mp3'
            },
            release: 1,
            baseUrl: 'https://tonejs.github.io/audio/salamander/',
            onload: () => {
                isReady = true;
                instrument = piano;
                console.log('[ASTAudio] Salamander piano loaded.');
                resolve();
            }
        }).connect(delay);
    });

    /* ---------------------------------------------------------
       Public API
       --------------------------------------------------------- */
    window.ASTAudio = {
        /** The currently active instrument (piano once loaded, synth before). */
        get instrument() { return instrument; },
        /** The Tone.Sampler instance (null-safe; available after .ready). */
        get piano()      { return piano; },
        /** The fallback PolySynth. */
        synth,
        /** Pre-wired Tone.Reverb. */
        reverb,
        /** Pre-wired Tone.FeedbackDelay. */
        delay,
        /** Promise that resolves when the piano sampler is loaded. */
        ready: readyPromise,
        /** Boolean — true once the piano has finished loading. */
        get isReady()    { return isReady; }
    };
})();
