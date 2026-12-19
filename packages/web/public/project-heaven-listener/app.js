"use strict";

(() => {
  const MAX_FILE_BYTES = 5 * 1024 * 1024;
  const MAX_POINTS = 20000;
  const categoryNames = {
    astronomical: "Astronomical signal (verified)",
    terrestrial: "Terrestrial radio interference",
    noise: "Ordinary noise",
    synthetic: "Synthetic demonstration",
    unclassified: "Unclassified candidate",
  };
  const $ = (selector) => {
    const element = document.querySelector(selector);
    if (!element) throw new Error(`Missing page element: ${selector}`);
    return element;
  };

  const elements = {
    canvas: $("#spectrum"),
    file: $("#file-input"),
    error: $("#import-error"),
    normalize: $("#normalize-toggle"),
    classification: $("#classification"),
    investigator: $("#investigator-output"),
    evidenceList: $("#evidence-list"),
    exportButton: $("#export-evidence"),
    audioStatus: $("#audio-status"),
    playButton: $("#play-audio"),
    stopButton: $("#stop-audio"),
  };

  let dataset;
  let records = [];
  let audioContext;
  let activeOscillator;
  let activeGain;

  function makeSyntheticSample() {
    const observations = [];
    const timeCount = 40;
    const frequencyCount = 28;
    for (let t = 0; t < timeCount; t += 1) {
      for (let f = 0; f < frequencyCount; f += 1) {
        const drift = 7 + Math.floor(t * 0.19);
        const ridge = Math.exp(-((f - drift) ** 2) / 1.1) * 0.76;
        const texture = (Math.sin(t * 1.73 + f * 0.61) + Math.cos(f * 2.11 - t * 0.37) + 2) / 14;
        observations.push({
          time: t,
          frequency: 1420405751 + f * 250,
          value: Number((0.08 + texture + ridge).toFixed(4)),
        });
      }
    }
    return {
      name: "Synthetic drift demonstration",
      source: "Generated locally · not a telescope observation",
      instrument: "None — algorithmic illustration",
      synthetic: true,
      fileName: "bundled-synthetic-demo (generated in app)",
      fileSize: null,
      fileType: "Synthetic JSON-like values",
      observations,
    };
  }

  function setDataset(next) {
    stopAudio();
    dataset = next;
    elements.classification.value = next.synthetic ? "synthetic" : "unclassified";
    elements.classification.disabled = next.synthetic;
    $("#classification-help").textContent = next.synthetic
      ? "This generated demonstration remains labeled synthetic; patterns do not change its origin."
      : "A visual pattern cannot establish a source. Imported data starts unclassified.";
    $("#dataset-name").textContent = next.name;
    $("#dataset-source").textContent = next.source;
    $("#dataset-badge").textContent = next.synthetic ? "SYNTHETIC" : "USER IMPORT";
    $("#dataset-badge").className = `chart-badge ${next.synthetic ? "synthetic-badge" : "imported-badge"}`;
    $("#meta-source").textContent = next.source;
    $("#meta-instrument").textContent = next.instrument || "Not provided";
    $("#meta-file").textContent = `${next.fileName} · ${next.fileSize === null ? next.fileType : `${formatBytes(next.fileSize)} · ${next.fileType}`}`;
    $("#point-count").textContent = `${next.observations.length.toLocaleString()} data points`;
    $("#chart-description").textContent = next.synthetic
      ? "Synthetic demonstration only. The drifting ridge and background are generated mathematical values; no observation was collected."
      : "Imported values plotted as supplied. The plot does not verify the file source, telescope, units, or processing history.";
    updateMetadata(next.observations);
    drawChart();
    updateInvestigator();
    hideError();
  }

  function updateMetadata(points) {
    const times = points.map((point) => point.time);
    const frequencies = points.map((point) => point.frequency);
    const minTime = Math.min(...times);
    const maxTime = Math.max(...times);
    const minFrequency = Math.min(...frequencies);
    const maxFrequency = Math.max(...frequencies);
    $("#meta-frequency").textContent = minFrequency === maxFrequency
      ? formatFrequency(minFrequency)
      : `${formatFrequency(minFrequency)} – ${formatFrequency(maxFrequency)}`;
    $("#meta-time").textContent = minTime === maxTime
      ? `${formatNumber(minTime)}`
      : `${formatNumber(minTime)} – ${formatNumber(maxTime)} (input time units)`;
    $("#time-range").textContent = `t ${formatNumber(minTime)}–${formatNumber(maxTime)}`;
  }

  function drawChart() {
    const canvas = elements.canvas;
    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(bounds.width * ratio);
    canvas.height = Math.round(bounds.height * ratio);
    const context = canvas.getContext("2d");
    if (!context) return;
    context.scale(ratio, ratio);
    const width = bounds.width;
    const height = bounds.height;
    const pad = { left: 82, right: 12, top: 8, bottom: 28 };
    const plotWidth = width - pad.left - pad.right;
    const plotHeight = height - pad.top - pad.bottom;
    const points = dataset.observations;
    const times = points.map((point) => point.time);
    const frequencies = points.map((point) => point.frequency);
    const values = points.map((point) => point.value);
    const minTime = Math.min(...times);
    const maxTime = Math.max(...times);
    const minFrequency = Math.min(...frequencies);
    const maxFrequency = Math.max(...frequencies);
    const minValue = Math.min(...values);
    const maxValue = Math.max(...values);
    const timeSpan = maxTime - minTime || 1;
    const frequencySpan = maxFrequency - minFrequency || 1;
    const valueSpan = maxValue - minValue || 1;
    context.fillStyle = "#0b1418";
    context.fillRect(0, 0, width, height);

    for (let tick = 0; tick <= 4; tick += 1) {
      const x = pad.left + (plotWidth * tick) / 4;
      const y = pad.top + (plotHeight * tick) / 4;
      context.strokeStyle = "#243238";
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(x, pad.top);
      context.lineTo(x, pad.top + plotHeight);
      context.moveTo(pad.left, y);
      context.lineTo(pad.left + plotWidth, y);
      context.stroke();
      context.fillStyle = "#728388";
      context.font = "9px monospace";
      context.textAlign = "center";
      context.fillText(formatNumber(minTime + (timeSpan * tick) / 4), x, height - 8);
      context.textAlign = "right";
      context.fillText(
        formatFrequency(maxFrequency - (frequencySpan * tick) / 4),
        pad.left - 7,
        y + 3,
      );
    }

    const cells = new Map();
    for (const point of points) {
      const x = Math.min(95, Math.floor(((point.time - minTime) / timeSpan) * 96));
      const y = Math.min(63, Math.floor(((maxFrequency - point.frequency) / frequencySpan) * 64));
      const key = `${x},${y}`;
      const cell = cells.get(key) || { x, y, value: 0, count: 0 };
      cell.value += point.value;
      cell.count += 1;
      cells.set(key, cell);
    }
    const cellWidth = plotWidth / 96 + 0.7;
    const cellHeight = plotHeight / 64 + 0.7;
    for (const cell of cells.values()) {
      const average = cell.value / cell.count;
      const intensity = elements.normalize.checked ? (average - minValue) / valueSpan : Math.max(0, Math.min(1, average));
      context.fillStyle = heatColor(intensity);
      context.fillRect(
        pad.left + (cell.x / 96) * plotWidth,
        pad.top + (cell.y / 64) * plotHeight,
        cellWidth,
        cellHeight,
      );
    }
    context.fillStyle = "#91a1a5";
    context.font = "9px monospace";
    context.textAlign = "center";
    context.fillText("TIME (input units)", pad.left + plotWidth / 2, height - 1);
    context.save();
    context.translate(10, pad.top + plotHeight / 2);
    context.rotate(-Math.PI / 2);
    context.fillText("FREQUENCY", 0, 0);
    context.restore();
  }

  function heatColor(value) {
    const stops = [
      [18, 54, 61],
      [36, 111, 97],
      [112, 209, 157],
      [237, 177, 111],
    ];
    const scaled = Math.max(0, Math.min(0.9999, value)) * (stops.length - 1);
    const start = Math.floor(scaled);
    const part = scaled - start;
    const color = stops[start].map((channel, index) => Math.round(channel + (stops[start + 1][index] - channel) * part));
    return `rgb(${color.join(" ")})`;
  }

  function updateInvestigator() {
    const points = dataset.observations;
    const values = points.map((point) => point.value);
    const times = [...new Set(points.map((point) => point.time))].sort((a, b) => a - b);
    const frequencies = [...new Set(points.map((point) => point.frequency))].sort((a, b) => a - b);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    const peak = points.reduce((strongest, point) => point.value > strongest.value ? point : strongest);
    const strongestByTime = times.map((time) => points
      .filter((point) => point.time === time)
      .reduce((strongest, point) => point.value > strongest.value ? point : strongest));
    const drift = strongestByTime.length > 1
      ? strongestByTime[strongestByTime.length - 1].frequency - strongestByTime[0].frequency
      : 0;
    const notes = [
      ["DATA SHAPE", `${points.length.toLocaleString()} finite values across ${times.length} time coordinate${times.length === 1 ? "" : "s"} and ${frequencies.length} frequency coordinate${frequencies.length === 1 ? "" : "s"}.`],
      ["VALUE RANGE", `Minimum ${formatNumber(min)}, maximum ${formatNumber(max)}; arithmetic mean ${formatNumber(mean)}. These are input values, not calibrated power.`],
      ["STRONGEST BIN", `The largest supplied value is at t ${formatNumber(peak.time)}, ${formatFrequency(peak.frequency)}. The brightest bin alone does not identify a source.`],
      ["PATTERN CHECK", times.length > 1 && frequencies.length > 1
        ? `Strongest-bin frequency changes by ${formatFrequency(drift)} from first to last time sample. Drift can arise from real sources, RFI, receiver effects, or processing.`
        : "Too few distinct time or frequency coordinates to describe a drift pattern."],
      ["LIMIT", dataset.synthetic
        ? "This is generated synthetic data. Its deliberate ridge is a teaching illustration, not a discovery."
        : "This simple plot cannot check provenance, calibration, Doppler correction, telescope pointing, or terrestrial interference."],
    ];
    elements.investigator.replaceChildren(...notes.map(([label, text]) => {
      const card = document.createElement("article");
      card.className = "insight";
      const title = document.createElement("span");
      title.className = "insight-label";
      title.textContent = label;
      const paragraph = document.createElement("p");
      paragraph.textContent = text;
      card.append(title, paragraph);
      return card;
    }));
  }

  function parseJson(text, file) {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.observations)) {
      throw new Error("JSON must contain an observations array and optional metadata.");
    }
    const observations = parsed.observations.map((point) => normalizePoint(point));
    const metadata = parsed.metadata && typeof parsed.metadata === "object" ? parsed.metadata : parsed;
    return {
      name: typeof parsed.name === "string" ? parsed.name : file.name,
      source: typeof metadata.source === "string" ? metadata.source : "User-provided file · source not independently verified",
      instrument: typeof metadata.instrument === "string" ? metadata.instrument : "Not provided",
      synthetic: false,
      fileName: file.name,
      fileSize: file.size,
      fileType: file.type || "JSON",
      observations,
    };
  }

  function parseCsv(text, file) {
    const lines = text.trim().split(/\r?\n/).filter((line) => line.trim());
    if (lines.length < 2) throw new Error("CSV needs a header row and at least one observation.");
    const headers = lines[0].split(",").map((header) => header.trim().toLowerCase());
    const timeIndex = headers.indexOf("time");
    const frequencyIndex = headers.indexOf("frequency_hz") >= 0 ? headers.indexOf("frequency_hz") : headers.indexOf("frequency");
    const valueIndex = headers.indexOf("value") >= 0 ? headers.indexOf("value") : headers.indexOf("amplitude");
    if ([timeIndex, frequencyIndex, valueIndex].some((index) => index < 0)) {
      throw new Error("CSV must have time, frequency_hz (or frequency), and value (or amplitude) columns.");
    }
    const observations = lines.slice(1).map((line, index) => {
      const columns = line.split(",");
      return normalizePoint({
        time: columns[timeIndex],
        frequency: columns[frequencyIndex],
        value: columns[valueIndex],
      }, index + 2);
    });
    return {
      name: file.name,
      source: "User-provided CSV · source not independently verified",
      instrument: "Not provided",
      synthetic: false,
      fileName: file.name,
      fileSize: file.size,
      fileType: file.type || "CSV",
      observations,
    };
  }

  function normalizePoint(point, rowNumber) {
    if (!point || typeof point !== "object") throw new Error(`Observation ${rowNumber || ""} is not an object.`);
    const time = Number(point.time);
    const frequency = Number(point.frequency_hz ?? point.frequency);
    const value = Number(point.value ?? point.amplitude);
    if (![time, frequency, value].every(Number.isFinite)) {
      throw new Error(`Observation ${rowNumber || ""} needs finite time, frequency, and value numbers.`);
    }
    return { time, frequency, value };
  }

  async function importFile(file) {
    hideError();
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) return showError("This file is larger than 5 MB. Export a smaller slice before importing.");
    const extension = file.name.toLowerCase().split(".").pop();
    if (extension !== "json" && extension !== "csv") {
      return showError("Unsupported file. Choose a .json or .csv file; binary telescope formats are not supported.");
    }
    try {
      const text = await file.text();
      const next = extension === "json" ? parseJson(text, file) : parseCsv(text, file);
      if (next.observations.length === 0) throw new Error("No observations were found in this file.");
      if (next.observations.length > MAX_POINTS) throw new Error(`This file has more than ${MAX_POINTS.toLocaleString()} observations.`);
      setDataset(next);
    } catch (error) {
      showError(error instanceof Error ? error.message : "The file could not be read.");
    } finally {
      elements.file.value = "";
    }
  }

  function createRecord() {
    const points = dataset.observations;
    const values = points.map((point) => point.value);
    return {
      recordedAt: new Date().toISOString(),
      source: dataset.source,
      dataset: dataset.name,
      file: {
        name: dataset.fileName,
        sizeBytes: dataset.fileSize,
        type: dataset.fileType,
        points: points.length,
      },
      category: elements.classification.value,
      processing: {
        displayNormalization: elements.normalize.checked,
        sonification: "Strongest value per time coordinate mapped to a tone; no speech decoding.",
        filtering: "None",
      },
      frequencyRangeHz: [Math.min(...points.map((point) => point.frequency)), Math.max(...points.map((point) => point.frequency))],
      timeRange: [Math.min(...points.map((point) => point.time)), Math.max(...points.map((point) => point.time))],
      valueRange: [Math.min(...values), Math.max(...values)],
      investigatorSummary: elements.investigator.innerText,
      observations: $("#observations").value.trim() || "No additional user notes.",
      limitations: dataset.synthetic
        ? "Synthetic algorithmic demonstration, not telescope data; no scientific inference is possible."
        : "Source and processing are not verified by this app; no RFI, calibration, or speech analysis performed.",
      verificationStatus: $("#verification").value,
    };
  }

  function renderRecords() {
    $("#evidence-count").textContent = `${records.length} ${records.length === 1 ? "record" : "records"}`;
    elements.exportButton.disabled = records.length === 0;
    elements.evidenceList.replaceChildren(...[...records].reverse().map((record) => {
      const item = document.createElement("li");
      item.className = "evidence-item";
      const title = document.createElement("strong");
      title.textContent = `${categoryNames[record.category]} · ${record.dataset}`;
      const time = document.createElement("time");
      time.dateTime = record.recordedAt;
      time.textContent = new Date(record.recordedAt).toLocaleString();
      const detail = document.createElement("span");
      detail.textContent = `${record.file.points} points · ${record.verificationStatus} · ${record.observations}`;
      item.append(title, time, detail);
      return item;
    }));
  }

  function exportRecords() {
    const blob = new Blob([JSON.stringify({ application: "Project Heaven Listener", exportedAt: new Date().toISOString(), records }, null, 2)], {
      type: "application/json",
    });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.download = "project-heaven-listener-evidence.json";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function playAudio() {
    if (!dataset.observations.length) return;
    if (!window.AudioContext) {
      elements.audioStatus.textContent = "Web Audio is not available in this browser.";
      return;
    }
    stopAudio();
    audioContext = new AudioContext();
    await audioContext.resume();
    activeOscillator = audioContext.createOscillator();
    activeGain = audioContext.createGain();
    const gain = Number($("#audio-gain").value) / 100;
    activeGain.gain.setValueAtTime(gain * 0.16, audioContext.currentTime);
    activeOscillator.type = "sine";
    activeOscillator.connect(activeGain);
    activeGain.connect(audioContext.destination);
    const times = [...new Set(dataset.observations.map((point) => point.time))].sort((a, b) => a - b);
    const strongest = times.map((time) => dataset.observations
      .filter((point) => point.time === time)
      .reduce((peak, point) => point.value > peak.value ? point : peak));
    const min = Math.min(...strongest.map((point) => point.value));
    const span = Math.max(...strongest.map((point) => point.value)) - min || 1;
    const start = audioContext.currentTime + 0.04;
    const duration = Math.min(0.1, 4 / strongest.length);
    strongest.forEach((point, index) => {
      const tone = 220 + ((point.value - min) / span) * 660;
      activeOscillator.frequency.setValueAtTime(tone, start + index * duration);
    });
    activeOscillator.start(start);
    activeOscillator.stop(start + strongest.length * duration);
    elements.playButton.disabled = true;
    elements.stopButton.disabled = false;
    elements.audioStatus.textContent = "Playing a value-to-tone sonification. This is not recorded signal audio.";
    activeOscillator.onended = () => {
      activeOscillator = undefined;
      activeGain?.disconnect();
      activeGain = undefined;
      const finishedContext = audioContext;
      audioContext = undefined;
      if (finishedContext) void finishedContext.close();
      elements.playButton.disabled = false;
      elements.stopButton.disabled = true;
      elements.audioStatus.textContent = "Sonification finished; no speech was decoded.";
    };
  }

  function stopAudio() {
    if (activeOscillator) {
      activeOscillator.onended = null;
      try {
        activeOscillator.stop();
      } catch {
        // The oscillator may already have reached its scheduled end.
      }
      activeOscillator.disconnect();
      activeOscillator = undefined;
    }
    activeGain?.disconnect();
    activeGain = undefined;
    if (audioContext) {
      void audioContext.close();
      audioContext = undefined;
    }
    elements.playButton.disabled = false;
    elements.stopButton.disabled = true;
  }

  function formatFrequency(value) {
    const absolute = Math.abs(value);
    const options = { maximumSignificantDigits: 9 };
    if (absolute >= 1e9) return `${(value / 1e9).toLocaleString("en", options)} GHz`;
    if (absolute >= 1e6) return `${(value / 1e6).toLocaleString("en", options)} MHz`;
    if (absolute >= 1e3) return `${(value / 1e3).toLocaleString("en", options)} kHz`;
    return `${value.toLocaleString("en", options)} Hz`;
  }

  function formatNumber(value) {
    return Number(value.toPrecision(5)).toLocaleString("en", { maximumFractionDigits: 5 });
  }

  function formatBytes(bytes) {
    return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function showError(message) {
    elements.error.textContent = message;
    elements.error.hidden = false;
  }

  function hideError() {
    elements.error.textContent = "";
    elements.error.hidden = true;
  }

  $("#load-sample").addEventListener("click", () => setDataset(makeSyntheticSample()));
  elements.file.addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    if (file) void importFile(file);
  });
  elements.normalize.addEventListener("change", drawChart);
  $("#audio-gain").addEventListener("input", (event) => {
    const value = Number(event.target.value);
    $("#gain-value").textContent = `${value}%`;
    if (activeGain && audioContext) activeGain.gain.setTargetAtTime((value / 100) * 0.16, audioContext.currentTime, 0.03);
  });
  elements.playButton.addEventListener("click", () => void playAudio().catch((error) => {
    stopAudio();
    elements.audioStatus.textContent = error instanceof Error ? `Audio could not start: ${error.message}` : "Audio could not start.";
  }));
  elements.stopButton.addEventListener("click", () => {
    stopAudio();
    elements.audioStatus.textContent = "Sonification stopped.";
  });
  $("#record-evidence").addEventListener("click", () => {
    records.push(createRecord());
    renderRecords();
  });
  elements.exportButton.addEventListener("click", exportRecords);
  window.addEventListener("resize", drawChart);
  if ("ResizeObserver" in window) new ResizeObserver(drawChart).observe(elements.canvas.parentElement);
  setDataset(makeSyntheticSample());
})();
