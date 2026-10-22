const form = document.querySelector("#attendance-form");
const lrnInput = document.querySelector("#lrn");
const result = document.querySelector("#result");
const message = document.querySelector("#message");
const scanButton = document.querySelector("#start-scan");
const readButton = document.querySelector("#read-id");
const stopButton = document.querySelector("#stop-scan");
const scanStatus = document.querySelector("#scan-status");
const video = document.querySelector("#camera-preview");
const canvas = document.querySelector("#capture-canvas");
const refreshAttendanceButton = document.querySelector("#refresh-attendance");
window.studentLRNs = JSON.parse(document.body.dataset.studentLrns || "[]");
let cameraStream;
let ocrRunning = false;

async function checkIn(lrn) {
  message.className = "message";
  message.textContent = "Checking ID...";
  try {
    const response = await fetch("/api/attendance", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({lrn}),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to check in.");
    const resultStatus = document.querySelector("#result-status");
    resultStatus.textContent = data.record.status;
    resultStatus.className = `status-pill ${data.record.status.toLowerCase()}`;
    document.querySelector("#student-name").textContent = data.student.name;
    document.querySelector("#student-lrn").textContent = data.student.lrn;
    document.querySelector("#student-grade").textContent = data.student.grade_level;
    document.querySelector("#student-section").textContent = data.student.section;
    document.querySelector("#record-time").textContent = `${data.record.date} · ${data.record.time}`;
    document.querySelector("#result-sub-status").textContent = data.record.sub_status || "-";
    result.hidden = false;
    message.className = data.duplicate ? "message" : "message success";
    message.textContent = data.message || `${data.record.status} - ${data.record.sub_status}.`;
    updateRoster(data.student.lrn, data.record);
  } catch (error) {
    result.hidden = true;
    message.className = "message error";
    message.textContent = error.message;
  }
}

function updateRoster(lrn, record) {
  const row = document.querySelector(`[data-student-lrn="${lrn}"]`);
  if (!row) return;
  const status = row.querySelector(".attendance-status");
  status.textContent = record.status;
  status.className = `attendance-status ${record.status.toLowerCase()}`;
  const subStatus = row.querySelector(".attendance-sub-status");
  subStatus.textContent = record.sub_status || "-";
  subStatus.className = `attendance-sub-status ${(record.sub_status || "-").toLowerCase().replaceAll(" ", "-")}`;
  row.querySelector(".attendance-date").textContent = record.date;
  row.querySelector(".attendance-time").textContent = record.time;
  const presentCount = document.querySelectorAll(".attendance-status.present").length;
  const totalCount = document.querySelectorAll(".attendance-table tbody tr").length;
  document.querySelector(".roster-count").textContent = `${presentCount}/${totalCount} present`;
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  checkIn(lrnInput.value);
});

document.querySelectorAll(".id-link").forEach((button) => {
  button.addEventListener("click", () => {
    lrnInput.value = button.dataset.id;
    checkIn(button.dataset.id);
  });
});

refreshAttendanceButton.addEventListener("click", async () => {
  if (!window.confirm("Reset today's attendance? Every student will return to ABSENT.")) return;
  refreshAttendanceButton.disabled = true;
  try {
    const response = await fetch("/api/attendance/reset", {method: "POST"});
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to refresh attendance.");
    window.location.reload();
  } catch (error) {
    message.className = "message error";
    message.textContent = error.message;
    refreshAttendanceButton.disabled = false;
  }
});

function cameraErrorMessage(error) {
  if (!window.isSecureContext) return "Camera access needs HTTPS on phones. Use HTTPS or manual entry.";
  if (error && error.name === "NotAllowedError") return "Camera permission was denied. Allow it in browser settings, then try again.";
  if (error && error.name === "NotFoundError") return "No camera was found on this device.";
  if (error && error.name === "NotReadableError") return "The camera is busy in another app. Close that app and try again.";
  return "Camera could not start. Check permission, HTTPS, and that no other app is using it.";
}

async function startCamera() {
  if (cameraStream) return;
  if (!window.isSecureContext) {
    scanStatus.textContent = cameraErrorMessage();
    return;
  }
  scanStatus.textContent = "Requesting camera access...";
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: {facingMode: {ideal: "environment"}, width: {ideal: 1280}, height: {ideal: 720}},
      audio: false,
    });
    video.srcObject = cameraStream;
    await video.play();
    scanButton.disabled = true;
    readButton.disabled = false;
    stopButton.disabled = false;
    scanStatus.textContent = "Camera ready. Center the whole ID card, then press Read ID.";
  } catch (error) {
    scanStatus.textContent = cameraErrorMessage(error);
  }
}

function stopCamera(statusText = "Camera stopped.") {
  if (cameraStream) {
    cameraStream.getTracks().forEach((track) => track.stop());
    cameraStream = null;
  }
  video.srcObject = null;
  scanButton.disabled = false;
  readButton.disabled = true;
  stopButton.disabled = true;
  scanStatus.textContent = statusText;
}

function findLrn(ocrText) {
  const digits = ocrText.replace(/\D/g, "");
  return window.studentLRNs.find((lrn) => digits.includes(lrn));
}

async function readIdCard() {
  if (!cameraStream || ocrRunning) return;
  if (!window.Tesseract) {
    scanStatus.textContent = "OCR is still loading. Check your internet connection and try again.";
    return;
  }
  ocrRunning = true;
  readButton.disabled = true;
  scanStatus.textContent = "Reading the ID card... keep it steady.";
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
  try {
    const result = await Tesseract.recognize(canvas, "eng", {
      workerPath: "/static/vendor/worker.min.js",
      corePath: "/static/vendor/tesseract-core.wasm.js",
      langPath: "/static/vendor/tessdata",
      logger: (progress) => {
        if (progress.status === "recognizing text") {
          scanStatus.textContent = `Reading ID card... ${Math.round(progress.progress * 100)}%`;
        }
      },
    });
    const lrn = findLrn(result.data.text);
    if (!lrn) {
      scanStatus.textContent = "LRN was not clear. Move closer, improve lighting, and try again.";
      readButton.disabled = false;
      return;
    }
    lrnInput.value = lrn;
    await checkIn(lrn);
    stopCamera("ID read successfully.");
  } catch (error) {
    scanStatus.textContent = "Could not read this ID. Hold it steady and try again, or enter the ID manually.";
    readButton.disabled = false;
  } finally {
    ocrRunning = false;
  }
}

scanButton.addEventListener("click", startCamera);
readButton.addEventListener("click", readIdCard);
stopButton.addEventListener("click", () => stopCamera());
