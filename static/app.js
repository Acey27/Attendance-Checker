const students = JSON.parse(document.body.dataset.students || "[]");
const gameState = {
  unlocked: false,
  selectedStudent: null,
  cameraStream: null,
  ocrRunning: false,
  moving: true,
  doorAnimating: false,
  doorOpened: false,
  sitting: false,
  entryPhase: "idle",
  firstPerson: false,
  tabletOpen: false,
  attendanceMode: null,
  scanTarget: null,
  scanStarted: false,
  callTimer: null,
};

let renderer;
let scene;
let camera;
let clock;
let teacher;
let door;
let deskTablet;
let classroomObjects = [];
let selectedObject;
let moveTarget;
let cameraFocus;
let entryBarriers;
let entryStart;
const movementVelocity = new THREE.Vector3();
const joystickVector = new THREE.Vector3();
const wallMeshes = [];
const emptySeats = [];
let classroomReady = false;
const keys = {};
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const defaultCameraPosition = new THREE.Vector3(12, 8.5, 14);
const defaultLookAt = new THREE.Vector3(0, 1.5, 0);

const $ = (selector) => document.querySelector(selector);
const show = (id) => { $("#" + id).hidden = false; };
const hide = (id) => { $("#" + id).hidden = true; };
const setText = (selector, value) => { $(selector).textContent = value; };

function initials(student) {
  return student.name.split(" ").slice(0, 2).map((part) => part[0]).join("");
}

function updateProgress() {
  const present = students.filter((student) => student.status === "PRESENT").length;
  setText("#present-count", `${present}/${students.length}`);
  setText("#tablet-total", `${present}/${students.length}`);
  $("#progress-bar").style.width = `${(present / students.length) * 100}%`;
}

function renderTabletRoster() {
  const body = $("#tablet-roster");
  body.replaceChildren();
  students.forEach((student, index) => {
    const record = student;
    const row = document.createElement("tr");
    row.dataset.lrn = student.lrn;
    row.innerHTML = `<td data-label="#">${index + 1}</td><td data-label="Full name">${student.name}</td><td data-label="LRN">${student.lrn}</td><td data-label="Grade">${student.grade_level}</td><td data-label="Section">${student.section}</td><td data-label="Status" class="sheet-status ${student.status === "PRESENT" ? "sheet-present" : "sheet-absent"}">${student.status}</td><td data-label="Date" class="sheet-date">${record.date || "-"}</td><td data-label="Time" class="sheet-time">${record.time || "-"}</td>`;
    body.appendChild(row);
  });
  updateProgress();
}

function updateTabletRow(student, record) {
  const row = $(`#tablet-roster tr[data-lrn="${student.lrn}"]`);
  if (!row) return;
  const status = row.querySelector(".sheet-status");
  status.textContent = record.status;
  status.className = `sheet-status ${record.status === "PRESENT" ? "sheet-present" : "sheet-absent"}`;
  row.querySelector(".sheet-date").textContent = record.date || "-";
  row.querySelector(".sheet-time").textContent = record.time || "-";
  row.classList.add("selected");
}

function clearTabletAttendance() {
  students.forEach((student) => {
    student.status = "";
    student.sub_status = "";
    student.date = "";
    student.time = "";
  });
  $("#tablet-empty").hidden = false;
  $("#tablet-content").hidden = true;
  $("#tablet-task").textContent = "Today's workbook has been reset.";
  renderTabletRoster();
  classroomObjects.forEach((node) => {
    if (node.userData.statusDot) node.userData.statusDot.material = material(0x6a5361);
  });
}

function updateStatus(message, hint = message) {
  setText("#game-status", message);
  setText("#game-hint", hint);
}

function updateTablet(student, record) {
  $("#tablet-empty").hidden = true;
  $("#tablet-content").hidden = false;
  setText("#tablet-name", student.name);
  setText("#tablet-lrn", student.lrn);
  setText("#tablet-grade", student.grade_level);
  setText("#tablet-section", student.section);
  setText("#tablet-time", `${record.date} ${record.time}`);
  setText("#tablet-status", record.status);
  $("#tablet-status").className = `status-badge ${record.status.toLowerCase()}`;
  updateTabletRow(student, record);
  updateProgress();
}

function material(color, roughness = 0.8) {
  return new THREE.MeshStandardMaterial({color, roughness, flatShading: true});
}

function box(parent, size, color, position, options = {}) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material(color, options.roughness));
  mesh.position.set(...position);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  if (options.name) mesh.name = options.name;
  if (options.kind) mesh.userData.kind = options.kind;
  if (options.wall) wallMeshes.push(mesh);
  parent.add(mesh);
  return mesh;
}

function cylinder(parent, radius, height, color, position, options = {}) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, options.segments || 8), material(color));
  mesh.position.set(...position);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addLabel(text, position, color = 0xfff8dd, size = 0.32) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 96;
  const context = canvas.getContext("2d");
  context.font = "bold 34px monospace";
  context.fillStyle = `#${color.toString(16).padStart(6, "0")}`;
  context.textAlign = "center";
  context.fillText(text, 256, 56);
  const texture = new THREE.CanvasTexture(canvas);
  const label = new THREE.Mesh(new THREE.PlaneGeometry(size * 5, size), new THREE.MeshBasicMaterial({map: texture, transparent: true}));
  label.position.set(...position);
  label.rotation.x = -Math.PI / 2;
  scene.add(label);
  return label;
}

function createBlockCharacter(color, isTeacher = false) {
  const character = new THREE.Group();
  const body = box(character, [isTeacher ? 0.9 : 0.72, 1.1, 0.55], color, [0, 1.55, 0]);
  const head = box(character, [0.72, 0.72, 0.72], 0xf2bd8e, [0, 2.55, 0]);
  box(character, [0.78, 0.18, 0.78], 0x3b2930, [0, 2.96, 0]);
  box(character, [0.12, 0.12, 0.05], 0x17233b, [-0.16, 2.58, -0.37]);
  box(character, [0.12, 0.12, 0.05], 0x17233b, [0.16, 2.58, -0.37]);
  box(character, [0.22, 0.05, 0.05], 0x8d3d3b, [0, 2.38, -0.38]);
  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.25, 1.0, 0);
  box(leftLeg, [0.22, 0.9, 0.25], 0x263957, [0, -0.45, 0]);
  box(leftLeg, [0.3, 0.16, 0.42], 0x17233b, [0, -0.92, -0.08]);
  character.add(leftLeg);
  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.25, 1.0, 0);
  box(rightLeg, [0.22, 0.9, 0.25], 0x263957, [0, -0.45, 0]);
  box(rightLeg, [0.3, 0.16, 0.42], 0x17233b, [0, -0.92, -0.08]);
  character.add(rightLeg);
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.58, 1.98, 0);
  box(leftArm, [0.2, 0.9, 0.22], 0xf2bd8e, [0, -0.45, 0]);
  box(leftArm, [0.27, 0.27, 0.27], 0xf2bd8e, [0, -0.95, 0]);
  character.add(leftArm);
  const rightArm = new THREE.Group();
  rightArm.position.set(0.58, 1.98, 0);
  box(rightArm, [0.2, 0.9, 0.22], 0xf2bd8e, [0, -0.45, 0]);
  box(rightArm, [0.27, 0.27, 0.27], 0xf2bd8e, [0, -0.95, 0]);
  character.add(rightArm);
  character.userData = {body, leftLeg, rightLeg, leftArm, rightArm, originalArmY: 1.52, raisedAt: 0, student: null, walkPhase: Math.random() * Math.PI};
  character.castShadow = true;
  return character;
}

function createDesk(x, z, color, isTeacherDesk = false) {
  const desk = new THREE.Group();
  desk.position.set(x, 0, z);
  box(desk, [2.2, 0.26, 1.05], color, [0, 1.2, 0]);
  for (const legX of [-0.8, 0.8]) box(desk, [0.16, 1.2, 0.16], 0x4d302a, [legX, 0.55, 0]);
  scene.add(desk);
  if (isTeacherDesk) {
    deskTablet = box(desk, [0.72, 0.08, 0.48], 0x263957, [-0.34, 1.4, 0], {kind: "tablet"});
    box(desk, [0.36, 0.1, 0.3], 0x17233b, [0.48, 1.4, 0], {kind: "scanner"});
    addLabel("TABLET", [x - 0.34, 1.46, z - 0.08], 0xf5c451, 0.11);
    addLabel("ID SCAN", [x + 0.48, 1.46, z - 0.08], 0x55b89b, 0.09);
  }
  return desk;
}

function buildEnvironment() {
  scene.background = new THREE.Color(0x8fc4d1);
  scene.fog = new THREE.Fog(0x8fc4d1, 18, 38);
  const ambient = new THREE.HemisphereLight(0xfff1d0, 0x40516d, 0.9);
  scene.add(ambient);
  const sun = new THREE.DirectionalLight(0xfff0c4, 1.35);
  sun.position.set(6, 14, 8); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); scene.add(sun);
  box(scene, [26, 0.3, 30], 0xead5a5, [0, -0.2, 0]);
  box(scene, [26, 5.5, 0.25], 0xd7b77d, [0, 2.7, -9], {wall: true});
  box(scene, [0.25, 5.5, 30], 0xd7b77d, [-13, 2.7, 0], {wall: true});
  box(scene, [0.25, 5.5, 30], 0xd7b77d, [13, 2.7, 0], {wall: true});
  for (let z = -8; z < 15; z += 2) box(scene, [26, 0.04, 0.05], 0xc3a772, [0, 0, z]);
  box(scene, [26, 0.12, 0.3], 0x17233b, [0, 5.2, -8.85]);
  box(scene, [3, 2.3, 0.15], 0x79b6c9, [7.5, 3.2, -8.7]);
  box(scene, [0.12, 2.3, 0.2], 0x17233b, [7.5, 3.2, -8.55]);
  box(scene, [3.2, 0.12, 0.2], 0x17233b, [7.5, 3.2, -8.55]);
  addLabel("CLASS 9", [7.5, 4.6, -8.58], 0xf5c451, 0.3);
  addLabel("GROUP A", [-6.1, 0.03, -7.9], 0x17233b, 0.23);
  addLabel("GROUP B", [3.2, 0.03, -7.9], 0x17233b, 0.23);
  buildDoor();
  createDesk(6.6, 0.8, 0x8a513b, true);
  addLabel("TEACHER DESK", [6.6, 0.02, 1.55], 0x17233b, 0.17);
  students.forEach((student, index) => createStudent(student, index));
  createEmptySeat(0);
  createEmptySeat(1);
}

function buildDoor() {
  entryBarriers = new THREE.Group();
  box(entryBarriers, [9.7, 5.5, 0.25], 0xd7b77d, [-6.65, 2.7, 5.1], {wall: true});
  box(entryBarriers, [9.7, 5.5, 0.25], 0xd7b77d, [6.65, 2.7, 5.1], {wall: true});
  scene.add(entryBarriers);
  const frame = new THREE.Group();
  frame.position.set(0, 0, 5.1);
  box(frame, [3.2, 0.35, 0.35], 0x17233b, [0, 4.3, 0]);
  box(frame, [0.35, 4.6, 0.35], 0x17233b, [-1.45, 2.15, 0]);
  box(frame, [0.35, 4.6, 0.35], 0x17233b, [1.45, 2.15, 0]);
  door = new THREE.Group();
  door.position.set(0, 0, 0);
  box(door, [2.65, 4.1, 0.2], 0x6d4860, [0, 2.05, 0]);
  cylinder(door, 0.12, 0.12, 0xf5c451, [1.05, 2.05, -0.18], {segments: 12}).rotation.x = Math.PI / 2;
  frame.add(door);
  entryBarriers.add(frame);
  addLabel("LOCKED CLASSROOM", [0, 0.03, 5.7], 0x17233b, 0.18);
}

function createStudent(student, index) {
  const col = index % 6;
  const row = Math.floor(index / 6);
  const x = -7.5 + col * 3;
  const z = -1.2 - row * 2.15;
  createDesk(x, z, col < 3 ? 0x7c9b8d : 0x9a6f54);
  const node = createBlockCharacter(col < 3 ? 0x55b89b : 0xe35245);
  node.position.set(x, 0, z - 0.75);
  node.rotation.y = Math.atan2(-(0 - x), -(5.1 - (z - 0.75)));
  node.userData.student = student;
  node.userData.originalX = x;
  node.userData.originalZ = z - 0.75;
  const idCard = box(node, [0.42, 0.28, 0.05], 0xf5c451, [0.72, 1.45, -0.25]);
  idCard.visible = false;
  node.userData.idCard = idCard;
  node.userData.statusDot = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), material(student.status === "PRESENT" ? 0x55b89b : 0x6a5361));
  node.userData.statusDot.position.set(0.6, 3.1, 0);
  node.add(node.userData.statusDot);
  scene.add(node);
  classroomObjects.push(node);
  addLabel(student.name.split(" ")[0], [x, 0.03, z - 1.45], 0x17233b, 0.12);
}

function createEmptySeat(index) {
  const x = 10.2;
  const z = -1.2 - index * 2.15;
  createDesk(x, z, 0xb2a076);
  const chair = new THREE.Group();
  chair.position.set(x, 0, z - 0.75);
  box(chair, [0.9, 0.15, 0.9], 0x7b8494, [0, 0.75, 0]);
  box(chair, [0.12, 1.2, 0.12], 0x526073, [0, 0.25, 0.28]);
  chair.userData.emptyChair = true;
  chair.userData.originalX = x;
  chair.userData.originalZ = z - 0.75;
  scene.add(chair);
  emptySeats.push(chair);
  addLabel("EMPTY", [x, 0.03, z - 1.45], 0x6a5361, 0.12);
}

function openPasswordIfNearDoor() {
  if (!gameState.unlocked && teacher && teacher.position.distanceTo(new THREE.Vector3(0, 0, 5.1)) < 2.8) show("password-modal");
}

function beginTeacherEntry() {
  gameState.unlocked = true;
  gameState.doorAnimating = true;
  gameState.moving = false;
  gameState.doorOpened = false;
  gameState.entryPhase = "reaching";
  entryStart = teacher.position.clone();
  gameState.entryStarted = performance.now();
  hide("password-modal");
  setText("#mission-copy", "Reach for the handle, open the door, and enter the classroom.");
  updateStatus("Reaching for the handle", "The teacher is reaching for the door handle.");
}

function updateDoorAndEntry(delta) {
  if (!gameState.doorAnimating) return;
  const elapsed = performance.now() - gameState.entryStarted;
  if (gameState.entryPhase === "reaching") {
    const progress = Math.min(1, elapsed / 600);
    teacher.userData.rightArm.rotation.z = -1.15 * progress;
    if (progress >= 1) {
      gameState.entryPhase = "opening";
      gameState.entryStarted = performance.now();
      updateStatus("Opening the classroom", "The handle turns and the classroom door is opening.");
    }
    return;
  }
  if (gameState.entryPhase === "opening") {
    const progress = Math.min(1, elapsed / 900);
    door.rotation.y = -Math.PI / 2 * progress;
    if (progress >= 1) {
      gameState.doorOpened = true;
      gameState.entryPhase = "walking";
      gameState.entryStarted = performance.now();
      teacher.userData.rightArm.rotation.z = 0;
      if (entryBarriers && entryBarriers.parent) entryBarriers.parent.remove(entryBarriers);
      updateStatus("Door open", "The teacher is walking in from the side toward the tablet.");
    }
    return;
  }
  if (gameState.entryPhase === "walking") {
    const walkProgress = Math.min(1, elapsed / 1700);
    const eased = walkProgress * walkProgress * (3 - 2 * walkProgress);
    teacher.position.lerpVectors(entryStart, new THREE.Vector3(6.6, 0, 2.15), eased);
    if (walkProgress >= 1 && !gameState.sitting) {
      gameState.sitting = true;
      gameState.doorAnimating = false;
      gameState.moving = true;
      gameState.firstPerson = false;
      teacher.rotation.set(0, 0, 0);
      teacher.scale.set(1, 1, 1);
      setText("#mission-copy", "You are at the desk. Choose Scan ID or Call Surname.");
      $("#tablet-toggle").disabled = false;
      updateStatus("At the teacher's desk", "First-person view is ready. Choose Scan ID or Call Surname.");
    }
  }
}

function moveTeacher(delta) {
  if (!gameState.moving || !teacher) return;
  const direction = new THREE.Vector3();
  if (keys.w || keys.ArrowUp) direction.z -= 1;
  if (keys.s || keys.ArrowDown) direction.z += 1;
  if (keys.a || keys.ArrowLeft) direction.x -= 1;
  if (keys.d || keys.ArrowRight) direction.x += 1;
  direction.add(joystickVector);
  if (moveTarget) {
    const targetDirection = moveTarget.clone().sub(teacher.position); targetDirection.y = 0;
    if (targetDirection.length() < 0.35) moveTarget = null; else direction.add(targetDirection.normalize());
  }
  if (direction.length()) direction.normalize();
  const desiredVelocity = direction.multiplyScalar(4.2);
  const smoothing = 1 - Math.pow(0.001, delta);
  movementVelocity.lerp(desiredVelocity, smoothing);
  if (movementVelocity.lengthSq() < 0.0025) { movementVelocity.set(0, 0, 0); return; }
  teacher.rotation.y = Math.atan2(-movementVelocity.x, -movementVelocity.z);
  const nextPosition = teacher.position.clone().addScaledVector(movementVelocity, delta);
  nextPosition.x = THREE.MathUtils.clamp(nextPosition.x, -11.5, 11.5);
  nextPosition.z = THREE.MathUtils.clamp(nextPosition.z, -7.5, 13.5);
  if (!gameState.unlocked && nextPosition.z < 5.7) {
    nextPosition.z = 5.7;
    moveTarget = null;
    updateStatus("Door is locked", "You bumped into the classroom door. Press E or tap it to enter the password.");
  }
  teacher.position.copy(nextPosition);
  if (!gameState.unlocked && teacher.position.distanceTo(new THREE.Vector3(0, 0, 5.1)) < 2.8) updateStatus("At the classroom door", "Press E or tap the door to enter the password.");
}

function focusStudent(student, showStudentCard = false) {
  const node = classroomObjects.find((item) => item.userData.student && item.userData.student.lrn === student.lrn);
  if (!node) return;
  if (selectedObject?.userData.leftArm) selectedObject.userData.leftArm.rotation.z = 0;
  if (selectedObject?.userData.rightArm) selectedObject.userData.rightArm.rotation.z = 0;
  if (selectedObject?.userData.idCard) selectedObject.userData.idCard.visible = false;
  selectedObject = node;
  node.userData.raisedAt = performance.now();
  node.userData.leftArm.rotation.z = -2.35;
  node.userData.rightArm.rotation.z = 0;
  cameraFocus = {node, started: performance.now(), duration: 2100};
  setText("#selected-name", student.name);
  setText("#selected-surname", `${student.name.split(" ").pop()} is raising a hand.`);
  setText("#student-portrait", initials(student));
  setText("#student-message", student.status === "PRESENT" ? "This student is already marked for today." : "Confirm to record PRESENT with the current time.");
  $("#confirm-student").disabled = student.status === "PRESENT";
  if (showStudentCard) show("student-modal");
}

function focusEmptyChair() {
  if (!emptySeats.length) return;
  if (selectedObject?.userData.leftArm) selectedObject.userData.leftArm.rotation.z = 0;
  if (selectedObject?.userData.rightArm) selectedObject.userData.rightArm.rotation.z = 0;
  if (selectedObject?.userData.idCard) selectedObject.userData.idCard.visible = false;
  const chair = emptySeats[Math.floor(Math.random() * emptySeats.length)];
  selectedObject = chair;
  cameraFocus = {node: chair, started: performance.now(), duration: 2100};
  setText("#tablet-task", "No student raised a hand. This seat is empty.");
  updateStatus("No response", "No student raised a hand. The camera is showing an empty chair.");
}

function markNoResponse(student) {
  if (!student) return;
  const now = new Date();
  const date = now.toLocaleDateString("en-US", {month: "long", day: "2-digit", year: "numeric"});
  const time = now.toLocaleTimeString("en-US", {hour: "2-digit", minute: "2-digit"});
  student.status = "ABSENT";
  student.sub_status = "";
  student.date = date;
  student.time = time;
  updateTabletRow(student, {status: "ABSENT", date, time});
  updateProgress();
}

function updateFocus() {
  if (!cameraFocus) return;
  const node = cameraFocus.node;
  const progress = Math.min(1, (performance.now() - cameraFocus.started) / 700);
  const focusOrigin = new THREE.Vector3(node.position.x, 1.8, node.position.z);
  const focusPosition = new THREE.Vector3(node.position.x + 4.5, 4.4, node.position.z + 5.5);
  const focusDirection = focusPosition.clone().sub(focusOrigin);
  const focusDistance = focusDirection.length();
  focusDirection.normalize();
  raycaster.set(focusOrigin, focusDirection);
  const activeWalls = wallMeshes.filter((wall) => {
    let root = wall;
    while (root.parent) root = root.parent;
    return root === scene;
  });
  const blocked = raycaster.intersectObjects(activeWalls, true)[0];
  if (blocked && blocked.distance < focusDistance) {
    focusPosition.copy(focusOrigin).addScaledVector(focusDirection, Math.max(1.5, blocked.distance - 0.35));
  }
  camera.position.lerp(focusPosition, progress * 0.08);
  camera.lookAt(node.position.x, 1.7, node.position.z);
  if (performance.now() - cameraFocus.started > cameraFocus.duration) cameraFocus = null;
}

function updateThirdPersonCamera() {
  if (gameState.firstPerson || cameraFocus || !teacher) return;
  const followOffset = new THREE.Vector3(0, 5.6, 9.2);
  const followPosition = teacher.position.clone().add(followOffset);
  camera.position.lerp(followPosition, 0.08);
  camera.lookAt(teacher.position.x, teacher.position.y + 1.4, teacher.position.z - 1.2);
}

function updateAttendanceMission() {
  if (gameState.attendanceMode !== "scan" || gameState.scanStarted || !gameState.scanTarget || !teacher) return;
  const node = classroomObjects.find((item) => item.userData.student?.lrn === gameState.scanTarget.lrn);
  if (node && teacher.position.distanceTo(node.position) < 3.4) {
    gameState.scanStarted = true;
    beginAutomaticScan();
  }
}

function updateTeacherWalkAnimation(delta) {
  if (!teacher?.userData) return;
  const moving = gameState.moving && movementVelocity.length() > 0.12;
  const data = teacher.userData;
  if (moving) data.walkPhase += delta * 11;
  const swing = moving ? Math.sin(data.walkPhase) * 0.55 : 0;
  data.leftLeg.rotation.x = swing;
  data.rightLeg.rotation.x = -swing;
  if (gameState.entryPhase === "idle" || gameState.sitting) {
    data.leftArm.rotation.x = -swing * 0.7;
    if (!gameState.attendanceMode) data.rightArm.rotation.x = swing * 0.7;
  }
  data.body.position.y = 1.55 + (moving ? Math.abs(Math.sin(data.walkPhase)) * 0.04 : 0);
}

async function unlockClassroom(password) {
  const response = await fetch("/api/classroom/unlock", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({password})});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "The classroom stayed locked.");
  beginTeacherEntry();
}

async function checkIn(student) {
  const response = await fetch("/api/attendance", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({lrn: student.lrn, classroom_game: true})});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Attendance could not be recorded.");
  const localStudent = students.find((item) => item.lrn === data.student.lrn);
  localStudent.status = data.record.status;
  localStudent.sub_status = data.record.sub_status;
  updateTablet(data.student, data.record);
  const node = classroomObjects.find((item) => item.userData.student && item.userData.student.lrn === data.student.lrn);
  if (node) node.userData.statusDot.material = material(data.record.status === "PRESENT" ? 0x55b89b : 0x6a5361);
  setText("#student-message", data.duplicate ? data.message : `${data.record.status} recorded at ${data.record.time}.`);
  $("#confirm-student").disabled = true;
  hide("student-modal");
  updateStatus(data.duplicate ? "Already recorded" : "Attendance saved", "Choose another method to continue roll call.");
}

function chooseSurname() {
  closeTablet();
  const surname = $("#call-surname").value.trim().toLowerCase();
  const eligible = students.filter((student) => student.status !== "PRESENT" && (!surname || student.name.split(" ").pop().toLowerCase().includes(surname)));
  if (!eligible.length) {
    focusEmptyChair();
    setText("#game-hint", surname ? `No absent student matched “${surname}”.` : "No eligible student raised a hand.");
    return;
  }
  gameState.attendanceMode = "call";
  gameState.selectedStudent = eligible[Math.floor(Math.random() * eligible.length)];
  if (Math.random() < 0.3) {
    markNoResponse(gameState.selectedStudent);
    focusEmptyChair();
    setText("#game-hint", `${gameState.selectedStudent.name.split(" ").pop()} did not raise a hand. Marked ABSENT with no date or time.`);
    gameState.selectedStudent = null;
    return;
  }
  focusStudent(gameState.selectedStudent);
  updateStatus("Surname called", "A student is raising a hand. Walk closer to see the response.");
  clearTimeout(gameState.callTimer);
  gameState.callTimer = setTimeout(() => checkIn(gameState.selectedStudent), 1800);
}

function openTablet() {
  if (!gameState.sitting) return;
  gameState.tabletOpen = true;
  gameState.moving = false;
  $("#call-surname").value = "";
  $("#tablet-call").disabled = true;
  show("tablet-overlay");
  setText("#tablet-task", "Choose an attendance mission.");
}

function closeTablet() {
  gameState.tabletOpen = false;
  hide("tablet-overlay");
  if (gameState.sitting && !gameState.scanStarted) gameState.moving = true;
}

function chooseScan() {
  const eligible = students.filter((student) => student.status !== "PRESENT");
  closeTablet();
  if (!eligible.length) { setText("#game-hint", "Everyone is present. Reset today's attendance to play again."); return; }
  gameState.attendanceMode = "scan";
  gameState.scanTarget = eligible[Math.floor(Math.random() * eligible.length)];
  gameState.scanStarted = false;
  gameState.selectedStudent = gameState.scanTarget;
  focusStudent(gameState.scanTarget);
  updateStatus("Scan mission started", "Walk toward the student raising a hand. Their ID will appear when you get close.");
}

function openCallPanel() {
  $("#call-surname").focus();
}

function beginAutomaticScan() {
  const node = classroomObjects.find((item) => item.userData.student?.lrn === gameState.scanTarget?.lrn);
  if (node) node.userData.idCard.visible = true;
  setText("#game-hint", "The student is showing an ID. Opening the camera scanner...");
  show("scan-modal");
  startCamera().then(() => setTimeout(() => readIdCard(), 1200));
}

function cameraErrorMessage(error) {
  if (!window.isSecureContext) return "Camera access needs HTTPS on phones. Manual entry is still available.";
  if (error && error.name === "NotAllowedError") return "Camera permission was denied.";
  if (error && error.name === "NotFoundError") return "No camera was found on this device.";
  return "Camera could not start. Check permission and try again.";
}

async function startCamera() {
  if (gameState.cameraStream) return;
  setText("#scan-status", "Requesting camera access...");
  try {
    gameState.cameraStream = await navigator.mediaDevices.getUserMedia({video: {facingMode: {ideal: "environment"}}, audio: false});
    $("#camera-preview").srcObject = gameState.cameraStream;
    await $("#camera-preview").play();
    $("#start-scan").disabled = true; $("#read-id").disabled = false; $("#stop-scan").disabled = false;
    setText("#scan-status", "Camera ready. Center the ID and press Read ID.");
  } catch (error) { setText("#scan-status", cameraErrorMessage(error)); }
}

function stopCamera() {
  if (gameState.cameraStream) gameState.cameraStream.getTracks().forEach((track) => track.stop());
  gameState.cameraStream = null; $("#camera-preview").srcObject = null; $("#start-scan").disabled = false; $("#read-id").disabled = true; $("#stop-scan").disabled = true;
}

async function readIdCard() {
  if (!gameState.cameraStream || gameState.ocrRunning || !window.Tesseract) return;
  gameState.ocrRunning = true; $("#read-id").disabled = true; setText("#scan-status", "Reading ID card...");
  const video = $("#camera-preview"); const canvas = document.createElement("canvas"); canvas.width = video.videoWidth; canvas.height = video.videoHeight; canvas.getContext("2d").drawImage(video, 0, 0);
  try {
    const result = await Tesseract.recognize(canvas, "eng", {workerPath: "/static/vendor/worker.min.js", corePath: "/static/vendor/tesseract-core.wasm.js", langPath: "/static/vendor/tessdata", logger: (progress) => { if (progress.status === "recognizing text") setText("#scan-status", `Reading ID card... ${Math.round(progress.progress * 100)}%`); }});
    const digits = result.data.text.replace(/\D/g, ""); const student = students.find((item) => digits.includes(item.lrn));
    if (!student) throw new Error("The LRN was not clear. Try again with better lighting.");
    stopCamera(); hide("scan-modal"); gameState.selectedStudent = student; focusStudent(student); await checkIn(student); gameState.attendanceMode = null;
  } catch (error) { setText("#scan-status", error.message || "Could not read this ID."); $("#read-id").disabled = false; } finally { gameState.ocrRunning = false; }
}

function setMoveTarget(event) {
  const bounds = renderer.domElement.getBoundingClientRect();
  pointer.x = ((event.clientX - bounds.left) / bounds.width) * 2 - 1;
  pointer.y = -((event.clientY - bounds.top) / bounds.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const point = new THREE.Vector3();
  if (raycaster.ray.intersectPlane(groundPlane, point)) moveTarget = point;
  const hits = raycaster.intersectObjects(scene.children, true);
  const deskHit = hits.find((hit) => hit.object.userData.kind === "tablet" || hit.object.userData.kind === "scanner");
  if (deskHit && gameState.unlocked) openTablet();
  if (!gameState.unlocked) openPasswordIfNearDoor();
}

function setupGame() {
  if (!window.THREE) { setText("#game-hint", "The 3D engine is still loading. Refresh once if this message remains."); return; }
  const root = $("#game-root");
  renderer = new THREE.WebGLRenderer({antialias: true, alpha: false});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(root.clientWidth, root.clientHeight, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.setAttribute("aria-label", "3D classroom scene");
  root.replaceChildren(renderer.domElement);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(48, root.clientWidth / root.clientHeight, 0.1, 80);
  camera.position.copy(defaultCameraPosition);
  camera.lookAt(defaultLookAt);
  clock = new THREE.Clock();
  buildEnvironment();
  teacher = createBlockCharacter(0x4b76b8, true);
  teacher.position.set(0, 0, 11.5);
  scene.add(teacher);
  gameState.firstPerson = false;
  renderTabletRoster();
  classroomReady = true;
  renderer.domElement.addEventListener("pointerdown", setMoveTarget);
  window.addEventListener("resize", resizeGame);
  animate();
}

function resizeGame() {
  if (!renderer || !camera) return;
  const root = $("#game-root");
  camera.aspect = root.clientWidth / root.clientHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(root.clientWidth, root.clientHeight, false);
}

function animate() {
  requestAnimationFrame(animate);
  if (!classroomReady) return;
  const delta = Math.min(clock.getDelta(), 0.05);
  moveTeacher(delta);
  updateTeacherWalkAnimation(delta);
  updateDoorAndEntry(delta);
  if (!gameState.unlocked && teacher.position.distanceTo(new THREE.Vector3(0, 0, 5.1)) < 2.8) setText("#game-hint", "Press E or tap the door to enter the password.");
  if (selectedObject && selectedObject.userData.raisedAt) {
    const elapsed = (performance.now() - selectedObject.userData.raisedAt) / 1000;
    const handBob = Math.sin(elapsed * 5) * 0.12;
    selectedObject.userData.leftArm.rotation.z = -2.35 - handBob;
    selectedObject.userData.rightArm.rotation.z = 0;
  }
  updateFocus();
  updateThirdPersonCamera();
  updateAttendanceMission();
  renderer.render(scene, camera);
}

$("#password-form").addEventListener("submit", async (event) => { event.preventDefault(); try { await unlockClassroom($("#classroom-password").value); $("#classroom-password").value = ""; } catch (error) { setText("#password-error", error.message); } });
$("#tablet-toggle").addEventListener("click", openTablet);
$("#tablet-close").addEventListener("click", closeTablet);
$("#tablet-scan").addEventListener("click", chooseScan);
$("#tablet-call").addEventListener("click", chooseSurname);
$("#call-method").addEventListener("click", chooseSurname);
$("#call-surname").addEventListener("input", (event) => { $("#tablet-call").disabled = !event.target.value.trim(); });
$("#call-surname").addEventListener("keydown", (event) => { if (event.key === "Enter" && event.target.value.trim()) { event.preventDefault(); chooseSurname(); } });
$("#scan-method").addEventListener("click", chooseScan);
$("#start-scan").addEventListener("click", startCamera); $("#stop-scan").addEventListener("click", stopCamera); $("#read-id").addEventListener("click", readIdCard);
$("#confirm-student").addEventListener("click", async () => { if (!gameState.selectedStudent) return; try { await checkIn(gameState.selectedStudent); } catch (error) { setText("#student-message", error.message); } });
async function resetAttendance() {
  if (!window.confirm("Reset today's attendance?")) return;
  const response = await fetch("/api/attendance/reset", {method: "POST"});
  if (response.ok) clearTabletAttendance();
}
$("#reset-attendance").addEventListener("click", resetAttendance);
$("#tablet-reset").addEventListener("click", resetAttendance);
document.querySelectorAll("[data-close]").forEach((button) => button.addEventListener("click", () => { hide(button.dataset.close); if (button.dataset.close === "scan-modal") stopCamera(); }));
const joystick = $("#joystick");
const joystickKnob = $("#joystick-knob");
let joystickActive = false;
function updateJoystick(event) {
  const bounds = joystick.getBoundingClientRect();
  const centerX = bounds.left + bounds.width / 2;
  const centerY = bounds.top + bounds.height / 2;
  const radius = bounds.width * 0.32;
  const dx = event.clientX - centerX;
  const dy = event.clientY - centerY;
  const length = Math.max(1, Math.hypot(dx, dy));
  const scale = Math.min(1, radius / length);
  const x = dx * scale;
  const y = dy * scale;
  joystickVector.set(x / radius, 0, y / radius);
  joystickKnob.style.transform = `translate(${x}px, ${y}px)`;
}
function stopJoystick() {
  joystickActive = false;
  joystickVector.set(0, 0, 0);
  joystickKnob.style.transform = "translate(0, 0)";
}
joystick.addEventListener("pointerdown", (event) => { event.preventDefault(); joystickActive = true; joystick.setPointerCapture(event.pointerId); updateJoystick(event); });
joystick.addEventListener("pointermove", (event) => { if (joystickActive) updateJoystick(event); });
joystick.addEventListener("pointerup", stopJoystick);
joystick.addEventListener("pointercancel", stopJoystick);
window.addEventListener("keydown", (event) => { keys[event.key] = true; if (event.key.toLowerCase() === "e") openPasswordIfNearDoor(); });
window.addEventListener("keyup", (event) => { keys[event.key] = false; });
updateProgress();
window.addEventListener("load", setupGame);
