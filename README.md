# ASTvinci

ASTvinci is a collection of browser-based experiments for exploring data and
movement through sound. It is a static website: HTML, CSS, and JavaScript are
served directly by Nginx, with no application server, build step, or package
installation required. Pages use browser APIs and third-party JavaScript
libraries loaded from CDNs.

## Pages and website structure

| Page | URL | Purpose |
| --- | --- | --- |
| Home | `/` or `/index.html` | Landing page linking to the main tools. |
| CSV Sonifier | `/csv_sonifier.html` | Loads a supplied or included CSV dataset, maps its numeric columns to notes and audio effects, visualizes the resulting sequence, and can play, record, or save it. |
| Sequence Library | `/library.html` | Lists sequences saved in this browser, plays them, exports MIDI, and deletes saved items. |
| Melody Interpolation | `/interpolation.html` | Uses Magenta MusicVAE to generate intermediate melodies between two saved sequences, and supports previewing and playing the generated path. |
| Pose Landmarker | `/movement/index.html` | Runs MediaPipe pose detection on an explicitly enabled webcam stream and sonifies the detected right wrist position. |
| Pie Sonification Demo | `/demo.html` | A standalone, hard-coded example that maps three pie-chart sectors to spatialized notes during a rotating visual sweep. It is not linked from the home page. |

### How the pieces fit together

```text
index.html
  ├── csv_sonifier.html ── audio.js, analytics.js, datasets/
  ├── library.html ─────── audio.js
  ├── interpolation.html ─ audio.js, Magenta MusicVAE
  ├── movement/index.html ─ audio.js, movement/pose_app.js,
  │                         movement/hand_sonifier.js, MediaPipe
  └── demo.html ────────── Tone.js, D3.js
```

`audio.js` is the shared Tone.js audio engine used by the CSV Sonifier,
Sequence Library, Melody Interpolation, and Pose Landmarker. It provides a
default synthesizer, lazy-loaded instrument samples, and a shared delay/reverb
signal chain. The pages have their own UI and state; they communicate saved
melodies through browser `localStorage`, not through a server.

## CSV Sonifier

The CSV page is the primary data-to-sound workflow:

1. The page reads `datasets/datasets.json` and populates the dataset selector.
   Each manifest entry identifies a CSV file and includes display metadata,
   allowed sonification columns, tooltip columns, and optional filter columns.
2. The selected CSV is fetched from `datasets/` and parsed with Papa Parse.
   Headers are retained, values are dynamically typed, and numeric-looking
   string values are converted to numbers.
3. The column selectors map one numeric field to pitch and optionally map two
   fields to reverb and delay. Dataset-specific `sonifiable_fields` constrain
   the choices; fields not present in the CSV are ignored.
4. Optional categorical filters narrow the rows used for playback. The offset
   control skips rows from that filtered set.
5. The selected values are normalized independently to the range 0–1. Pitch
   chooses a note from the selected scale; reverb and delay become effect wet
   levels. Constant or non-numeric columns normalize to zero.
6. A two-bar sequence is generated, up to the selected number of notes per bar.
   The p5 canvas draws it as a piano roll, with pitch controlling vertical
   position and the effect mappings contributing to color. Hovering a note
   shows source-row and dataset tooltip values.
7. Playback schedules the notes and effect changes on Tone.js' transport.
   Instruments load on demand. The recording control captures Tone.js output
   through the browser's `MediaRecorder` and downloads a WebM file.
8. Saving stores the generated note data, mapping choices, instrument, dataset,
   scale, and note duration under `astvinci_sequences` in local storage. This
   is the same key read by the Sequence Library and Melody Interpolation pages.

The included data and metadata live in `datasets/`. Add a dataset by placing
its CSV (and optional artwork) there and adding a corresponding entry to
`datasets/datasets.json`. Column names in `sonifiable_fields`,
`tooltip_fields`, and `filterable_fields` must match the CSV headers exactly.

## Sequence Library

The library reads `astvinci_sequences` from local storage and renders one card
per saved sequence. Playback schedules its notes and saved effect values on
Tone.js' transport, loading the selected instrument when necessary. MIDI export
converts the melody into a `.mid` download at 120 BPM. Deleting a sequence
updates local storage immediately.

Local storage belongs to the current browser origin and profile. Sequences do
not automatically sync between devices, browsers, or different origins (for
example, `localhost` and a deployed hostname).

## Melody Interpolation

The interpolation page loads saved sequences from the same local-storage key
as the library. It converts each melody to Magenta's quantized
`NoteSequence` representation, using 16th-note steps over a 32-step,
two-bar window. After the remote MusicVAE model initializes, a row can select
start and end melodies and a number of stages. MusicVAE supplies the
intermediate sequences; the original saved melodies are retained as the two
endpoints.

Each row is shown as a strip of piano-roll SVG previews. A cell can be played
alone, a row can play from left to right, or all non-empty rows can play in
order. When the endpoints use different instruments, the row interpolates
between those instruments with a crossfade. Reverb and delay values from the
endpoint melodies are also mapped across the sequence. Adding subsequent rows
can chain their start melody to the previous row's selected endpoint.

The VAE checkpoint is loaded from Magenta's public Google Cloud Storage URL;
the model therefore requires network access the first time it is used.

## Pose Landmarker

The movement page requests webcam access only after the user presses **Enable
Camera**. `PoseDetector` loads MediaPipe Tasks Vision and its WebAssembly
runtime, preferring the bundled lite model (`movement/pose_landmarker_lite.task`)
and falling back to the public model URL if the local model is unavailable.
MediaPipe analyzes each new video frame, draws pose landmarks on a canvas, and
reports performance statistics and landmark coordinates to the page.

`HandSonifier` consumes the right-wrist landmark (index 16). It smooths the
vertical coordinate over a short frame window, maps height to a note in its
scale, uses height for velocity, and uses horizontal distance from the center
for reverb. It triggers a note only when the mapped note changes. The camera
button stops the stream and resets the sonifier.

## Pie Sonification Demo

`demo.html` is an independent D3.js and Tone.js sample rather than a data
import tool. Its three sectors and values are declared in the page. Pressing
the play button schedules a full-circle sweep: each sector's note is spatially
positioned with a 3D HRTF panner at that sector's midpoint, and a moving dot
tracks the sweep. Synth timbre differs by sector category, and the temporary
synths and effects are disposed after playback.

## Shared audio engine

`audio.js` creates the common Tone.js effect chain:

```text
instruments → feedback delay → reverb → compressor → limiter → speakers
```

The polyphonic synthesizer is available immediately. Sampled instruments are
loaded lazily from public Tone.js and jsDelivr sample URLs and cached after
loading. The default piano begins loading when the script is evaluated; pages
can use the synthesizer while the samples load. The page must load Tone.js
before `audio.js`.

## Interaction logging

The CSV Sonifier includes `analytics.js`. It creates a random browser-local
identifier once and sends selected UI actions to a same-origin request such as
`/log?data=<encoded-event>`. The event data contains that identifier, an
element/action name, and the action value where applicable.

Nginx handles `/log` directly; there is no analytics application endpoint or
database. The `interaction_log` format writes the remote address, local time,
and request line (including its query string) to
`/var/log/nginx/interaction.log`. The location responds with HTTP 204 and does
not serve a body. In a Docker container, this file is inside the container and
is not persisted across container removal unless a host volume is mounted.
Because the remote address and event query are recorded in the access log,
deployments should treat this file as potentially identifying interaction
data and apply an appropriate retention and access policy.

## Running locally

The recommended way to run the site is with Docker:

```sh
docker build -t astvinci .
docker run --rm --name astvinci -p 8080:80 astvinci
```

Then open <http://localhost:8080>. To inspect interaction events while the
container is running:

```sh
docker exec astvinci cat /var/log/nginx/interaction.log
```

The site can also be served by any static-file HTTP server with the repository
root as its document root. To retain interaction logging on another server,
configure its `/log` route to record requests and return an empty 204 response;
otherwise that endpoint is available only with the included Nginx setup. Serving
over HTTP is necessary for browser features such as webcam access and
same-origin `fetch`; opening an HTML file directly with `file://` is not
equivalent.

## Dockerfile and Nginx

The `Dockerfile` starts from the lightweight `nginx:alpine` image, copies this
repository's `nginx.conf` into Nginx's configuration location, copies the site
files (including `datasets/` and `movement/`) into `/usr/share/nginx/html/`,
and documents port 80 with `EXPOSE`. Its command runs Nginx in the foreground
so it remains the container's main process. `.dockerignore` excludes
repository-only files from the build context.

`nginx.conf` defines a worker connection limit and an HTTP server. Requests to
`/` and other static paths are served from `/usr/share/nginx/html/`, with
`index.html` as the directory index. Requests to `/log` are instead written
using the custom `interaction_log` format and receive an empty 204 response.
Nginx's `$request` variable includes the request target and query string, so
the encoded `data` parameter sent by `analytics.js` is present in the log
line. This endpoint is only a logging mechanism; it does not validate,
transform, or persist events anywhere outside that Nginx log file.

## External dependencies and browser requirements

The pages load third-party libraries, models, and some instrument samples from
their CDN or public hosting URLs. Network access is needed for those assets.
Audio playback must be initiated by a user gesture in browsers that restrict
autoplay. Webcam use requires user permission and a secure context (HTTPS, or
localhost). The application itself has no build-time dependency manager or
automated test suite configured in this repository.
