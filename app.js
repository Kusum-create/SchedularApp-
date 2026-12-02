import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth, onAuthStateChanged, createUserWithEmailAndPassword,
  signInWithEmailAndPassword, GoogleAuthProvider, signInWithPopup, signOut,
  sendPasswordResetEmail, updateProfile
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore, collection, doc, addDoc, setDoc, updateDoc, deleteDoc,
  onSnapshot, query, where, orderBy, getDocs, getDoc, serverTimestamp, Timestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { getMessaging, getToken, onMessage, isSupported } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging.js";
import { firebaseConfig, vapidKey } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const h = React.createElement;
const root = ReactDOM.createRoot(document.getElementById("task-list-root"));
const scheduleRoot = ReactDOM.createRoot(document.getElementById("schedule-list-root"));
const historyRoot = ReactDOM.createRoot(document.getElementById("history-root"));

let currentUser = null;
let tasks = [];
let logs = [];
let unsubscribeTasks = null;
let unsubscribeLogs = null;
let authMode = "login";
let fiveMinuteReminder = false;
let timerId = null;

// ---- Advanced Scheduler State (Completion Pings, Focus Timer & Filters) ----
let audioCtx = null;
let activeFocusInterval = null;
let activeFocusTaskId = null;
let taskSearchQuery = "";
let taskStatusFilter = "all"; // all | pending | done | missed
let taskPriorityFilter = "all"; // all | high | medium | low
const completionPingedIds = new Set(JSON.parse(sessionStorage.getItem("completionPingedIds") || "[]"));

const $ = (id) => document.getElementById(id);
const localDate = (date = new Date()) => {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
};
const showToast = (message) => {
  $("toast").textContent = message;
  $("toast").classList.add("show");
  setTimeout(() => $("toast").classList.remove("show"), 2600);
};
const taskRef = () => collection(db, "users", currentUser.uid, "tasks");
const logRef = () => collection(db, "users", currentUser.uid, "dailyLogs");
const dateTime = (date, time) => new Date(`${date}T${time}:00`);
const escapeText = (s="") => String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const formatTime = (value) => new Date(value).toLocaleTimeString([], {hour:"numeric",minute:"2-digit"});

// ---- Advanced JavaScript Animations (Web Animations API + requestAnimationFrame) ----
const SchedulerAnimations = {
  staggerList(containerSelector, itemSelector = ".task-item") {
    const container = document.querySelector(containerSelector);
    if (!container) return;
    const items = [...container.querySelectorAll(itemSelector)];
    items.forEach((el, idx) => {
      el.animate(
        [
          { opacity: 0, transform: "translate3d(0, 16px, 0) scale(0.985)" },
          { opacity: 1, transform: "translate3d(0, -2px, 0) scale(1.004)", offset: 0.72 },
          { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" }
        ],
        {
          duration: 380,
          delay: Math.min(idx * 40, 320),
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          fill: "both"
        }
      );
    });
  },

  pulseDueTask(taskId) {
    const el = document.querySelector(`[data-task-id="${taskId}"]`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    return el.animate(
      [
        { transform: "scale(1)", boxShadow: "0 0 0 0 rgba(245, 158, 11, 0.8)" },
        { transform: "scale(1.018)", boxShadow: "0 0 0 12px rgba(245, 158, 11, 0)" },
        { transform: "scale(1)", boxShadow: "0 0 0 0 rgba(99, 102, 241, 0.55)" }
      ],
      { duration: 850, iterations: 3, easing: "ease-out" }
    );
  },

  animateOut(element, done) {
    if (!element) return done?.();
    const hPx = element.offsetHeight;
    const anim = element.animate(
      [
        { opacity: 1, transform: "translateX(0) scale(1)", maxHeight: `${hPx}px` },
        { opacity: 0, transform: "translateX(32px) scale(0.96)", maxHeight: `${hPx}px` },
        { opacity: 0, transform: "translateX(32px) scale(0.96)", maxHeight: "0px", paddingTop: "0px", paddingBottom: "0px", marginBottom: "0px" }
      ],
      { duration: 320, easing: "cubic-bezier(0.4, 0, 0.2, 1)", fill: "forwards" }
    );
    anim.onfinish = () => done?.();
  },

  smoothNumber(el, nextVal, suffix = "", duration = 450) {
    if (!el) return;
    const fromVal = Number(el.dataset.animVal ?? 0);
    if (fromVal === nextVal) {
      el.textContent = `${nextVal}${suffix}`;
      return;
    }
    const start = performance.now();
    const tick = (now) => {
      const p = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - p, 3);
      const current = Math.round(fromVal + (nextVal - fromVal) * eased);
      el.textContent = `${current}${suffix}`;
      if (p < 1) {
        requestAnimationFrame(tick);
      } else {
        el.dataset.animVal = String(nextVal);
        el.textContent = `${nextVal}${suffix}`;
      }
    };
    requestAnimationFrame(tick);
  },

  enableSpringTilt() {
    if (window.matchMedia("(pointer: coarse)").matches) return;
    document.addEventListener("pointermove", (e) => {
      const card = e.target.closest(".task-item, .stat-card, .suggestion");
      if (!card) return;
      const r = card.getBoundingClientRect();
      const dx = (e.clientX - r.left) / r.width - 0.5;
      const dy = (e.clientY - r.top) / r.height - 0.5;
      card.style.transform = `perspective(750px) rotateX(${(-dy * 4.5).toFixed(2)}deg) rotateY(${(dx * 4.5).toFixed(2)}deg) translateY(-1px)`;
      card.style.transition = "transform 70ms ease-out";
    });
    document.addEventListener("pointerout", (e) => {
      const card = e.target.closest(".task-item, .stat-card, .suggestion");
      if (card) {
        card.style.transform = "";
        card.style.transition = "transform 240ms cubic-bezier(0.22, 1, 0.36, 1)";
      }
    });
  }
};
SchedulerAnimations.enableSpringTilt();

// ---- Completion-Time Ping & Reminder Sound ----
function playReminderPing(mode = "completion") {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === "suspended") audioCtx.resume();

    const now = audioCtx.currentTime;
    const freqs = mode === "completion" ? [783.99, 1046.5, 1318.5] : [659.25, 880];
    freqs.forEach((f, i) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(f, now + i * 0.13);
      gain.gain.setValueAtTime(0.0001, now + i * 0.13);
      gain.gain.exponentialRampToValueAtTime(0.11, now + i * 0.13 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.13 + 0.32);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + i * 0.13);
      osc.stop(now + i * 0.13 + 0.34);
    });
  } catch (_) {}
}

function ensurePingContainer() {
  let box = document.getElementById("completion-ping-stack");
  if (!box) {
    box = document.createElement("div");
    box.id = "completion-ping-stack";
    box.style.cssText = `
      position: fixed; right: 20px; bottom: 20px; z-index: 9999;
      display: flex; flex-direction: column; gap: 10px; max-width: 360px; width: calc(100vw - 40px);
    `;
    document.body.appendChild(box);
  }
  return box;
}

function showCompletionPingBanner(task, label = "Time to complete task!") {
  playReminderPing("completion");
  SchedulerAnimations.pulseDueTask(task.id);

  const stack = ensurePingContainer();
  const existing = stack.querySelector(`[data-ping-id="${task.id}"]`);
  if (existing) existing.remove();

  const card = document.createElement("div");
  card.dataset.pingId = task.id;
  card.style.cssText = `
    background: #111827; color: #f9fafb; border: 1px solid rgba(245, 158, 11, 0.65);
    border-left: 5px solid #f59e0b; border-radius: 12px; padding: 14px 16px;
    box-shadow: 0 16px 36px rgba(0, 0, 0, 0.38); font-family: inherit;
  `;
  card.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
      <span style="font-size:12px;font-weight:700;letter-spacing:0.04em;color:#fbbf24;">🔔 ${escapeText(label)}</span>
      <button type="button" data-ping-action="close" style="background:none;border:none;color:#9ca3af;cursor:pointer;font-size:16px;line-height:1;">×</button>
    </div>
    <div style="font-size:15px;font-weight:600;margin-bottom:4px;">${escapeText(task.title)}</div>
    <div style="font-size:12px;color:#d1d5db;margin-bottom:10px;">Scheduled window reached (${escapeText(task.time || "")} · ${Number(task.duration) || 60} min)</div>
    <div style="display:flex;gap:8px;">
      <button type="button" data-ping-action="done" style="flex:1;padding:7px 10px;border-radius:8px;border:none;background:#10b981;color:#06281e;font-weight:600;cursor:pointer;">Mark Done</button>
      <button type="button" data-ping-action="snooze" style="flex:1;padding:7px 10px;border-radius:8px;border:1px solid #374151;background:#1f2937;color:#f3f4f6;font-weight:600;cursor:pointer;">+5m Snooze</button>
    </div>
  `;
  stack.appendChild(card);

  card.animate(
    [
      { opacity: 0, transform: "translate3d(28px, 14px, 0) scale(0.95)" },
      { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" }
    ],
    { duration: 320, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "both" }
  );

  const dismiss = () => {
    const out = card.animate(
      [
        { opacity: 1, transform: "translate3d(0, 0, 0)" },
        { opacity: 0, transform: "translate3d(24px, 0, 0)" }
      ],
      { duration: 200, easing: "ease-in", fill: "forwards" }
    );
    out.onfinish = () => card.remove();
  };

  card.querySelector('[data-ping-action="close"]').addEventListener("click", dismiss);
  card.querySelector('[data-ping-action="done"]').addEventListener("click", async () => {
    await changeStatus(task.id, "done");
    dismiss();
  });
  card.querySelector('[data-ping-action="snooze"]').addEventListener("click", async () => {
    await snoozeTask(task.id, 5);
    dismiss();
  });
}

// ---- Filter Bar & Focus Timer Widget ----
function ensureSchedulerExtras() {
  const todayPage = $("page-today");
  if (todayPage && !$("task-filter-bar")) {
    const bar = document.createElement("div");
    bar.id = "task-filter-bar";
    bar.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:10px 0 14px;";
    bar.innerHTML = `
      <input id="task-search-input" type="search" placeholder="Filter tasks..." aria-label="Filter tasks" style="flex:1;min-width:160px;padding:7px 10px;border-radius:8px;border:1px solid var(--border,#cbd5e1);background:transparent;color:inherit;" />
      <select id="task-status-filter" aria-label="Filter by status" style="padding:7px 10px;border-radius:8px;border:1px solid var(--border,#cbd5e1);background:var(--surface,#1e293b);color:inherit;">
        <option value="all">All statuses</option>
        <option value="pending">Pending</option>
        <option value="done">Done</option>
        <option value="missed">Missed</option>
      </select>
      <select id="task-priority-filter" aria-label="Filter by priority" style="padding:7px 10px;border-radius:8px;border:1px solid var(--border,#cbd5e1);background:var(--surface,#1e293b);color:inherit;">
        <option value="all">All priorities</option>
        <option value="high">High</option>
        <option value="medium">Medium</option>
        <option value="low">Low</option>
      </select>
    `;
    const listRoot = $("task-list-root");
    if (listRoot?.parentNode) {
      listRoot.parentNode.insertBefore(bar, listRoot);
      $("task-search-input").addEventListener("input", (e) => {
        taskSearchQuery = e.target.value.trim().toLowerCase();
        renderTasks();
      });
      $("task-status-filter").addEventListener("change", (e) => {
        taskStatusFilter = e.target.value;
        renderTasks();
      });
      $("task-priority-filter").addEventListener("change", (e) => {
        taskPriorityFilter = e.target.value;
        renderTasks();
      });
    }
  }

  const workspace = $("workspace");
  if (workspace && !$("focus-timer-banner")) {
    const banner = document.createElement("div");
    banner.id = "focus-timer-banner";
    banner.className = "hidden";
    banner.style.cssText = `
      position:sticky;top:8px;z-index:50;display:flex;align-items:center;justify-content:space-between;
      gap:12px;padding:10px 14px;margin-bottom:12px;border-radius:10px;
      background:rgba(99,102,241,0.14);border:1px solid rgba(99,102,241,0.45);
    `;
    banner.innerHTML = `
      <div><strong id="focus-task-title">Focus session</strong> · <span id="focus-countdown" style="font-variant-numeric:tabular-nums;font-weight:700;">25:00</span></div>
      <div style="display:flex;gap:8px;">
        <button type="button" id="focus-complete-btn" class="text-btn">Complete Task</button>
        <button type="button" id="focus-stop-btn" class="text-btn">Stop</button>
      </div>
    `;
    workspace.prepend(banner);
    $("focus-complete-btn").addEventListener("click", async () => {
      if (activeFocusTaskId) await changeStatus(activeFocusTaskId, "done");
      stopFocusTimer();
    });
    $("focus-stop-btn").addEventListener("click", stopFocusTimer);
  }
}

function startFocusTimer(task) {
  stopFocusTimer();
  activeFocusTaskId = task.id;
  const mins = Math.max(1, Number(task.duration) || 25);
  let remainingSec = mins * 60;
  ensureSchedulerExtras();
  const banner = $("focus-timer-banner");
  banner.classList.remove("hidden");
  $("focus-task-title").textContent = `Focusing: ${task.title}`;

  const renderClock = () => {
    const m = String(Math.floor(remainingSec / 60)).padStart(2, "0");
    const s = String(remainingSec % 60).padStart(2, "0");
    $("focus-countdown").textContent = `${m}:${s}`;
  };
  renderClock();
  showToast(`Focus timer started (${mins} min)`);

  activeFocusInterval = setInterval(() => {
    remainingSec -= 1;
    renderClock();
    if (remainingSec <= 0) {
      stopFocusTimer();
      showCompletionPingBanner(task, "Focus block complete — time to wrap up!");
      if ("Notification" in window && Notification.permission === "granted") {
        new Notification("Focus time complete", { body: `Time to finish: ${task.title}` });
      }
    }
  }, 1000);
}

function stopFocusTimer() {
  if (activeFocusInterval) {
    clearInterval(activeFocusInterval);
    activeFocusInterval = null;
  }
  activeFocusTaskId = null;
  const banner = $("focus-timer-banner");
  if (banner) banner.classList.add("hidden");
}

async function snoozeTask(id, minutes = 5) {
  if (!currentUser) return;
  const task = tasks.find(t => t.id === id);
  if (!task) return;
  const base = task.endAt?.toDate ? new Date(Math.max(Date.now(), task.endAt.toDate().getTime())) : new Date(Date.now());
  const nextStart = new Date(base.getTime() + minutes * 60000);
  const duration = Math.max(5, Math.min(1440, Number(task.duration) || 60));
  const nextEnd = new Date(nextStart.getTime() + duration * 60000);
  const nextDate = localDate(nextStart);
  const nextTime = `${String(nextStart.getHours()).padStart(2,"0")}:${String(nextStart.getMinutes()).padStart(2,"0")}`;

  try {
    await updateDoc(doc(taskRef(), id), {
      date: nextDate,
      time: nextTime,
      status: "pending",
      startAt: Timestamp.fromDate(nextStart),
      endAt: Timestamp.fromDate(nextEnd),
      updatedAt: serverTimestamp()
    });
    completionPingedIds.delete(id);
    sessionStorage.setItem("completionPingedIds", JSON.stringify([...completionPingedIds]));
    sessionStorage.removeItem(`reminded-${currentUser.uid}-${id}-due`);
    sessionStorage.removeItem(`reminded-${currentUser.uid}-${id}-early`);
    showToast(`Snoozed +${minutes} min`);
  } catch (error) {
    showToast(error.message);
  }
}

function setPage(page) {
  document.querySelectorAll(".nav-tab").forEach(b => b.classList.toggle("active", b.dataset.page === page));
  document.querySelectorAll(".page").forEach(p => p.classList.add("hidden"));
  $(`page-${page}`).classList.remove("hidden");
  if (page === "history") renderHistory();
  if (page === "schedule") renderSchedule();
  if (page === "today") renderTasks();
}

function showWorkspace(user) {
  $("auth-view").classList.add("hidden");
  $("workspace").classList.remove("hidden");
  $("logout-btn").classList.remove("hidden");
  $("user-label").textContent = user.email || user.displayName || "Signed in";
  $("greeting").textContent = `Hello, ${(user.displayName || user.email || "there").split("@")[0]}`;
  $("date-chip").textContent = new Date().toLocaleDateString(undefined,{weekday:"short",month:"short",day:"numeric",year:"numeric"});
  $("timezone-label").textContent = Intl.DateTimeFormat().resolvedOptions().timeZone;
  ensureSchedulerExtras();
}

function showAuth() {
  stopFocusTimer();
  $("workspace").classList.add("hidden");
  $("auth-view").classList.remove("hidden");
  $("logout-btn").classList.add("hidden");
  $("user-label").textContent = "";
  if (unsubscribeTasks) unsubscribeTasks();
  if (unsubscribeLogs) unsubscribeLogs();
  if (timerId) clearInterval(timerId);
  tasks = []; logs = [];
}

function openTaskDialog(task = null) {
  $("task-form").reset();
  $("task-id").value = task?.id || "";
  $("task-dialog-title").textContent = task ? "Edit task" : "Add a task";
  $("task-title").value = task?.title || "";
  $("task-description").value = task?.description || "";
  $("task-date").value = task?.date || localDate();
  $("task-time").value = task?.time || "09:00";
  $("task-duration").value = task?.duration || 60;
  $("task-priority").value = task?.priority || "medium";
  $("task-category").value = task?.category || "";
  $("task-repeat").value = task?.repeat || "none";
  $("task-form-error").textContent = "";
  $("task-dialog").showModal();
}
function closeTaskDialog(){ $("task-dialog").close(); }

async function saveTask(event) {
  event.preventDefault();
  if (!currentUser) return;
  const id = $("task-id").value;
  const title = $("task-title").value.trim();
  const date = $("task-date").value;
  const time = $("task-time").value;
  const duration = Number($("task-duration").value);
  if (!title || !date || !time || !Number.isFinite(duration) || duration < 5 || duration > 1440) {
    $("task-form-error").textContent = "Enter a title, date, time, and duration between 5 and 1440 minutes.";
    return;
  }
  const start = dateTime(date,time);
  const end = new Date(start.getTime() + duration*60000);
  const previous = tasks.find(t => t.id === id);
  const data = {
    title, description:$("task-description").value.trim(), date, time, duration,
    priority:$("task-priority").value, category:$("task-category").value.trim(),
    repeat:$("task-repeat").value, status: previous?.status || "pending",
    startAt: Timestamp.fromDate(start), endAt: Timestamp.fromDate(end),
    updatedAt: serverTimestamp(), createdAt: previous?.createdAt || serverTimestamp()
  };
  try {
    if (id) {
      await updateDoc(doc(taskRef(), id), data);
      completionPingedIds.delete(id);
      sessionStorage.setItem("completionPingedIds", JSON.stringify([...completionPingedIds]));
    } else {
      await addDoc(taskRef(), data);
    }
    closeTaskDialog();
    showToast(id ? "Task updated" : "Task added");
  } catch (error) {
    $("task-form-error").textContent = error.message;
  }
}

async function changeStatus(id, status) {
  try {
    await updateDoc(doc(taskRef(), id), {status, completedAt: status === "done" ? serverTimestamp() : null, updatedAt:serverTimestamp()});
    if (status === "done" && activeFocusTaskId === id) stopFocusTimer();
    showToast(status === "done" ? "Marked as done" : "Task updated");
    await refreshDailyLog(localDate());
  } catch (error) { showToast(error.message); }
}

async function removeTask(id) {
  if (!confirm("Delete this task?")) return;
  const el = document.querySelector(`[data-task-id="${id}"]`);
  const executeDelete = async () => {
    try { await deleteDoc(doc(taskRef(),id)); showToast("Task deleted"); }
    catch(error){showToast(error.message);}
  };
  if (el) SchedulerAnimations.animateOut(el, executeDelete);
  else await executeDelete();
}

function TaskList({items, compact=false}) {
  if (!items.length) return h("div",{className:"empty-state"},"No tasks here yet. Add a task to get started.");
  return h("div",null,items.map(task => h("div",{className:"task-item","data-task-id":task.id,key:task.id},
    h("input",{className:"task-check",type:"checkbox",checked:task.status==="done",disabled:task.status==="missed",onChange:e=>changeStatus(task.id,e.target.checked?"done":"pending"),"aria-label":"Mark task complete"}),
    h("div",{className:"task-main"},
      h("div",{className:"task-title",style:{textDecoration:task.status==="done"?"line-through":"none",opacity:task.status==="done"?.65:1}},task.title),
      h("div",{className:"task-meta"},`${task.time || ""} · ${task.duration || 0} min · ${task.category || "General"} `),
      h("div",{className:"task-meta"},h("span",{className:`priority priority-${task.priority||"medium"}`},task.priority||"medium")," ",h("span",{className:`status-pill status-${task.status}`},task.status))
    ),
    h("div",{className:"task-actions"},
      task.status === "pending" ? h("button",{className:"text-btn",onClick:()=>startFocusTimer(task)},"Focus") : null,
      task.status === "pending" ? h("button",{className:"text-btn",onClick:()=>snoozeTask(task.id,5)},"+5m") : null,
      h("button",{className:"text-btn",onClick:()=>openTaskDialog(task)},"Edit"),
      h("button",{className:"text-btn",onClick:()=>removeTask(task.id)},"Delete")
    )
  )));
}

function renderTasks() {
  ensureSchedulerExtras();
  const today = localDate();
  const todaysAll = tasks.filter(t=>t.date===today).sort((a,b)=>(a.time||"").localeCompare(b.time||""));
  const filtered = todaysAll.filter(t => {
    if (taskStatusFilter !== "all" && t.status !== taskStatusFilter) return false;
    if (taskPriorityFilter !== "all" && (t.priority || "medium") !== taskPriorityFilter) return false;
    if (taskSearchQuery) {
      const hay = `${t.title || ""} ${t.description || ""} ${t.category || ""}`.toLowerCase();
      if (!hay.includes(taskSearchQuery)) return false;
    }
    return true;
  });
  root.render(h(TaskList,{items:filtered}));
  requestAnimationFrame(() => SchedulerAnimations.staggerList("#task-list-root"));
  updateStats(todaysAll);
  renderSchedule();
}

function updateStats(list) {
  const total=list.length, done=list.filter(t=>t.status==="done").length, missed=list.filter(t=>t.status==="missed").length;
  const remaining = Math.max(0,total-done-missed);
  const percent=total?Math.round(done/total*100):0;
  SchedulerAnimations.smoothNumber($("stat-total"), total);
  SchedulerAnimations.smoothNumber($("stat-done"), done);
  SchedulerAnimations.smoothNumber($("stat-remaining"), remaining);
  SchedulerAnimations.smoothNumber($("stat-percent"), percent, "%");
  $("ring-percent").textContent=`${percent}%`;
  $("progress-ring").style.setProperty("--progress",`${percent}%`);
  $("streak-value").textContent=`${calculateStreak()} days`;
}

function renderSchedule() {
  const date=$("schedule-date").value || localDate();
  const items=tasks.filter(t=>t.date===date).sort((a,b)=>(a.time||"").localeCompare(b.time||""));
  scheduleRoot.render(h(TaskList,{items}));
  requestAnimationFrame(() => SchedulerAnimations.staggerList("#schedule-list-root"));
}

async function refreshDailyLog(date) {
  if (!currentUser) return;
  const dayTasks=tasks.filter(t=>t.date===date);
  const total=dayTasks.length, completed=dayTasks.filter(t=>t.status==="done").length, missed=dayTasks.filter(t=>t.status==="missed").length;
  const results=dayTasks.map(t=>({taskId:t.id,title:t.title,status:t.status}));
  try {
    await setDoc(doc(logRef(),date),{
      date,totalTasks:total,completedCount:completed,missedCount:missed,
      completionPercentage:total?Math.round(completed/total*100):0,
      taskResults:results,updatedAt:serverTimestamp()
    },{merge:true});
  } catch(e){console.warn("Daily log update failed",e);}
}

async function markExpiredTasks() {
  if (!currentUser) return;
  const now=Date.now();
  const expired=tasks.filter(t=>t.status==="pending" && t.endAt?.toDate && t.endAt.toDate().getTime()<now);
  for (const task of expired) {
    try { await updateDoc(doc(taskRef(),task.id),{status:"missed",updatedAt:serverTimestamp()}); }
    catch(e){console.warn(e);}
  }
  await refreshDailyLog(localDate());
}

function calculateStreak() {
  const map=new Map(logs.map(l=>[l.date,l]));
  let day=new Date(); let streak=0;
  if (!map.has(localDate(day))) day.setDate(day.getDate()-1);
  for(let i=0;i<366;i++){
    const record=map.get(localDate(day));
    if(!record || record.totalTasks===0 || record.completionPercentage<80) break;
    streak++; day.setDate(day.getDate()-1);
  }
  return streak;
}

function renderHistory() {
  const ordered=[...logs].sort((a,b)=>b.date.localeCompare(a.date));
  historyRoot.render(ordered.length ? h("div",null,ordered.map(l=>h("div",{className:"history-day",key:l.date},
    h("span",null,h("i",{className:`day-indicator ${l.completionPercentage>=80?"day-good":"day-bad"}`}),new Date(`${l.date}T12:00:00`).toLocaleDateString(undefined,{weekday:"short",month:"short",day:"numeric"})),
    h("strong",null,`${l.completionPercentage||0}% · ${l.completedCount||0}/${l.totalTasks||0}`)
  ))) : h("div",{className:"empty-state"},"Your daily history will appear here."));
  const last7=[];
  for(let i=6;i>=0;i--){const d=new Date();d.setDate(d.getDate()-i);const key=localDate(d);last7.push({key,label:d.toLocaleDateString(undefined,{weekday:"short"}),value:logs.find(l=>l.date===key)?.completionPercentage||0});}
  $("weekly-chart").innerHTML=last7.map(d=>`<div class="chart-column"><div class="chart-bar-wrap"><div class="chart-bar" style="height:${d.value}%"></div></div><span class="chart-label">${d.label}</span></div>`).join("");
  $("streak-value").textContent=`${calculateStreak()} days`;
}

function subscribeData() {
  const q=query(taskRef(),orderBy("date","asc"));
  unsubscribeTasks=onSnapshot(q,snap=>{
    tasks=snap.docs.map(d=>({id:d.id,...d.data()}));
    renderTasks();
    checkLocalReminders();
    markExpiredTasks();
  },e=>showToast(`Task loading error: ${e.message}`));
  unsubscribeLogs=onSnapshot(query(logRef(),orderBy("date","desc")),snap=>{
    logs=snap.docs.map(d=>d.data()); renderHistory(); updateStats(tasks.filter(t=>t.date===localDate()));
  },e=>console.warn(e));
  timerId=setInterval(checkLocalReminders,15000);
}

async function checkLocalReminders() {
  if (!currentUser) return;
  const now=Date.now();
  for(const task of tasks){
    if(task.status!=="pending") continue;

    // 1. Start / 5-minute early reminder
    if(task.startAt?.toDate){
      const start=task.startAt.toDate().getTime();
      const dueNow=now>=start && now<start+60000;
      const early=fiveMinuteReminder && now>=start-5*60000 && now<start-4*60000;
      const key=`reminded-${currentUser.uid}-${task.id}-${early?"early":"due"}`;
      if((dueNow||early) && !sessionStorage.getItem(key)){
        playReminderPing("start");
        if("Notification" in window && Notification.permission==="granted"){
          new Notification(early?"Task starting in 5 minutes":"Task starting now",{body:task.title,icon:""});
        }
        if (dueNow) showCompletionPingBanner(task, "Task starting now!");
        sessionStorage.setItem(key,"1");
      }
    }

    // 2. Completion-time ping when task end time / completion time arrives
    const endMs = task.endAt?.toDate
      ? task.endAt.toDate().getTime()
      : (task.startAt?.toDate ? task.startAt.toDate().getTime() + (Number(task.duration) || 60) * 60000 : NaN);

    if (Number.isFinite(endMs) && now >= endMs && now < endMs + 2 * 60000) {
      if (!completionPingedIds.has(task.id)) {
        completionPingedIds.add(task.id);
        sessionStorage.setItem("completionPingedIds", JSON.stringify([...completionPingedIds]));
        showCompletionPingBanner(task, "Time to complete task!");
        if("Notification" in window && Notification.permission==="granted"){
          new Notification("Time to complete task", { body: `${task.title} — scheduled time reached.` });
        }
      }
    }
  }
}

async function enablePushNotifications() {
  if(!("Notification" in window)){showToast("Notifications are not supported in this browser.");return;}
  const permission=await Notification.requestPermission();
  if(permission!=="granted"){showToast("Notification permission was not granted.");return;}
  $("settings-status").textContent="Browser notifications enabled.";
  try{
    if(!("serviceWorker" in navigator)){showToast("Service workers are not supported.");return;}
    const registration=await navigator.serviceWorker.register("./firebase-messaging-sw.js");
    const supported=await isSupported();
    if(!supported){showToast("FCM is not supported in this browser. In-app reminders remain available.");return;}
    const messaging=getMessaging(app);
    if(!vapidKey || vapidKey.includes("YOUR_")){showToast("Add your VAPID key in firebase-config.js to enable push.");return;}
    const token=await getToken(messaging,{vapidKey,serviceWorkerRegistration:registration});
    if(token){
      await setDoc(doc(db,"users",currentUser.uid,"fcmTokens",token),{token,createdAt:serverTimestamp(),userAgent:navigator.userAgent});
      showToast("Push notifications enabled");
    }
    onMessage(messaging,payload=>{
      playReminderPing("completion");
      showToast(payload.notification?.title||"You have a reminder");
    });
  }catch(error){console.error(error);showToast(`Push setup failed: ${error.message}`);}
}

// ---- Free AI via Google Gemini ----
const DEFAULT_GEMINI_MODEL = "gemini-flash-latest";
const getGeminiKey = () => (localStorage.getItem("geminiApiKey") || "").trim();
const getGeminiModel = () => (localStorage.getItem("geminiModel") || DEFAULT_GEMINI_MODEL).trim();

async function askGemini(prompt, existingTasks, timezone, today) {
  const key = getGeminiKey();
  if (!key) throw Object.assign(new Error("Add your free Gemini API key in Settings first."), { code: "no-key" });
  const system = `You are a practical personal scheduling assistant. Convert the user's plan into JSON exactly shaped as {"tasks":[{"title":"","description":"","date":"YYYY-MM-DD","time":"HH:mm","duration":60,"priority":"medium","category":"General"}]}. Use timezone ${timezone}; today is ${today}. Resolve relative dates. Suggest realistic times between 07:00 and 21:00. Avoid overlaps with existing tasks. Preserve explicit appointment times. Return at most 12 useful tasks. Do not add explanations outside the JSON.`;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(getGeminiModel())}:generateContent`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: `Existing tasks: ${JSON.stringify(existingTasks.slice(0, 80))}

Plan: ${prompt}` }] }],
      generationConfig: { temperature: 0.2, responseMimeType: "application/json" }
    })
  });
  if (!res.ok) {
    let detail = ""; try { detail = (await res.json())?.error?.message || ""; } catch (_) {}
    const err = new Error(detail || `Gemini request failed (${res.status}).`);
    err.status = res.status; throw err;
  }
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("") || "";
  if (!text) throw new Error("The AI returned an empty response. Try rephrasing your plan.");
  const parsed = JSON.parse(text.replace(/```json|```/g, "").trim());
  return (Array.isArray(parsed.tasks) ? parsed.tasks : []).slice(0, 12).map(t => ({
    title: String(t.title || "Untitled task").slice(0, 100),
    description: String(t.description || "").slice(0, 500),
    date: /^\d{4}-\d{2}-\d{2}$/.test(t.date) ? t.date : today,
    time: /^([01]\d|2[0-3]):[0-5]\d$/.test(t.time) ? t.time : "09:00",
    duration: Math.max(5, Math.min(1440, Number(t.duration) || 60)),
    priority: ["low", "medium", "high"].includes(t.priority) ? t.priority : "medium",
    category: String(t.category || "General").slice(0, 40)
  }));
}

async function generateAISuggestions() {
  const prompt=$("ai-prompt").value.trim();
  if(!prompt){$("ai-status").textContent="Enter what you need to do first.";return;}
  if(!getGeminiKey()){$("ai-status").textContent="Add your free Gemini API key in Settings first (see README).";return;}
  $("ai-generate").disabled=true; $("ai-status").textContent="Creating your plan…"; $("ai-results").innerHTML="";
  try{
    const suggestions=await askGemini(prompt,
      tasks.filter(t=>t.status!=="missed").map(t=>({title:t.title,date:t.date,time:t.time,duration:t.duration})),
      Intl.DateTimeFormat().resolvedOptions().timeZone, localDate());
    if(!suggestions.length){$("ai-status").textContent="No tasks were returned. Try a more specific prompt.";return;}
    $("ai-status").textContent="Review your suggestions. Nothing is saved until you accept.";
    $("ai-results").innerHTML=suggestions.map((t,i)=>`<article class="suggestion" data-index="${i}">
      <div class="suggestion-head"><strong>${escapeText(t.title)}</strong><span class="priority priority-${escapeText(t.priority||"medium")}">${escapeText(t.priority||"medium")}</span></div>
      <p class="muted small">${escapeText(t.date)} · ${escapeText(t.time)} · ${Number(t.duration)||60} min</p>
      <p class="small">${escapeText(t.description||"")}</p>
      <button class="button button-primary accept-suggestion" data-index="${i}">Accept task</button>
    </article>`).join("");
    requestAnimationFrame(() => SchedulerAnimations.staggerList("#ai-results", ".suggestion"));
    window.pendingAISuggestions=suggestions;
    document.querySelectorAll(".accept-suggestion").forEach(btn=>btn.addEventListener("click",()=>acceptAISuggestion(Number(btn.dataset.index))));
  }catch(error){
    console.error("AI suggestion request failed:", error);
    let message = error.message || "The AI service could not create suggestions.";
    if (error.status === 400 && /api key/i.test(message)) message = "Gemini rejected the API key. Re-copy it from Google AI Studio and save it in Settings.";
    else if (error.status === 403) message = "Gemini denied access. Check the API key and that the Generative Language API is allowed for it.";
    else if (error.status === 404) message = `Model "${getGeminiModel()}" was not found. Change the model name in Settings (see Google AI Studio for current names).`;
    else if (error.status === 429) message = "Free Gemini limit reached. Wait a minute (or until tomorrow) and try again.";
    else if (error instanceof SyntaxError) message = "The AI returned an unreadable response. Please try a more specific prompt.";
    $("ai-status").textContent = message;
  }
  finally{$("ai-generate").disabled=false;}
}

async function acceptAISuggestion(index){
  const t=window.pendingAISuggestions?.[index]; if(!t)return;
  const start=dateTime(t.date,t.time); const duration=Math.max(5,Math.min(1440,Number(t.duration)||60));
  try{
    await addDoc(taskRef(),{title:t.title,description:t.description||"",date:t.date,time:t.time,duration,
      priority:["low","medium","high"].includes(t.priority)?t.priority:"medium",category:t.category||"General",repeat:"none",status:"pending",
      startAt:Timestamp.fromDate(start),endAt:Timestamp.fromDate(new Date(start.getTime()+duration*60000)),createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
    showToast("AI task added to your schedule");
    const card=document.querySelector(`.suggestion[data-index="${index}"]`);
    if(card) SchedulerAnimations.animateOut(card, () => card.remove());
  }catch(e){showToast(e.message);}
}

function setAuthMode(mode){
  authMode=mode;
  document.querySelectorAll(".auth-tab").forEach(b=>b.classList.toggle("active",b.dataset.authMode===mode));
  const signingUp=mode==="signup";
  $("auth-title").textContent=signingUp?"Create your account":"Welcome back";
  $("auth-subtitle").textContent=signingUp?"Start building a day that works for you.":"Log in to continue your day.";
  $("auth-submit").textContent=signingUp?"Create account":"Log in";
  $("name-field").classList.toggle("hidden",!signingUp);
  $("confirm-field").classList.toggle("hidden",!signingUp);
  $("auth-confirm").required=signingUp;
  $("forgot-password").classList.toggle("hidden",signingUp);
  $("auth-password").autocomplete=signingUp?"new-password":"current-password";
  $("auth-error").textContent="";
}
document.querySelectorAll("[data-auth-mode]").forEach(btn=>btn.addEventListener("click",()=>setAuthMode(btn.dataset.authMode)));
$("password-toggle").addEventListener("click",()=>{
  const field=$("auth-password"); const visible=field.type==="text";
  field.type=visible?"password":"text"; $("password-toggle").textContent=visible?"Show":"Hide";
  $("password-toggle").setAttribute("aria-label",visible?"Show password":"Hide password");
});
$("auth-form").addEventListener("submit",async e=>{
  e.preventDefault(); $("auth-error").textContent="";
  const email=$("auth-email").value.trim(),password=$("auth-password").value;
  try{
    if(authMode==="signup"){
      const confirm=$("auth-confirm").value;
      if(password!==confirm){$("auth-error").textContent="Your passwords do not match.";return;}
      if(password.length<6){$("auth-error").textContent="Use a password with at least 6 characters.";return;}
      const credential=await createUserWithEmailAndPassword(auth,email,password);
      const displayName=$("auth-name").value.trim();
      if(displayName) await updateProfile(credential.user,{displayName});
    } else {
      await signInWithEmailAndPassword(auth,email,password);
    }
  }catch(error){
    const messages={"auth/email-already-in-use":"An account with this email already exists.","auth/invalid-email":"Enter a valid email address.","auth/weak-password":"Choose a stronger password (at least 6 characters).","auth/invalid-credential":"Email or password is incorrect.","auth/user-not-found":"No account was found with this email.","auth/wrong-password":"The password is incorrect.","auth/too-many-requests":"Too many attempts. Please wait and try again."};
    $("auth-error").textContent=messages[error.code]||error.message;
  }
});
$("forgot-password").addEventListener("click",async()=>{
  const email=$("auth-email").value.trim();
  if(!email){$("auth-error").textContent="Enter your email address first, then choose Forgot password.";return;}
  try{await sendPasswordResetEmail(auth,email);$("auth-error").textContent="Password reset email sent. Check your inbox.";}
  catch(error){$("auth-error").textContent=error.message;}
});
$("google-btn").addEventListener("click",async()=>{
  try{await signInWithPopup(auth,new GoogleAuthProvider());}
  catch(e){$("auth-error").textContent=e.code==="auth/unauthorized-domain"?"This website address is not authorized. Add its domain in Firebase Authentication settings.":e.message;}
});
$("logout-btn").addEventListener("click",()=>signOut(auth));
$("task-form").addEventListener("submit",saveTask);
$("close-task-dialog").addEventListener("click",closeTaskDialog);
$("cancel-task").addEventListener("click",closeTaskDialog);
$("add-task-shortcut").addEventListener("click",()=>openTaskDialog());
$("schedule-date").value=localDate();
$("schedule-date").addEventListener("change",renderSchedule);
document.querySelectorAll(".nav-tab").forEach(b=>b.addEventListener("click",()=>setPage(b.dataset.page)));
$("notification-enable").addEventListener("click",enablePushNotifications);
$("five-minute-toggle").addEventListener("change",e=>{fiveMinuteReminder=e.target.checked;localStorage.setItem("fiveMinuteReminder",String(fiveMinuteReminder));});
$("ai-generate").addEventListener("click",generateAISuggestions);
$("theme-toggle").addEventListener("click",()=>{
  document.body.classList.toggle("dark");
  localStorage.setItem("theme",document.body.classList.contains("dark")?"dark":"light");
});
if(localStorage.getItem("theme")==="dark")document.body.classList.add("dark");
fiveMinuteReminder=localStorage.getItem("fiveMinuteReminder")==="true";
$("five-minute-toggle").checked=fiveMinuteReminder;

// Gemini settings
$("gemini-key").value=getGeminiKey();
$("gemini-model").value=getGeminiModel();
$("gemini-save").addEventListener("click",()=>{
  localStorage.setItem("geminiApiKey",$("gemini-key").value.trim());
  localStorage.setItem("geminiModel",$("gemini-model").value.trim()||DEFAULT_GEMINI_MODEL);
  showToast("AI settings saved in this browser");
});

onAuthStateChanged(auth, user=>{
  currentUser=user;
  if(user){showWorkspace(user);subscribeData();setPage("today");}
  else showAuth();
});
