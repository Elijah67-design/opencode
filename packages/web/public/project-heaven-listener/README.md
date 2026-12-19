# Project Heaven Listener

A free, static, mobile-first research prototype. It runs in a modern browser, including Chrome on Android. There are no accounts, paid APIs, remote AI models, or telescope connections. Imported data and evidence records stay in the current browser session; use **Export JSON** to save an evidence log.

The name is not a scientific claim: this tool cannot detect God or divine communication. Similarity to speech, model output, and unexplained patterns do not establish that a signal contains speech or has a particular source.

## Open the prototype

The app is plain HTML, CSS, and JavaScript with no build step or dependencies. Open `index.html` from a static web host. In this repository it is served from the web package's public directory at `/project-heaven-listener/` when that site is deployed.

For a beginner using only an Android phone:

1. Open this folder in GitHub and fork the repository to your account.
2. Connect your fork to a free static host that lets you choose a repository subdirectory as its site root, and set `packages/web/public/project-heaven-listener/` as that directory (it already contains `index.html`; no build command is needed). GitHub Pages' branch-folder setting does not publish an arbitrary subdirectory; using Pages requires a GitHub Actions workflow to publish this folder.
3. Open the published HTTPS address in Chrome on Android. Grant no special permissions; audio starts only when you press **Play sonification**.
4. To change the app later, edit `index.html`, `app.css`, or `app.js` in GitHub's web editor and redeploy.

Free hosting availability and quotas are set by the hosting provider; the app itself has no paid or hosted dependencies. You can also serve the folder from any computer with a static HTTP server. Some Android file browsers do not allow JavaScript audio or downloads from `file://`, so HTTPS hosting is the most reliable phone-only option.

## Load data

Use **Import data** to choose a UTF-8 `.json` or plain `.csv` file of at most 5 MB and 20,000 observations. JSON point values are numbers. CSV must have a header row; quoting or comma-containing fields are not supported.

JSON shape:

```json
{
  "name": "Short descriptive name",
  "metadata": {
    "source": "Archive collection URL and observation identifier",
    "instrument": "Telescope / receiver, if known"
  },
  "observations": [
    { "time": 0, "frequency_hz": 1420000000, "value": 0.12 },
    { "time": 1, "frequency_hz": 1420000000, "value": 0.18 }
  ]
}
```

Equivalent CSV:

```csv
time,frequency_hz,value
0,1420000000,0.12
1,1420000000,0.18
```

`frequency` may be used instead of `frequency_hz`; `amplitude` may be used instead of `value`. The app assumes frequencies are in Hz and uses the supplied time coordinates as-is. It does not infer units, calibrate values, or parse telescope binary formats such as `.fil`, `.h5`, or `.raw`. Imported files start as **Unclassified candidate**. A human-selected category and verification status are only notes, not automated validation.

## Use a Breakthrough Listen public observation

1. Visit the [Breakthrough Listen Open Data archive](https://seti.berkeley.edu/opendata/) and choose a public observation. Follow its archive documentation and terms. Prefer a small downloadable sample or make a small time/frequency slice; do not download a large observation to a phone.
2. Save the observation's exact archive page/file URL, target, instrument, observation identifier/time, frequency and time units, file checksum if supplied, and any processing/reduction notes. Keep the original file unchanged.
3. Many archive products are telescope-specific binary files, not CSV/JSON. This prototype does not read them. On a computer, use the open-source [Breakthrough Listen `blimpy` toolkit](https://github.com/UCBerkeleySETI/blimpy) to inspect the header and extract a small filterbank slice. Its `Waterfall` API accepts frequency bounds in MHz and time bounds as integration indices, and exposes the data matrix and frequency channels. The following example exports only a small, single-stream slice. It refuses selections above the app's point limit rather than silently down-sampling data.

   Save as `export_bl_slice.py` on a computer with Python, `numpy`, and `blimpy` installed (`python3 -m pip install blimpy`):

   ```python
   import json
   import sys
   from pathlib import Path

   import numpy as np
   from blimpy import Waterfall

   if len(sys.argv) != 8:
       raise SystemExit(
           "Usage: python3 export_bl_slice.py INPUT.fil ARCHIVE_URL F_START_MHZ F_STOP_MHZ T_START T_STOP OUTPUT.json"
       )

   source_path, archive_url = sys.argv[1:3]
   f_start, f_stop = map(float, sys.argv[3:5])
   t_start, t_stop = map(int, sys.argv[5:7])
   output_path = Path(sys.argv[7])
   waterfall = Waterfall(
       source_path,
       f_start=f_start,
       f_stop=f_stop,
       t_start=t_start,
       t_stop=t_stop,
   )
   data = waterfall.data
   if data.ndim != 3 or data.shape[1] != 1:
       raise SystemExit(f"Expected one data stream; got array shape {data.shape}.")
   if "tsamp" not in waterfall.header:
       raise SystemExit("No tsamp value in header; cannot label time coordinates in seconds.")

   plane = data[:, 0, :]
   if plane.size == 0:
       raise SystemExit("The selected slice is empty.")
   if plane.size > 20_000:
       raise SystemExit(
           f"Slice contains {plane.size:,} points; narrow the time/frequency bounds to at most 20,000."
       )

   frequencies_hz = waterfall.get_freqs() * 1_000_000
   times_seconds = np.arange(plane.shape[0]) * float(waterfall.header["tsamp"])
   observations = [
       {
           "time": float(times_seconds[t]),
           "frequency_hz": float(frequencies_hz[f]),
           "value": float(plane[t, f]),
       }
       for t in range(plane.shape[0])
       for f in range(plane.shape[1])
   ]
   result = {
       "name": Path(source_path).name,
       "metadata": {
           "source": archive_url,
           "instrument": str(waterfall.header.get("telescope_id", "Not identified in header")),
           "frequency_units": "Hz",
           "time_units": "seconds from selected slice start",
           "conversion": "blimpy Waterfall; raw selected values; no calibration or filtering by this script",
       },
       "observations": observations,
   }
   output_path.write_text(json.dumps(result, allow_nan=False), encoding="utf-8")
   print(f"Wrote {len(observations):,} points to {output_path}")
   ```

   Run it with the local file, its exact archive URL, frequency bounds taken from that file's header (MHz), integration-index bounds, and an output path. `Waterfall` supports `.fil` and `.h5`; the script deliberately handles only a one-stream selection. If your file is `.h5`, pass it as the input file. Review the `blimpy` output/header and this script's assumptions before using its export.
4. Do not copy the synthetic example's values or metadata into a real-data record. Keep the exported slice below 5 MB and 20,000 points, import it in the app, and check that displayed frequency/time ranges match the source header. Leave its category **Unclassified candidate** until independently verified. Record what you actually observe, limitations, and verification status in the Evidence Log, then export its JSON.

`blimpy` is useful for opening Breakthrough Listen filterbank data, but exact conversion still depends on the observation format and header. The example is an optional desktop preparation step, not built into this prototype; it does not fetch archive files or verify their provenance. Confirm conversion details against the archive and toolkit documentation.

## What is and is not supported

- **Included:** a deterministic, generated synthetic demonstration; local JSON/CSV import; frequency-versus-time plot; value-to-tone sonification using Web Audio; arithmetic pattern summaries; human-entered categories/notes; downloadable evidence JSON.
- **Not included:** live telescope access, data discovery/download, binary `.fil`/`.h5`/`.raw` decoders, calibrated astronomy processing, RFI identification, speech recognition, generative AI, source verification, cloud storage, or proof of speech/divine communication.
- The investigator is deliberately a small deterministic summary, not an AI model. It reports calculations from the imported values and broad possible causes; it does not classify the source.
- Sonification is newly generated audio mapped from values. It is not the original received sound and is not evidence that the radio data contained speech.
- The evidence log exists in memory only until the page closes. Export JSON to retain it. Files are read locally and are not uploaded by this app.
