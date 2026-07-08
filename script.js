/* ============================================================
   JEEkit – script.js
   Modular study dashboard logic (Enhanced Architecture & Exam System)
   ============================================================ */

'use strict';

// ============================================================
// STATE & CACHE
// ============================================================
let userData = {};
let subjects = [];
let sessionLog = [];
let studyData = {}; // { 'YYYY-MM-DD': totalSeconds }
let reminders = {}; // { 'YYYY-MM-DD': ['reminder1', ...] }

// Timer state
let timerMode = 'stopwatch';
let timerRunning = false;
let timerSeconds = 0;
let timerInterval = null;
let countdownTotal = 0;
let timerStartTimestamp = null; // For persistence

// Pomodoro state
let pomodoroPhase = 'focus'; // 'focus' | 'break' | 'longbreak'
let pomodoroSession = 1;
const POMO_FOCUS = 25 * 60;
const POMO_BREAK = 5 * 60;
const POMO_LONG = 15 * 60;

// Calendar state
let calYear = new Date().getFullYear();
let calMonth = new Date().getMonth();
let selectedDate = null;

// Calculator state
let calcExpression = '';
let calcHistory = [];

// PYQ & Exam State
let pyqData = null;
let filteredQuestions = [];
const examState = {
  isActive: false,
  mode: null, // 'chapter', 'mixed', 'mock'
  currentQuestion: 1, // 1-indexed
  totalQuestions: 0,
  answers: {}, // { global_id: selectedOption/text }
  questionStatus: {}, // { 1: 'notVisited', 2: 'answered', ... }
  timerSeconds: 3 * 60 * 60, // 3 hours default
  timerInterval: null
};

// DOM Element Cache (Performance Optimization)
const DOM = {
  timerDisplay: null,
  timerStatus: null,
  startPauseIcon: null,
  ringProgress: null,
  streakCount: null,
  countdownDays: null,
  todayTotal: null,
  weekTotal: null,
  avgDaily: null,
  // Exam DOM (Populated dynamically)
  examContainer: null,
  examTimerDisplay: null,
  examQuestionArea: null,
  examOptionsArea: null,
  examPalette: null
};

// ============================================================
// INIT & CORE
// ============================================================
document.addEventListener('DOMContentLoaded', () => {
  cacheDOM();
  loadAllData();
  checkOnboarding();
  updateStreakDisplay();
  updateCountdown();
  renderSubjects();
  updateSubjectSelect();
  renderSessionLog();
  updateStats();
  renderCalendar();
  
  // Initialize timer with persistence recovery
  loadTimerState();
  if (!timerRunning && timerSeconds === 0) {
    setMode('stopwatch', document.querySelector('.mode-btn[onclick*="stopwatch"]'));
  }
});

function cacheDOM() {
  DOM.timerDisplay = document.getElementById('timerDisplay');
  DOM.timerStatus = document.getElementById('timerStatus');
  DOM.startPauseIcon = document.getElementById('startPauseIcon');
  DOM.ringProgress = document.getElementById('ringProgress');
  DOM.streakCount = document.getElementById('streakCount');
  DOM.countdownDays = document.getElementById('countdownDays');
  DOM.todayTotal = document.getElementById('todayTotal');
  DOM.weekTotal = document.getElementById('weekTotal');
  DOM.avgDaily = document.getElementById('avgDaily');
}

// ============================================================
// DATA PERSISTENCE
// ============================================================
function loadAllData() {
  userData = JSON.parse(localStorage.getItem('jeekit_user') || '{"exam":"JEE","class":"Class 11","name":""}');
  subjects = JSON.parse(localStorage.getItem('jeekit_subjects') || '[]');
  sessionLog = JSON.parse(localStorage.getItem('jeekit_sessions_' + todayKey()) || '[]');
  studyData = JSON.parse(localStorage.getItem('jeekit_studydata') || '{}');
  reminders = JSON.parse(localStorage.getItem('jeekit_reminders') || '{}');

  // Defaults
  if (subjects.length === 0 && userData.exam === 'JEE') {
    subjects = [
      { id: uid(), name: 'Mathematics', targetHours: 2, studiedSeconds: 0, done: false },
      { id: uid(), name: 'Physics', targetHours: 1.5, studiedSeconds: 0, done: false },
      { id: uid(), name: 'Chemistry', targetHours: 2, studiedSeconds: 0, done: false },
    ];
    saveSubjects();
  }
  if (subjects.length === 0 && userData.exam === 'NEET') {
    subjects = [
      { id: uid(), name: 'Biology', targetHours: 2, studiedSeconds: 0, done: false },
      { id: uid(), name: 'Physics', targetHours: 1.5, studiedSeconds: 0, done: false },
      { id: uid(), name: 'Chemistry', targetHours: 2, studiedSeconds: 0, done: false },
    ];
    saveSubjects();
  }
}

function saveSubjects() { localStorage.setItem('jeekit_subjects', JSON.stringify(subjects)); }
function saveSessionLog() { localStorage.setItem('jeekit_sessions_' + todayKey(), JSON.stringify(sessionLog)); }
function saveStudyData() { localStorage.setItem('jeekit_studydata', JSON.stringify(studyData)); }
function saveReminders() { localStorage.setItem('jeekit_reminders', JSON.stringify(reminders)); }
function saveUserData() { localStorage.setItem('jeekit_user', JSON.stringify(userData)); }

// ============================================================
// UI HELPERS
// ============================================================
function uid() { return Math.random().toString(36).substr(2, 9); }

function todayKey() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
}

function formatTime(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return String(h).padStart(2,'0') + ':' + String(m).padStart(2,'0') + ':' + String(s).padStart(2,'0');
  return String(m).padStart(2,'0') + ':' + String(s).padStart(2,'0');
}

function formatTimeHHMMSS(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return String(h).padStart(2,'0') + ':' + String(m).padStart(2,'0') + ':' + String(s).padStart(2,'0');
}

function showToast(msg, type = '') {
  const toast = document.getElementById('toast');
  if(!toast) return;
  toast.textContent = msg;
  toast.className = 'toast show ' + type;
  setTimeout(() => { toast.className = 'toast hidden'; }, 2800);
}

function toggleSidebar() {
  const sb = document.getElementById('sidebar');
  if(sb) sb.classList.toggle('collapsed');
}

function switchTab(name, btn) {
  if (name === 'pyqs') pyqLoadData();
  document.querySelectorAll('.tab-content').forEach(el => el.classList.remove('active'));
  document.querySelectorAll('.nav-tab').forEach(b => b.classList.remove('active'));
  const tab = document.getElementById('tab-' + name);
  if (tab) tab.classList.add('active');
  if (btn) btn.classList.add('active');
}

// ============================================================
// ONBOARDING & STREAK SYSTEM
// ============================================================
function checkOnboarding() {
  const hasUser = localStorage.getItem('jeekit_user');
  const modal = document.getElementById('onboardingModal');
  if (!hasUser && modal) {
    modal.classList.remove('hidden');
  } else {
    applyUserData();
  }
}

function selectOption(btn) {
  const group = btn.dataset.group;
  document.querySelectorAll(`[data-group="${group}"]`).forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
}

function saveOnboarding() {
  const nameEl = document.getElementById('onboardName');
  const name = nameEl ? nameEl.value.trim() : '';
  const examBtn = document.querySelector('[data-group="exam"].active');
  const classBtn = document.querySelector('[data-group="class"].active');
  userData = {
    name: name,
    exam: examBtn ? examBtn.dataset.value : 'JEE',
    class: classBtn ? classBtn.dataset.value : 'Class 11',
  };
  saveUserData();
  const modal = document.getElementById('onboardingModal');
  if(modal) modal.classList.add('hidden');
  loadAllData();
  applyUserData();
  renderSubjects();
  updateSubjectSelect();
  showToast('Welcome' + (name ? ', ' + name : '') + '! Let\'s study 🚀', 'success');
}

function applyUserData() {
  const hExam = document.getElementById('headerExam');
  const hClass = document.getElementById('headerClass');
  if(hExam) hExam.textContent = userData.exam || 'JEE';
  if(hClass) hClass.textContent = userData.class || 'Class 11';
  updateCountdown();
}

function updateCountdown() {
  const exam = userData.exam || 'JEE';
  const cls = userData.class || 'Class 11';
  let targetDate;

  if (exam === 'NEET') {
    targetDate = cls === 'Class 11' ? new Date('2027-05-03') : new Date('2026-05-03');
  } else {
    targetDate = cls === 'Class 11' ? new Date('2027-05-25') : new Date('2026-05-25');
  }

  const now = new Date();
  const diff = Math.ceil((targetDate - now) / (1000 * 60 * 60 * 24));
  if (DOM.countdownDays) DOM.countdownDays.textContent = diff > 0 ? diff : '0';
}

function updateStreakDisplay() {
  if (DOM.streakCount) DOM.streakCount.textContent = calculateStreak();
}

function calculateStreak() {
  const streak = parseInt(localStorage.getItem('jeekit_streak') || '0');
  const lastStudyDay = localStorage.getItem('jeekit_last_study_day') || '';
  const today = todayKey();
  const yesterday = (() => {
    const d = new Date(); d.setDate(d.getDate() - 1);
    return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
  })();

  if (lastStudyDay === today || lastStudyDay === yesterday) return streak;
  if (lastStudyDay === '') return 0;
  
  if (lastStudyDay < yesterday) {
    localStorage.setItem('jeekit_streak', '0');
    return 0;
  }
  return streak;
}

function updateStreak() {
  const today = todayKey();
  const lastDay = localStorage.getItem('jeekit_last_study_day') || '';
  if (lastDay === today) return;

  const yesterday = (() => {
    const d = new Date(); d.setDate(d.getDate() - 1);
    return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
  })();

  let streak = parseInt(localStorage.getItem('jeekit_streak') || '0');
  if (lastDay === yesterday) streak += 1;
  else streak = 1;

  localStorage.setItem('jeekit_streak', String(streak));
  localStorage.setItem('jeekit_last_study_day', today);
  updateStreakDisplay();
  if (streak > 1) showToast('🔥 ' + streak + '-day streak! Keep it up!', 'success');
}

// ============================================================
// SUBJECT SYSTEM
// ============================================================
function renderSubjects() {
  const list = document.getElementById('subjectList');
  if (!list) return;
  list.innerHTML = '';

  if (subjects.length === 0) {
    list.innerHTML = '<p class="text-gray-600 text-xs text-center py-4">No subjects yet. Add one!</p>';
    updateSummary();
    return;
  }

  subjects.forEach(sub => {
    const targetSecs = sub.targetHours * 3600;
    const pct = Math.min(100, Math.round((sub.studiedSeconds / targetSecs) * 100));
    const studied = formatStudied(sub.studiedSeconds);
    const done = pct >= 100 || sub.done;

    const item = document.createElement('div');
    item.className = 'subject-item' + (done ? ' completed' : '');
    item.id = 'subject-' + sub.id;
    item.innerHTML = `
      <div class="subject-top" style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
        <div class="subject-check ${done ? 'checked' : ''}" onclick="toggleSubjectDone('${sub.id}')"></div>
        <span class="subject-name">${sub.name}</span>
        <div class="subject-actions">
          <button class="subject-action-btn" onclick="selectSubjectTimer('${sub.id}')" title="Study this">▶</button>
          <button class="subject-action-btn" onclick="editSubject('${sub.id}')" title="Edit">✎</button>
          <button class="subject-action-btn" onclick="deleteSubject('${sub.id}')" title="Delete" style="color:#EF4444">✕</button>
        </div>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
        <span style="font-size:11px;color:var(--muted);">${studied} / ${sub.targetHours}h</span>
        <span style="font-size:11px;color:${done?'var(--teal)':'var(--purple-light)'};">${pct}%</span>
      </div>
      <div class="subject-progress-bar">
        <div class="subject-progress-fill ${done?'done':''}" style="width:${pct}%"></div>
      </div>
    `;
    list.appendChild(item);
  });

  updateSummary();
}

function formatStudied(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 0) return h + 'h ' + m + 'm';
  return m + 'm';
}

function updateSummary() {
  const totalTarget = subjects.reduce((a, s) => a + s.targetHours, 0);
  const totalStudiedSecs = subjects.reduce((a, s) => a + s.studiedSeconds, 0);
  const sh = Math.floor(totalStudiedSecs / 3600);
  const sm = Math.floor((totalStudiedSecs % 3600) / 60);

  const elTarget = document.getElementById('totalTarget');
  const elStudied = document.getElementById('totalStudied');
  if(elTarget) elTarget.textContent = totalTarget + 'h';
  if(elStudied) elStudied.textContent = sh + 'h ' + sm + 'm';
}

function toggleSubjectDone(id) {
  const sub = subjects.find(s => s.id === id);
  if (sub) {
    sub.done = !sub.done;
    saveSubjects();
    renderSubjects();
  }
}

function selectSubjectTimer(id) {
  const sub = subjects.find(s => s.id === id);
  if (!sub) return;
  const sel = document.getElementById('timerSubjectSelect');
  if(sel) sel.value = id;

  document.querySelectorAll('.subject-item').forEach(el => el.classList.remove('active-subject'));
  const el = document.getElementById('subject-' + id);
  if (el) el.classList.add('active-subject');

  showToast('Studying: ' + sub.name);
}

function editSubject(id) {
  const sub = subjects.find(s => s.id === id);
  if (!sub) return;
  const newName = prompt('Subject name:', sub.name);
  if (newName === null) return;
  const newHours = parseFloat(prompt('Target hours:', sub.targetHours));
  if (isNaN(newHours)) return;
  sub.name = newName.trim() || sub.name;
  sub.targetHours = Math.max(0.5, newHours);
  saveSubjects();
  renderSubjects();
  updateSubjectSelect();
}

function deleteSubject(id) {
  if (!confirm('Delete this subject?')) return;
  subjects = subjects.filter(s => s.id !== id);
  saveSubjects();
  renderSubjects();
  updateSubjectSelect();
}

function openAddSubject() {
  const p = document.getElementById('addSubjectPanel');
  const i = document.getElementById('newSubjectName');
  if(p) p.classList.remove('hidden');
  if(i) i.focus();
}

function closeAddSubject() {
  const p = document.getElementById('addSubjectPanel');
  if(p) p.classList.add('hidden');
  const n = document.getElementById('newSubjectName');
  const h = document.getElementById('newSubjectHours');
  if(n) n.value = '';
  if(h) h.value = '';
}

function addSubject() {
  const nameEl = document.getElementById('newSubjectName');
  const hoursEl = document.getElementById('newSubjectHours');
  if(!nameEl || !hoursEl) return;
  
  const name = nameEl.value.trim();
  const hours = parseFloat(hoursEl.value);
  if (!name) { showToast('Enter a subject name'); return; }
  if (isNaN(hours) || hours <= 0) { showToast('Enter valid hours'); return; }
  
  subjects.push({ id: uid(), name, targetHours: hours, studiedSeconds: 0, done: false });
  saveSubjects();
  renderSubjects();
  updateSubjectSelect();
  closeAddSubject();
  showToast(name + ' added!', 'success');
}

function updateSubjectSelect() {
  const sel = document.getElementById('timerSubjectSelect');
  if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = '<option value="">Select a subject…</option>';
  subjects.forEach(sub => {
    const opt = document.createElement('option');
    opt.value = sub.id;
    opt.textContent = sub.name;
    sel.appendChild(opt);
  });
  if (cur) sel.value = cur;
}

// ============================================================
// TIMER SYSTEM
// ============================================================
function saveTimerState() {
  const state = {
    mode: timerMode,
    seconds: timerSeconds,
    running: timerRunning,
    countdownTotal: countdownTotal,
    pomodoroPhase: pomodoroPhase,
    pomodoroSession: pomodoroSession,
    timestamp: Date.now()
  };
  localStorage.setItem('jeekit_timer_state', JSON.stringify(state));
}

function loadTimerState() {
  const saved = JSON.parse(localStorage.getItem('jeekit_timer_state'));
  if (!saved) return;
  
  timerMode = saved.mode || 'stopwatch';
  countdownTotal = saved.countdownTotal || 0;
  pomodoroPhase = saved.pomodoroPhase || 'focus';
  pomodoroSession = saved.pomodoroSession || 1;

  document.querySelectorAll('.mode-btn').forEach(b => {
    b.classList.remove('active');
    if (b.textContent.toLowerCase().includes(timerMode)) b.classList.add('active');
  });

  if (saved.running) {
    const elapsedSecs = Math.floor((Date.now() - saved.timestamp) / 1000);
    if (timerMode === 'stopwatch') {
      timerSeconds = saved.seconds + elapsedSecs;
    } else {
      timerSeconds = Math.max(0, saved.seconds - elapsedSecs);
    }
    setupTimerUIForMode(timerMode);
    startTimer(); 
  } else {
    timerSeconds = saved.seconds || 0;
    setupTimerUIForMode(timerMode);
    updateTimerDisplay();
    if(timerMode === 'stopwatch') setRingProgress(timerSeconds % 3600, 3600);
    else if(timerMode === 'countdown') setRingProgress(countdownTotal - timerSeconds, countdownTotal);
    else setRingProgress(getPomodoroTotal() - timerSeconds, getPomodoroTotal());
  }
}

function setupTimerUIForMode(mode) {
  const pomStatus = document.getElementById('pomodoroStatus');
  const cdInput = document.getElementById('countdownInput');
  if(pomStatus) pomStatus.classList.add('hidden');
  if(cdInput) cdInput.classList.add('hidden');

  if (mode === 'pomodoro' && pomStatus) {
    pomStatus.classList.remove('hidden');
    updatePomodoroStatus();
  } else if (mode === 'countdown' && cdInput) {
    cdInput.classList.remove('hidden');
  }
}

function setMode(mode, btn) {
  timerMode = mode;
  document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');

  setupTimerUIForMode(mode);
  resetTimer();
}

function getCountdownInput() {
  const h = parseInt(document.getElementById('countdownHours')?.value) || 0;
  const m = parseInt(document.getElementById('countdownMins')?.value) || 0;
  const s = parseInt(document.getElementById('countdownSecs')?.value) || 0;
  return h*3600 + m*60 + s;
}

function toggleTimer() {
  if (timerRunning) pauseTimer();
  else startTimer();
}

function startTimer() {
  if (timerMode === 'countdown' && timerSeconds === 0) {
    timerSeconds = getCountdownInput();
    countdownTotal = timerSeconds;
    if (timerSeconds === 0) { showToast('Set a time first!'); return; }
  }

  if (timerInterval) clearInterval(timerInterval);

  timerRunning = true;
  if (DOM.startPauseIcon) DOM.startPauseIcon.textContent = '⏸';
  if (DOM.timerStatus) {
    DOM.timerStatus.textContent = timerMode === 'pomodoro' ?
      (pomodoroPhase === 'focus' ? 'Focusing…' : 'On break…') : 'Running…';
  }

  saveTimerState();

  timerInterval = setInterval(() => {
    if (timerMode === 'stopwatch') {
      timerSeconds++;
      updateTimerDisplay();
      setRingProgress(timerSeconds % 3600, 3600);
    } else if (timerMode === 'countdown' || timerMode === 'pomodoro') {
      if (timerSeconds > 0) {
        timerSeconds--;
        updateTimerDisplay();
        const total = timerMode === 'pomodoro' ? getPomodoroTotal() : countdownTotal;
        setRingProgress(total - timerSeconds, total);
      } else {
        handleTimerEnd();
      }
    }
    saveTimerState(); 
  }, 1000);
}

function pauseTimer() {
  timerRunning = false;
  if (timerInterval) clearInterval(timerInterval);
  if (DOM.startPauseIcon) DOM.startPauseIcon.textContent = '▶';
  if (DOM.timerStatus) DOM.timerStatus.textContent = 'Paused';
  saveTimerState();
}

function resetTimer() {
  pauseTimer();
  timerSeconds = 0;
  if (DOM.timerDisplay) DOM.timerDisplay.textContent = '00:00:00';
  if (DOM.timerStatus) DOM.timerStatus.textContent = 'Ready';
  setRingProgress(0, 1);
  
  if (timerMode === 'pomodoro') {
    timerSeconds = POMO_FOCUS;
    pomodoroPhase = 'focus';
    pomodoroSession = 1;
    if (DOM.timerDisplay) DOM.timerDisplay.textContent = formatTimeHHMMSS(POMO_FOCUS);
    updatePomodoroStatus();
    if (DOM.ringProgress) DOM.ringProgress.classList.remove('break-mode');
  } else if (timerMode === 'countdown') {
    timerSeconds = getCountdownInput();
    countdownTotal = timerSeconds;
    if (DOM.timerDisplay) DOM.timerDisplay.textContent = formatTimeHHMMSS(timerSeconds);
  }
  
  saveTimerState();
}

function updateTimerDisplay() {
  if (DOM.timerDisplay) DOM.timerDisplay.textContent = formatTimeHHMMSS(timerSeconds);
}

function getPomodoroTotal() {
  if (pomodoroPhase === 'focus') return POMO_FOCUS;
  if (pomodoroPhase === 'longbreak') return POMO_LONG;
  return POMO_BREAK;
}

function updatePomodoroStatus() {
  const label = document.getElementById('pomodoroLabel');
  const session = document.getElementById('pomodoroSession');
  if (!label || !session) return;
  label.textContent = pomodoroPhase === 'focus' ? '🎯 Focus Time' : pomodoroPhase === 'longbreak' ? '☕ Long Break' : '😴 Short Break';
  session.textContent = 'Session ' + pomodoroSession + ' of 4';
  if (DOM.ringProgress) {
    if (pomodoroPhase !== 'focus') DOM.ringProgress.classList.add('break-mode');
    else DOM.ringProgress.classList.remove('break-mode');
  }
}

function handleTimerEnd() {
  clearInterval(timerInterval);
  timerRunning = false;
  if (DOM.startPauseIcon) DOM.startPauseIcon.textContent = '▶';

  if (timerMode === 'countdown') {
    showToast('⏰ Time\'s up!');
    playBell();
    if (DOM.timerStatus) DOM.timerStatus.textContent = 'Done!';
    setRingProgress(countdownTotal, countdownTotal);
  } else if (timerMode === 'pomodoro') {
    playBell();
    if (pomodoroPhase === 'focus') {
      logPomodoroFocus();
      if (pomodoroSession % 4 === 0) {
        pomodoroPhase = 'longbreak';
        timerSeconds = POMO_LONG;
        showToast('🎉 Great work! Long break time (' + (POMO_LONG/60) + ' min)', 'success');
      } else {
        pomodoroPhase = 'break';
        timerSeconds = POMO_BREAK;
        showToast('😴 Take a 5 min break!');
      }
    } else {
      pomodoroPhase = 'focus';
      if (pomodoroSession < 4) pomodoroSession++;
      else pomodoroSession = 1;
      timerSeconds = POMO_FOCUS;
      showToast('🎯 Back to focus!');
    }
    updatePomodoroStatus();
    updateTimerDisplay();
    setRingProgress(0, getPomodoroTotal());
    startTimer();
  }
  saveTimerState();
}

function logPomodoroFocus() {
  const sel = document.getElementById('timerSubjectSelect');
  const subId = sel ? sel.value : null;
  recordStudyTime(POMO_FOCUS, subId);
}

function setRingProgress(elapsed, total) {
  if (!DOM.ringProgress) return;
  const circumference = 596.9;
  if (total === 0) { DOM.ringProgress.style.strokeDashoffset = circumference; return; }
  const pct = Math.min(1, Math.max(0, elapsed / total));
  DOM.ringProgress.style.strokeDashoffset = circumference * (1 - pct);
}

function playBell() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.value = 880;
    osc.type = 'sine';
    gain.gain.setValueAtTime(0.3, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.5);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 1.5);
  } catch(e) {}
}

// ============================================================
// SESSION & ANALYTICS SYSTEM
// ============================================================
function logSession() {
  const elapsed = timerMode === 'stopwatch' ? timerSeconds :
                  timerMode === 'countdown' ? (countdownTotal - timerSeconds) : 0;

  if (elapsed < 30) { showToast('Study for at least 30 seconds first!'); return; }

  const sel = document.getElementById('timerSubjectSelect');
  const subId = sel ? sel.value : null;
  recordStudyTime(elapsed, subId);

  pauseTimer();
  timerSeconds = 0;
  if (DOM.timerDisplay) DOM.timerDisplay.textContent = '00:00:00';
  setRingProgress(0, 0);
  saveTimerState();
  showToast('Session saved! ' + formatStudied(elapsed) + ' logged ✓', 'success');
}

function recordStudyTime(seconds, subId) {
  if (subId) {
    const sub = subjects.find(s => s.id === subId);
    if (sub) {
      sub.studiedSeconds = (sub.studiedSeconds || 0) + seconds;
      saveSubjects();
    }
  }

  const key = todayKey();
  studyData[key] = (studyData[key] || 0) + seconds;
  saveStudyData();

  const subName = subId ? (subjects.find(s => s.id === subId)?.name || 'General') : 'General';
  sessionLog.push({ subject: subName, seconds, time: new Date().toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'}) });
  saveSessionLog();

  if (studyData[key] >= 1800) updateStreak();

  renderSubjects();
  renderSessionLog();
  updateStats();
}

function renderSessionLog() {
  const log = document.getElementById('sessionLog');
  if (!log) return;
  if (sessionLog.length === 0) {
    log.innerHTML = '<p class="text-gray-500 text-xs text-center py-4">No sessions yet today</p>';
    return;
  }
  log.innerHTML = [...sessionLog].reverse().slice(0, 8).map(s => `
    <div class="session-item">
      <div>
        <div class="session-subject">${s.subject}</div>
        <div style="font-size:10px;color:var(--muted)">${s.time}</div>
      </div>
      <div class="session-duration">${formatStudied(s.seconds)}</div>
    </div>
  `).join('');
}

function updateStats() {
  const key = todayKey();
  const todaySecs = studyData[key] || 0;
  if (DOM.todayTotal) DOM.todayTotal.textContent = formatStudied(todaySecs) || '0m';

  let weekSecs = 0;
  for (let i = 0; i < 7; i++) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const k = d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
    weekSecs += studyData[k] || 0;
  }
  if (DOM.weekTotal) DOM.weekTotal.textContent = (weekSecs / 3600).toFixed(1) + 'h';

  const avgSecs = weekSecs / 7;
  if (DOM.avgDaily) DOM.avgDaily.textContent = formatStudied(Math.round(avgSecs)) || '0m';
}

function getWeeklyStudyData() {
  let weekly = {};
  for (let i = 0; i < 7; i++) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const k = d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
    weekly[k] = studyData[k] || 0;
  }
  return weekly;
}

function getWeeklyAverage() {
  const data = Object.values(getWeeklyStudyData());
  const total = data.reduce((a, b) => a + b, 0);
  return total / 7;
}

function getBestStudyDay() {
  const data = getWeeklyStudyData();
  let bestDay = null, maxSecs = -1;
  for (let day in data) {
    if (data[day] > maxSecs) { maxSecs = data[day]; bestDay = day; }
  }
  return { day: bestDay, seconds: maxSecs };
}

function getTopSubjectToday() {
  const subjectTimes = {};
  sessionLog.forEach(s => { subjectTimes[s.subject] = (subjectTimes[s.subject] || 0) + s.seconds; });
  let topSub = null, maxTime = 0;
  for (let sub in subjectTimes) {
    if (subjectTimes[sub] > maxTime) { maxTime = subjectTimes[sub]; topSub = sub; }
  }
  return { subject: topSub, seconds: maxTime };
}

function getLongestSession() {
  if (!sessionLog || sessionLog.length === 0) return 0;
  return Math.max(...sessionLog.map(s => s.seconds));
}

// ============================================================
// PYQ PRACTICE SYSTEM — Complete Implementation
// ============================================================

const SUBJECT_CHAPTERS = {
  Physics: [
    'Alternating Current','Center of Mass Momentum and Collision',
    'Dual Nature of Matter','Electrostatics','Gravitation',
    'Kinetic Theory of Gases','Laws of Motion','Magnetic Effects of Current',
    'Waves','Ray Optics','Modern Physics','Semiconductors','Thermodynamics',
    'Rotational Motion','Fluid Mechanics','Work Energy Power','Units and Measurements',
  ],
  Chemistry: [
    'd and f Block Elements','Aldehydes and Ketones','Coordination Compounds',
    'Chemical Bonding','Haloalkanes and Haloarenes','Alcohols Phenols and Ethers',
    'Amines','Carboxylic Acids','p Block Elements','s Block Elements',
    'Solutions','Electrochemistry','Chemical Kinetics','Solid State','Polymers',
    'Biomolecules','Environmental Chemistry','Surface Chemistry',
  ],
  Mathematics: [
    'Calculus','Algebra','Trigonometry','Coordinate Geometry','Vectors',
    'Probability','Statistics','Matrices','Determinants','Complex Numbers',
    'Permutation and Combination','Binomial Theorem','Sequences and Series',
    'Limits Continuity Differentiability','Application of Derivatives',
    'Integral Calculus','Differential Equations','3D Geometry',
  ],
};

const pyq = {
  data:       [],
  queue:      [],
  idx:        0,
  answered:   {},
  bookmarks:  new Set(),
  solOpen:    false,
  ptSecs:     0,
  ptRunning:  false,
  ptInterval: null,
};

// ── Data loading ──────────────────────────────────────────────
async function pyqLoadData() {
  if (pyq.data.length) {
    // Data already loaded — just re-populate dropdowns in case DOM was reset
    pyqPopulateChapters();
    return;
  }
  const statusEl = document.getElementById('pyqLoadStatus');
  try {
    const r    = await fetch('output/ALL_questions.json');
    if (!r.ok) throw new Error('HTTP ' + r.status + ' — check that output/ALL_questions.json exists');
    const json = await r.json();
    const raw  = Array.isArray(json) ? json : (json.questions || []);
    pyq.data   = raw.map((q, i) => ({
      id:      q.id || q.global_id || i + 1,
      subject: q.subject || pyqGuessSubject(q.chapter || ''),
      chapter: q.chapter  || '',
      year:    q.year     || pyqExtractYear(q.exam_tag || ''),
      examTag: q.exam_tag || '',
      type:    (q.type || 'MCQ').trim(),
      diff:    q.difficulty || '',
      text:    q.question_latex || q.question_text || '',
      opts:    (q.options || []).map(o => ({ label: o.label || '', text: o.latex || o.text || '' })),
      answer:  q.correct_answer || q.answer || '',
      sol:     q.solution_latex || q.solution || '',
      hasImg:  q.has_image  || false,
      imgPath: q.image_path || '',
    }));
    pyqPopulateChapters();
    if (statusEl) statusEl.textContent = pyq.data.length + ' questions ready.';
  } catch(e) {
    if (statusEl) statusEl.textContent = 'Could not load questions. Run: python -m http.server 8000';
  }
}

function pyqGuessSubject(ch) {
  for (const [s, chs] of Object.entries(SUBJECT_CHAPTERS)) {
    if (chs.some(c => c.toLowerCase() === ch.toLowerCase())) return s;
  }
  return 'Physics';
}
function pyqExtractYear(tag) {
  const m = tag.match(/\b(20\d{2})\b/);
  return m ? m[1] : '';
}

// ── Filters ───────────────────────────────────────────────────
function pyqPopulateChapters() {
  const subj  = document.getElementById('subjectFilter')?.value || '';
  const chEl  = document.getElementById('chapterFilter');
  if (!chEl) return;
  const pool  = subj ? pyq.data.filter(q => q.subject === subj) : pyq.data;
  const chaps = [...new Set(pool.map(q => q.chapter).filter(Boolean))].sort();
  chEl.innerHTML = '<option value="">All Chapters</option>' +
    chaps.map(c => `<option value="${c}">${c}</option>`).join('');
  pyqPopulateYears();
}

function pyqPopulateYears() {
  const subj  = document.getElementById('subjectFilter')?.value  || '';
  const chap  = document.getElementById('chapterFilter')?.value  || '';
  const yrEl  = document.getElementById('yearFilter');
  if (!yrEl) return;
  let pool = pyq.data;
  if (subj) pool = pool.filter(q => q.subject === subj);
  if (chap) pool = pool.filter(q => q.chapter === chap);
  const years = [...new Set(pool.map(q => q.year).filter(Boolean))].sort().reverse();
  yrEl.innerHTML = '<option value="">All Years</option>' +
    years.map(y => `<option value="${y}">${y}</option>`).join('');
}

function pyqStartPractice() {
  const subj = document.getElementById('subjectFilter')?.value  || '';
  const chap = document.getElementById('chapterFilter')?.value  || '';
  const yr   = document.getElementById('yearFilter')?.value     || '';

  let pool = pyq.data;
  if (subj) pool = pool.filter(q => q.subject === subj);
  if (chap) pool = pool.filter(q => q.chapter === chap);
  if (yr)   pool = pool.filter(q => q.year    === yr);

  if (!pool.length) { showToast('No questions match your filters.'); return; }

  pyq.queue    = pool;
  pyq.idx      = 0;
  pyq.answered = {};
  pyq.bookmarks = new Set();
  pyq.solOpen  = false;

  const lbl = [subj || 'All', chap || 'All Chapters', yr || ''].filter(Boolean).join(' › ');
  const lblEl = document.getElementById('pyqSessionLabel');
  if (lblEl) lblEl.textContent = lbl;

  document.getElementById('pyqFilterScreen').classList.add('hidden');
  document.getElementById('pyqPracticeScreen').classList.remove('hidden');

  pracTimerReset();
  pracTimerStart();
  pyqRender();
}

function pyqExitPractice() {
  pracTimerReset();
  document.getElementById('pyqPracticeScreen').classList.add('hidden');
  document.getElementById('pyqFilterScreen').classList.remove('hidden');
}

// ── Render ────────────────────────────────────────────────────
function pyqRender() {
  const q   = pyq.queue[pyq.idx];
  const tot = pyq.queue.length;
  if (!q) return;

  // Header info
  document.getElementById('pyqQNum').textContent       = `Q${pyq.idx + 1} / ${tot}`;
  document.getElementById('pyqChapterTag').textContent = q.chapter || '';
  document.getElementById('pyqExamTag').textContent    = q.examTag || '';

  // Difficulty badge
  const db = document.getElementById('pyqDiffBadge');
  const diffMap = { easy: 'bg-emerald-500/20 text-emerald-400', medium: 'bg-amber-500/20 text-amber-400', hard: 'bg-red-500/20 text-red-400' };
  if (db) {
    db.className = 'text-xs px-2 py-0.5 rounded-full font-semibold ' + (diffMap[q.diff] || 'bg-gray-700/50 text-gray-400');
    db.textContent = q.diff || '';
  }

  // Bookmark state
  const bkBtn = document.getElementById('pyqBookmarkBtn');
  if (bkBtn) bkBtn.style.color = pyq.bookmarks.has(q.id) ? '#f59e0b' : '';

  // Question text — convert \n to <br> so match-the-following lists render correctly
  const fmt = t => (t || '').replace(/\\n/g, '<br>').replace(/\n/g, '<br>');
  document.getElementById('pyqQuestionText').innerHTML = fmt(q.text);

  // Image
  const imgWrap = document.getElementById('pyqImgWrap');
  if (q.hasImg && q.imgPath) {
    document.getElementById('pyqImg').src = 'output/' + q.subject + '/' + q.imgPath;
    imgWrap.classList.remove('hidden');
  } else {
    imgWrap.classList.add('hidden');
  }

  // MCQ vs Numerical
  const optsEl   = document.getElementById('pyqOptions');
  const numArea  = document.getElementById('pyqNumericalArea');
  const numInput = document.getElementById('pyqNumericalInput');
  const numFb    = document.getElementById('pyqNumFeedback');
  const prev     = pyq.answered[q.id];
  const isNum    = q.type === 'Numerical' || q.type === 'Integer' || q.type === 'integer';

  if (isNum) {
    optsEl.innerHTML = '';
    numArea.classList.remove('hidden');
    numInput.value    = prev ? prev.chosen : '';
    numInput.disabled = !!prev;
    numInput.style.borderColor = prev ? (prev.correct ? '#10b981' : '#ef4444') : '';
    numInput.style.color       = prev ? (prev.correct ? '#10b981' : '#ef4444') : '';

    // Show correct answer feedback for wrong numerical
    if (prev && !prev.correct) {
      numFb.classList.remove('hidden');
      numFb.className = 'mt-3 p-3 rounded-xl border border-emerald-500/40 bg-emerald-500/8';
      numFb.innerHTML = `
        <div class="text-red-400 font-semibold text-sm mb-1">✗ Your answer: <span class="font-mono">${prev.chosen}</span></div>
        <div class="text-emerald-400 font-semibold text-sm">✓ Correct answer: <span class="font-mono text-emerald-300 text-base">${q.answer}</span></div>
      `;
    } else if (prev && prev.correct) {
      numFb.classList.remove('hidden');
      numFb.className = 'mt-3 p-3 rounded-xl border border-emerald-500/40 bg-emerald-500/8';
      numFb.innerHTML = `<div class="text-emerald-400 font-semibold text-sm">✓ Correct! Answer: <span class="font-mono">${q.answer}</span></div>`;
    } else {
      numFb.classList.add('hidden');
    }
  } else {
    numArea.classList.add('hidden');
    optsEl.innerHTML = (q.opts || []).map(o => {
      let cls = 'w-full text-left p-4 rounded-xl border transition-all flex items-start gap-3 ';
      let badge = '';
      if (prev) {
        if (o.label === q.answer)         { cls += 'bg-emerald-500/12 border-emerald-500/60 text-emerald-100'; badge = '<span class="ml-auto text-emerald-400 font-bold flex-shrink-0">✓</span>'; }
        else if (o.label === prev.chosen) { cls += 'bg-red-500/12 border-red-500/60 text-red-100'; badge = '<span class="ml-auto text-red-400 font-bold flex-shrink-0">✗</span>'; }
        else                              { cls += 'bg-[var(--surface)] border-[var(--border)] opacity-40 cursor-default'; }
      } else {
        cls += 'bg-[var(--surface)] border-[var(--border)] hover:border-purple-500/60 hover:bg-purple-500/5 cursor-pointer';
      }
      return `<button class="${cls}" onclick="pyqPick('${o.label}')" ${prev ? 'disabled' : ''}>
        <span class="w-8 h-8 rounded-full border flex-shrink-0 flex items-center justify-center text-xs font-bold ${prev && o.label === q.answer ? 'bg-emerald-500 border-emerald-500 text-white' : prev && o.label === prev.chosen ? 'bg-red-500 border-red-500 text-white' : 'border-[var(--border2)] text-gray-400'}">${o.label}</span>
        <span class="text-sm leading-relaxed flex-1 pyq-math">${fmt(o.text)}</span>
        ${badge}
      </button>`;
    }).join('');
  }

  // Reset solution
  pyq.solOpen = false;
  document.getElementById('pyqSolutionBox').classList.add('hidden');
  document.getElementById('pyqSolBody').innerHTML = formatSolution(q.sol) || '<span class="text-gray-500">No solution available for this question.</span>';

  // Nav buttons
  document.getElementById('pyqPrevBtn').disabled = pyq.idx === 0;
  document.getElementById('pyqNextBtn').disabled = pyq.idx === tot - 1;

  pyqRenderPalette();
  pyqUpdateStats();

  // KaTeX render — double rAF ensures DOM is painted before rendering
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const card = document.querySelector('#pyqPracticeScreen .card');
    if (card && window.renderMathInElement) {
      renderMathInElement(card, {
        delimiters: [
          { left: '$$', right: '$$', display: true  },
          { left: '$',  right: '$',  display: false }
        ],
        throwOnError: false, strict: false
      });
    }
  }));
}

// ── Interactions ──────────────────────────────────────────────
function pyqPick(label) {
  const q = pyq.queue[pyq.idx];
  if (pyq.answered[q.id]) return;
  pyq.answered[q.id] = { chosen: label, correct: label.trim() === String(q.answer).trim() };
  pyqRender();
}

function pyqSaveNumerical() {
  const q   = pyq.queue[pyq.idx];
  const val = document.getElementById('pyqNumericalInput').value.trim();
  if (!val) return;
  const numVal = parseFloat(val);
  const numAns = parseFloat(q.answer);
  // If either side is NaN, fall back to string comparison
  const correct = (!isNaN(numVal) && !isNaN(numAns))
    ? Math.abs(numVal - numAns) < 0.01
    : val.trim().toLowerCase() === String(q.answer).trim().toLowerCase();
  pyq.answered[q.id] = { chosen: val, correct };
  pyqRender();
}

function pyqNav(dir) {
  const next = pyq.idx + dir;
  if (next < 0 || next >= pyq.queue.length) return;
  pyq.idx = next;
  pyqRender();
  document.querySelector('#pyqPracticeScreen .flex-1.overflow-y-auto')?.scrollTo({ top: 0, behavior: 'smooth' });
}

function pyqToggleBookmark() {
  const id = pyq.queue[pyq.idx].id;
  if (pyq.bookmarks.has(id)) { pyq.bookmarks.delete(id); showToast('Bookmark removed'); }
  else                        { pyq.bookmarks.add(id);    showToast('Bookmarked!'); }
  const btn = document.getElementById('pyqBookmarkBtn');
  btn.style.color = pyq.bookmarks.has(id) ? '#f59e0b' : '';
  pyqRenderPalette();
}

function pyqToggleSolution() {
  pyq.solOpen = !pyq.solOpen;
  const sb = document.getElementById('pyqSolutionBox');
  sb.classList.toggle('hidden', !pyq.solOpen);
  if (pyq.solOpen && window.renderMathInElement) {
    renderMathInElement(sb, {
      delimiters: [{ left:'$$',right:'$$',display:true },{ left:'$',right:'$',display:false }],
      throwOnError: false, strict: false
    });
  }
}

// ── Palette ───────────────────────────────────────────────────
function pyqRenderPalette() {
  const grid = document.getElementById('pyqPaletteGrid');
  if (!grid) return;
  grid.innerHTML = pyq.queue.map((q, i) => {
    const ans = pyq.answered[q.id];
    const bm  = pyq.bookmarks.has(q.id);
    let cls = 'w-full aspect-square rounded-lg text-xs font-bold border transition-all flex items-center justify-center cursor-pointer ';
    if (i === pyq.idx)     cls += 'ring-2 ring-purple-400 ring-offset-1 ring-offset-[var(--bg)] ';
    if (bm)                cls += 'bg-amber-500/30 border-amber-500/50 text-amber-300';
    else if (ans?.correct) cls += 'bg-emerald-500/25 border-emerald-500/50 text-emerald-300';
    else if (ans)          cls += 'bg-red-500/25 border-red-500/50 text-red-300';
    else                   cls += 'bg-gray-800/60 border-gray-700 text-gray-400 hover:border-gray-500';
    return `<button class="${cls}" onclick="pyqJump(${i})">${bm ? '★' : i + 1}</button>`;
  }).join('');
}

function pyqJump(i) { pyq.idx = i; pyqRender(); }

// ── Stats ─────────────────────────────────────────────────────
function pyqUpdateStats() {
  const vals    = Object.values(pyq.answered);
  const correct = vals.filter(v => v.correct).length;
  document.getElementById('pyqStatSolved').textContent  = vals.length;
  document.getElementById('pyqStatCorrect').textContent = correct;
  document.getElementById('pyqStatWrong').textContent   = vals.length - correct;
}

// ── Practice timer ────────────────────────────────────────────
function pracTimerTick() {
  pyq.ptSecs++;
  const h = Math.floor(pyq.ptSecs / 3600);
  const m = Math.floor((pyq.ptSecs % 3600) / 60);
  const s = pyq.ptSecs % 60;
  const str = [h, m, s].map(n => String(n).padStart(2, '0')).join(':');
  const d1 = document.getElementById('practiceTimerDisplay');
  const d2 = document.getElementById('practiceTimerDisplayCompact');
  if (d1) d1.textContent = str;
  if (d2) d2.textContent = str;
}
function pracTimerStart() {
  if (pyq.ptRunning) return;
  pyq.ptRunning  = true;
  pyq.ptInterval = setInterval(pracTimerTick, 1000);
}
function pracTimerPause() {
  pyq.ptRunning = false;
  clearInterval(pyq.ptInterval);
}
function pracTimerReset() {
  pracTimerPause();
  pyq.ptSecs = 0;
  ['practiceTimerDisplay','practiceTimerDisplayCompact'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = '00:00:00';
  });
}

// ── Keyboard shortcuts for PYQ ────────────────────────────────
document.addEventListener('keydown', e => {
  const screen = document.getElementById('pyqPracticeScreen');
  if (!screen || screen.classList.contains('hidden')) return;
  if (['INPUT','TEXTAREA','SELECT'].includes(e.target.tagName)) return;

  const q = pyq.queue[pyq.idx];
  if (!q) return;

  if (!pyq.answered[q.id] && ['1','2','3','4'].includes(e.key)) {
    const labels = ['A','B','C','D'];
    const label  = labels[parseInt(e.key) - 1];
    if (q.opts?.some(o => o.label === label)) pyqPick(label);
  }
  if (e.key === 'ArrowRight') pyqNav(1);
  if (e.key === 'ArrowLeft')  pyqNav(-1);
});

// ============================================================
// FLOATING TOOLS
// ============================================================
let openPanel = null;

function toggleTool(name) {
  const panel = document.getElementById(name + 'Panel');
  if (!panel) return;

  if (panel.classList.contains('hidden')) {
    ['calculator', 'calendar', 'music'].forEach(t => {
      if (t !== name) {
        const p = document.getElementById(t + 'Panel');
        if (p) p.classList.add('hidden');
      }
    });
    positionPanel(panel);
    panel.classList.remove('hidden');
    openPanel = name;
  } else {
    closePanel(name);
  }
}

function positionPanel(panel) {
  const isMobile = window.innerWidth <= 768;
  if (isMobile) return; 
  panel.style.right = '90px';
  panel.style.bottom = '90px';
}

function closePanel(name) {
  const panel = document.getElementById(name + 'Panel');
  if (panel) panel.classList.add('hidden');
  if (openPanel === name) openPanel = null;
}

document.addEventListener('click', (e) => {
  const panels = ['calculator', 'calendar', 'music'];
  const tools = document.querySelector('.floating-tools');
  panels.forEach(name => {
    const panel = document.getElementById(name + 'Panel');
    if (!panel || panel.classList.contains('hidden')) return;
    if (!panel.contains(e.target) && tools && !tools.contains(e.target)) {
      closePanel(name);
    }
  });
});

// ============================================================
// CALCULATOR SYSTEM
// ============================================================
function calcInput(val) {
  calcExpression += val;
  const el = document.getElementById('calcExpression');
  if(el) el.textContent = calcExpression;
  calcLiveEval();
}

function calcLiveEval() {
  try {
    const expr = calcExpression
      .replace(/sin\(/g, 'Math.sin(Math.PI/180*')
      .replace(/cos\(/g, 'Math.cos(Math.PI/180*')
      .replace(/tan\(/g, 'Math.tan(Math.PI/180*')
      .replace(/log\(/g, 'Math.log10(')
      .replace(/ln\(/g, 'Math.log(')
      .replace(/sqrt\(/g, 'Math.sqrt(');
    const result = Function('"use strict"; return (' + expr + ')')();
    const resEl = document.getElementById('calcResult');
    if (typeof result === 'number' && isFinite(result) && resEl) {
      resEl.textContent = parseFloat(result.toFixed(10)).toString();
    }
  } catch(e) {}
}

function calcEquals() {
  try {
    const expr = calcExpression
      .replace(/sin\(/g, 'Math.sin(Math.PI/180*')
      .replace(/cos\(/g, 'Math.cos(Math.PI/180*')
      .replace(/tan\(/g, 'Math.tan(Math.PI/180*')
      .replace(/log\(/g, 'Math.log10(')
      .replace(/ln\(/g, 'Math.log(')
      .replace(/sqrt\(/g, 'Math.sqrt(');
    const result = Function('"use strict"; return (' + expr + ')')();
    const finalResult = parseFloat(result.toFixed(10)).toString();

    calcHistory.unshift(calcExpression + ' = ' + finalResult);
    if (calcHistory.length > 8) calcHistory.pop();

    const resEl = document.getElementById('calcResult');
    const expEl = document.getElementById('calcExpression');
    if(resEl) resEl.textContent = finalResult;
    if(expEl) expEl.textContent = calcExpression + ' =';
    calcExpression = finalResult;
  } catch(e) {
    const resEl = document.getElementById('calcResult');
    if(resEl) resEl.textContent = 'Error';
    calcExpression = '';
  }
}

function calcClear() {
  calcExpression = '';
  const expEl = document.getElementById('calcExpression');
  const resEl = document.getElementById('calcResult');
  if(expEl) expEl.textContent = '';
  if(resEl) resEl.textContent = '0';
}

function calcBackspace() {
  calcExpression = calcExpression.slice(0, -1);
  const expEl = document.getElementById('calcExpression');
  if(expEl) expEl.textContent = calcExpression;
  calcLiveEval();
}

function copyCalcResult() {
  const resEl = document.getElementById('calcResult');
  if(!resEl) return;
  const result = resEl.textContent;
  navigator.clipboard.writeText(result).then(() => showToast('Copied: ' + result, 'success')).catch(() => showToast('Copy failed'));
}

function clearCalcHistory() {
  const histEl = document.getElementById('calcHistory');
  if(!histEl) return;
  histEl.classList.toggle('hidden');
  if (!histEl.classList.contains('hidden')) {
    histEl.innerHTML = calcHistory.length ? calcHistory.map(h => `<div style="padding:3px 0;border-bottom:1px solid var(--border)">${h}</div>`).join('') : '<div style="color:var(--muted)">No history yet</div>';
  }
}

// ============================================================
// CALENDAR SYSTEM
// ============================================================
function renderCalendar() {
  const title = document.getElementById('calendarTitle');
  const grid = document.getElementById('calendarGrid');
  if (!title || !grid) return;

  const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  title.textContent = months[calMonth] + ' ' + calYear;

  const firstDay = new Date(calYear, calMonth, 1).getDay();
  const daysInMonth = new Date(calYear, calMonth+1, 0).getDate();
  const today = new Date();

  grid.innerHTML = '';

  for (let i = 0; i < firstDay; i++) {
    const blank = document.createElement('div');
    blank.className = 'cal-day other-month';
    const prevDay = new Date(calYear, calMonth, -firstDay + i + 1);
    blank.textContent = prevDay.getDate();
    grid.appendChild(blank);
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const btn = document.createElement('div');
    btn.className = 'cal-day';
    btn.textContent = d;

    const dateKey = calYear + '-' + String(calMonth+1).padStart(2,'0') + '-' + String(d).padStart(2,'0');

    if (d === today.getDate() && calMonth === today.getMonth() && calYear === today.getFullYear()) {
      btn.classList.add('today');
    }
    if (dateKey === selectedDate) btn.classList.add('selected');
    if (reminders[dateKey] && reminders[dateKey].length > 0) btn.classList.add('has-reminder');

    btn.addEventListener('click', () => selectCalendarDate(dateKey, d));
    grid.appendChild(btn);
  }
}

function selectCalendarDate(dateKey, day) {
  selectedDate = dateKey;
  renderCalendar();

  const area = document.getElementById('reminderInputArea');
  const label = document.getElementById('reminderDateLabel');
  const textIn = document.getElementById('reminderText');
  if(area) area.classList.remove('hidden');
  if(label) label.textContent = 'Reminder for ' + dateKey;
  if(textIn) textIn.focus();

  renderRemindersForDate(dateKey);
}

function renderRemindersForDate(dateKey) {
  const list = document.getElementById('remindersForDate');
  if(!list) return;
  const rems = reminders[dateKey] || [];
  if (rems.length === 0) { list.classList.add('hidden'); return; }

  list.classList.remove('hidden');
  list.innerHTML = '<div style="font-size:11px;color:var(--muted);margin-bottom:6px;text-transform:uppercase;letter-spacing:1px;">Reminders</div>' +
    rems.map((r, i) => `
      <div class="reminder-item">
        <span style="font-size:13px;">📌 ${r}</span>
        <button class="reminder-delete-btn" onclick="deleteReminder('${dateKey}', ${i})">✕</button>
      </div>
    `).join('');
}

function saveReminder() {
  if (!selectedDate) return;
  const textEl = document.getElementById('reminderText');
  if(!textEl) return;
  const text = textEl.value.trim();
  if (!text) { showToast('Enter a reminder'); return; }
  if (!reminders[selectedDate]) reminders[selectedDate] = [];
  reminders[selectedDate].push(text);
  saveReminders();
  textEl.value = '';
  renderCalendar();
  renderRemindersForDate(selectedDate);
  showToast('Reminder saved! 📌', 'success');
}

function deleteReminder(dateKey, index) {
  if (reminders[dateKey]) {
    reminders[dateKey].splice(index, 1);
    if (reminders[dateKey].length === 0) delete reminders[dateKey];
    saveReminders();
    renderCalendar();
    renderRemindersForDate(dateKey);
  }
}

function closeReminderInput() {
  const area = document.getElementById('reminderInputArea');
  const list = document.getElementById('remindersForDate');
  if(area) area.classList.add('hidden');
  if(list) list.classList.add('hidden');
  selectedDate = null;
  renderCalendar();
}

function changeMonth(dir) {
  calMonth += dir;
  if (calMonth < 0) { calMonth = 11; calYear--; }
  if (calMonth > 11) { calMonth = 0; calYear++; }
  renderCalendar();
}

// ============================================================
// EVENTS & SHORTCUTS
// ============================================================
document.addEventListener('keydown', (e) => {
  const isInput = ['INPUT','TEXTAREA','SELECT'].includes(e.target.tagName);
  
  // Space = toggle timer
  if (e.code === 'Space' && !isInput && !examState.isActive) {
    e.preventDefault();
    toggleTimer();
  }
  
  // R = reset timer
  if (e.code === 'KeyR' && !isInput && !examState.isActive) {
    e.preventDefault();
    resetTimer();
  }
  
  // Esc = close panels
  if (e.key === 'Escape') {
    ['calculator','calendar','music'].forEach(closePanel);
  }
  
  // Enter bindings
  if (e.key === 'Enter') {
    if (e.target.id === 'reminderText') saveReminder();
    if (e.target.id === 'newSubjectName' || e.target.id === 'newSubjectHours') addSubject();
  }
  
  // Exam Navigation Shortcuts
  if (!isInput && examState.isActive) {
    if (e.key === 'n' || e.key === 'N' || e.key === 'ArrowRight') nextQuestion();
    if (e.key === 'p' || e.key === 'P' || e.key === 'ArrowLeft') prevQuestion();
    if (e.key === 'm' || e.key === 'M') markForReview();
    
    // Quick Option Selection 1, 2, 3, 4
    if (['1','2','3','4'].includes(e.key)) {
      const q = filteredQuestions[examState.currentQuestion - 1];
      if (q && q.type === 'MCQ') {
        const labels = ['A','B','C','D'];
        const index = parseInt(e.key) - 1;
        if (q.options && q.options[index]) {
          selectOption(q.global_id, labels[index]);
        }
      }
    }
  }
});

window.addEventListener('resize', () => {
  ['calculator','calendar','music'].forEach(name => {
    const panel = document.getElementById(name + 'Panel');
    if (panel && !panel.classList.contains('hidden')) positionPanel(panel);
  });
});

// Assuming data is loaded directly or via fetch:
// loadQuestionsFromJSON('ALL_questions.json'); // Call this or inject data via script

// ============================================================
// RANK PREDICTOR
// ============================================================

// ── EDITABLE: Shift difficulty modifiers ──────────────────────
// Positive = tougher paper (boosts percentile); Negative = easier paper (lowers percentile).
// Values represent a ±% adjustment applied to the raw percentile before clamping.
const shiftDifficulty = {
  "21 Jan Shift 1": -0.10,  // slightly easier
  "21 Jan Shift 2":  0.15,  // moderately tough
  "22 Jan Shift 1": -0.05,  // slightly easier
  "22 Jan Shift 2":  0.20,  // tough
  "23 Jan Shift 1":  0.10,  // moderate
  "23 Jan Shift 2": -0.08,  // slightly easier
  "24 Jan Shift 1":  0.18,  // tough
  "24 Jan Shift 2": -0.12,  // easier
  "28 Jan Shift 1":  0.05,  // slight edge
  "28 Jan Shift 2":  0.22,  // toughest
  "29 Jan Shift 1": -0.15,  // easier
  "29 Jan Shift 2":  0.12   // moderate-tough
};

// ── EDITABLE: Marks → Percentile lookup table ─────────────────
// Add/remove rows freely. Must be sorted descending by marks.
// Interpolation is used between entries.
const marksPercentileTable = [
  { marks: 300, percentile: 100.00 },
  { marks: 250, percentile:  99.90 },
  { marks: 220, percentile:  99.50 },
  { marks: 200, percentile:  99.00 },
  { marks: 180, percentile:  98.20 },
  { marks: 160, percentile:  96.80 },
  { marks: 140, percentile:  94.80 },
  { marks: 120, percentile:  92.00 },
  { marks: 100, percentile:  88.00 },
  { marks:  80, percentile:  82.00 },
  { marks:  60, percentile:  73.00 },
  { marks:  40, percentile:  60.00 },
  { marks:  20, percentile:  40.00 },
  { marks:   0, percentile:  10.00 }
];

// ── EDITABLE: Total candidates appearing in the session ────────
const RANK_TOTAL_CANDIDATES = 1400000;

// ── EDITABLE: Category seat distribution (as decimals) ─────────
// These are used only for estimating category rank, not for reservation %.
const categoryPopulation = {
  "General": 0.40,
  "EWS":     0.10,
  "OBC-NCL": 0.27,
  "SC":      0.15,
  "ST":      0.08
};

// ─────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────

/** Linear interpolation between two percentile table entries */
function rankInterpolate(marks) {
  var table = marksPercentileTable;
  if (marks >= table[0].marks) return table[0].percentile;
  if (marks <= table[table.length - 1].marks) return table[table.length - 1].percentile;
  for (var i = 0; i < table.length - 1; i++) {
    var upper = table[i];
    var lower = table[i + 1];
    if (marks <= upper.marks && marks >= lower.marks) {
      var t = (upper.marks - marks) / (upper.marks - lower.marks);
      return upper.percentile - t * (upper.percentile - lower.percentile);
    }
  }
  return table[table.length - 1].percentile;
}

/** Keep marks in [0, 300] and sync slider + display */
window.rankClampMarks = function(el) {
  var v = parseInt(el.value, 10);
  if (isNaN(v)) {
    el.value = '';
    window.rankUpdateDisplay('');
    return;
  }
  v = Math.max(0, Math.min(300, v));
  el.value = v;
  var slider = document.getElementById('rankMarksSlider');
  if (slider) slider.value = v;
  window.rankUpdateDisplay(v);
};

/** Sync number input when slider moves */
window.rankSyncSlider = function(el) {
  var v = parseInt(el.value, 10);
  var inp = document.getElementById('rankMarksInput');
  if (inp) inp.value = v;
  window.rankUpdateDisplay(v);
};

/** Update the "X / 300" label beside the input */
window.rankUpdateDisplay = function(val) {
  var disp = document.getElementById('rankMarksDisplay');
  if (disp) disp.textContent = (val === '' ? '--' : val) + ' / 300';
};

// ─────────────────────────────────────────────────────────────
// Core prediction  (called by onclick="predictRank()")
// ─────────────────────────────────────────────────────────────
window.predictRank = function() {
  try {
    var marksRaw = document.getElementById('rankMarksInput').value.trim();
    var shift    = document.getElementById('rankShiftSelect').value;
    var category = document.getElementById('rankCategorySelect').value;

    // ── Validation ──────────────────────────────────────────
    if (marksRaw === '' || isNaN(Number(marksRaw))) {
      showToast('Please enter your marks (0-300)', '');
      return;
    }
    if (!shift) {
      showToast('Please select your shift', '');
      return;
    }

    var marks = Math.max(0, Math.min(300, parseInt(marksRaw, 10)));

    // ── 1. Base percentile (interpolated from table) ─────────
    var percentile = rankInterpolate(marks);

    // ── 2. Shift difficulty nudge ────────────────────────────
    //   Positive modifier = tougher paper = fewer people score high = your rank improves
    var diffMod = (shiftDifficulty[shift] !== undefined) ? shiftDifficulty[shift] : 0;
    percentile = percentile + diffMod * percentile;
    percentile = Math.max(0.01, Math.min(99.99, percentile));

    // ── 3. AIR = (100 - percentile) / 100 * totalCandidates ──
    var air = Math.max(1, Math.round((100 - percentile) / 100 * RANK_TOTAL_CANDIDATES));

    // ── 4. Category rank = AIR * category population share ───
    var catFrac = categoryPopulation[category] !== undefined ? categoryPopulation[category] : 0.40;
    var catRank = Math.max(1, Math.round(air * catFrac));

    // ── Show results ──────────────────────────────────────────
    var resultsEl = document.getElementById('rankResults');
    if (!resultsEl) { showToast('UI error: results container missing', ''); return; }

    resultsEl.style.display = 'block';  // force show regardless of class
    resultsEl.classList.remove('hidden');

    rankAnimateCount('rankPercentileVal', percentile.toFixed(2), true);
    rankAnimateCount('rankAIRVal',        air,                   false);
    rankAnimateCount('rankCategoryVal',   catRank,               false);

    var catLabel = document.getElementById('rankCategoryLabel');
    if (catLabel) catLabel.textContent = category + ' Rank';

    var badge = document.getElementById('rankDifficultyBadge');
    if (badge) {
      var d = diffMod;
      if      (d > 0.12)  { badge.textContent = 'Tough';        badge.style.color = '#f87171'; }
      else if (d > 0)     { badge.textContent = 'Moderate';     badge.style.color = '#fbbf24'; }
      else if (d > -0.10) { badge.textContent = 'Slightly Easy';badge.style.color = '#34d399'; }
      else                { badge.textContent = 'Easy';         badge.style.color = '#34d399'; }
    }

    var tcEl = document.getElementById('rankTotalCandidates');
    if (tcEl) tcEl.textContent = RANK_TOTAL_CANDIDATES.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');

    resultsEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    showToast('Rank predicted! 🏆', 'success');

  } catch(err) {
    // Surface any hidden error so it's visible
    showToast('Error: ' + err.message, '');
    console.error('predictRank error:', err);
  }
};

/** Smooth counting animation for result cards */
function rankAnimateCount(id, target, isDecimal) {
  var el = document.getElementById(id);
  if (!el) return;
  var end = parseFloat(target);
  var steps = 30;
  var stepTime = 700 / steps;
  var step = 0;
  el.textContent = isDecimal ? '0.00' : '0';
  var timer = setInterval(function() {
    step++;
    var current = end * (step / steps);
    var formatted = isDecimal
      ? current.toFixed(2)
      : Math.round(current).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    el.textContent = formatted;
    if (step >= steps) {
      clearInterval(timer);
      el.textContent = isDecimal
        ? end.toFixed(2)
        : Math.round(end).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    }
  }, stepTime);
}

// Wire up marks display on page load so it shows the slider's default value
document.addEventListener('DOMContentLoaded', function() {
  var slider = document.getElementById('rankMarksSlider');
  if (slider) window.rankUpdateDisplay(slider.value);
});


// ============================================================
// THEME TOGGLE
// ============================================================
function toggleTheme() {
  const html = document.documentElement;
  const isDark = html.dataset.theme !== 'light';
  html.dataset.theme = isDark ? 'light' : 'dark';
  localStorage.setItem('jeekit_theme', html.dataset.theme);
  updateThemeIcon();
}

function updateThemeIcon() {
  const isDark = document.documentElement.dataset.theme !== 'light';
  const icon = document.getElementById('themeIcon');
  if (!icon) return;
  if (isDark) {
    icon.innerHTML = '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>';
  } else {
    icon.innerHTML = '<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>';
  }
}

// Load saved theme on startup
document.addEventListener('DOMContentLoaded', function() {
  const saved = localStorage.getItem('jeekit_theme') || 'dark';
  document.documentElement.dataset.theme = saved;
  updateThemeIcon();
});

// ============================================================
// MATCH-THE-FOLLOWING RENDERER
// ============================================================
function renderQuestionText(raw) {
  const text = (raw || '').replace(/\\n/g, '\n');
  const lines = text.split('\n').map(l => l.trim());

  // Detect match-the-following: look for "List I/II", "Column I/II", "Statement I/II"
  const headerPattern = /^(list|column|statement|option)\s*[-–]?\s*(i{1,4}|1|2|one|two|a|b)\s*[:\s]*$/i;
  const listHeaderIndices = [];
  lines.forEach((line, i) => {
    if (headerPattern.test(line.replace(/[()]/g, ''))) listHeaderIndices.push(i);
  });

  if (listHeaderIndices.length >= 2) {
    const [h1, h2] = listHeaderIndices;
    const intro = lines.slice(0, h1).join('<br>');
    const list1Header = lines[h1];
    const list2Header = lines[h2];
    const list1Items = lines.slice(h1 + 1, h2).filter(l => l);
    const list2Items = lines.slice(h2 + 1).filter(l => l);
    const maxRows = Math.max(list1Items.length, list2Items.length);

    const rows = Array.from({ length: maxRows }, (_, i) => `
      <tr>
        <td class="pyq-math">${list1Items[i] || ''}</td>
        <td class="pyq-math">${list2Items[i] || ''}</td>
      </tr>
    `).join('');

    return `
      ${intro ? `<div class="mb-3">${intro}</div>` : ''}
      <table class="match-table">
        <thead><tr><th>${list1Header}</th><th>${list2Header}</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  }

  // Regular question: just convert newlines to <br>
  return text.replace(/\n/g, '<br>');
}

function formatSolution(raw) {
  if (!raw || !raw.trim()) return '';
  const text = (raw || '').replace(/\\n/g, '\n');
  const lines = text.split('\n').map(l => l.trim()).filter(l => l);

  // Format step-by-step solutions nicely
  if (lines.some(l => /^step\s*\d+/i.test(l) || /^final answer/i.test(l))) {
    return lines.map(line => {
      if (/^step\s*\d+/i.test(line)) {
        const parts = line.match(/^(step\s*\d+:?)\s*(.*)/i);
        if (parts) return `<div class="flex gap-2 mb-2"><span class="text-purple-400 font-bold text-xs uppercase flex-shrink-0 mt-0.5">${parts[1]}</span><span>${parts[2]}</span></div>`;
      }
      if (/^final answer/i.test(line)) {
        return `<div class="mt-3 pt-3 border-t border-purple-500/20 font-semibold text-emerald-400">${line}</div>`;
      }
      return `<div class="mb-1">${line}</div>`;
    }).join('');
  }

  return text.replace(/\n/g, '<br>');
}

// ============================================================
// SCORE CALCULATOR  — JEE Main 2025 Session 2 | +4 / -1 / 0
// NTA Format: QuestionID → CorrectOptionID direct matching
//
// HOW IT WORKS:
//   • NTA answer key PDF:     QuestionID → CorrectOptionID
//   • NTA response sheet:     QuestionID → StudentChosenOptionID
//   • We match them by QuestionID — NOT by sequential position.
//
// The old code used a counter (qCounter++) and assumed questions
// appear in Q1...Q75 order on the response sheet. That is WRONG.
// NTA question IDs are unique per question, per shift, per centre.
// ============================================================


// ── ANSWER KEY STORE ─────────────────────────────────────────
// Source: JEE Main 2025 Session 2 Final Answer Keys (18.04.2025)
//
// Structure: { questionId: correctOptionId }
//   • MCQ:      correctOptionId = long NTA option ID string
//   • Numerical:correctOptionId = expected numeric value as string
//   • Dropped:  correctOptionId = "DROPPED"  → full marks for everyone
//   • Multi-correct (rare): correctOptionId = "id1,id2" comma-separated
//
// To add a new shift: add a new key block following the same pattern.
// ─────────────────────────────────────────────────────────────

const SCORE_ANSWER_KEYS = {

  // ── 02 Apr Shift 1 · DOMESTIC ──────────────────────────────
  "02Apr_S1_DOM": {
    // Physics Q1-Q20
    "603421901":"6034213061","603421902":"6034213067","603421903":"6034213069",
    "603421904":"6034213076","603421905":"6034213079","603421906":"6034213082",
    "603421907":"6034213088","603421908":"6034213089","603421909":"6034213096",
    "603421910":"6034213098","603421911":"6034213104","603421912":"6034213106",
    "603421913":"6034213112","603421914":"6034213114","603421915":"6034213119",
    "603421916":"6034213122","603421917":"6034213126","603421918":"6034213131",
    "603421919":"6034213134","603421920":"6034213140",
    // Physics Q21-Q25 (Numerical)
    "603421921":"22","603421922":"768","603421923":"8","603421924":"36","603421925":"2477",
    // Chemistry Q26-Q45
    "603421926":"6034213147","603421927":"6034213153","603421928":"6034213155",
    "603421929":"6034213158","603421930":"6034213164","603421931":"6034213168",
    "603421932":"6034213173","603421933":"6034213177","603421934":"6034213178",
    "603421935":"6034213183","603421936":"6034213188","603421937":"6034213190",
    "603421938":"6034213197","603421939":"6034213199","603421940":"6034213205",
    "603421941":"6034213209","603421942":"6034213210","603421943":"6034213214",
    "603421944":"6034213218","603421945":"6034213224",
    // Chemistry Q46-Q50 (Numerical)
    "603421946":"25","603421947":"150","603421948":"3","603421949":"10","603421950":"6",
    // Mathematics Q51-Q70
    "603421951":"6034213234","603421952":"6034213236","603421953":"6034213242",
    "603421954":"6034213244","603421955":"6034213249","603421956":"6034213251",
    "603421957":"6034213256","603421958":"6034213260","603421959":"6034213266",
    "603421960":"6034213267","603421961":"6034213273","603421962":"6034213275",
    "603421963":"6034213280","603421964":"6034213283","603421965":"6034213288",
    "603421966":"6034213291","603421967":"6034213298","603421968":"6034213301",
    "603421969":"6034213303","603421970":"6034213309",
    // Mathematics Q71-Q75 (Numerical)
    "603421971":"6","603421972":"2435","603421973":"74","603421974":"1","603421975":"372"
  },

  // ── 02 Apr Shift 2 · DOMESTIC ──────────────────────────────
  "02Apr_S2_DOM": {
    "603421226":"603421766","603421227":"603421770","603421228":"603421775",
    "603421229":"603421780","603421230":"603421782","603421231":"603421788",
    "603421232":"603421792","603421233":"603421795","603421234":"603421800",
    "603421235":"603421805","603421236":"603421807","603421237":"603421811",
    "603421238":"603421814","603421239":"603421821","603421240":"603421825",
    "603421241":"603421828","603421242":"603421830","603421243":"603421835",
    "603421244":"603421840","603421245":"603421845",
    "603421246":"7","603421247":"441","603421248":"3","603421249":"3","603421250":"21",
    "603421251":"603421854","603421252":"603421858","603421253":"603421861",
    "603421254":"603421864","603421255":"603421868","603421256":"603421872",
    "603421257":"603421875","603421258":"603421879","603421259":"603421886",
    "603421260":"603421890","603421261":"603421892","603421262":"603421897",
    "603421263":"603421901","603421264":"603421903","603421265":"603421909",
    "603421266":"603421914","603421267":"603421916","603421268":"603421921",
    "603421269":"603421925","603421270":"603421927",
    "603421271":"1","603421272":"3","603421273":"1","603421274":"45","603421275":"12",
    "603421276":"603421936","603421277":"603421940","603421278":"603421944",
    "603421279":"603421949","603421280":"603421952","603421281":"603421956",
    "603421282":"603421962","603421283":"603421967","603421284":"603421969",
    "603421285":"603421975","603421286":"603421978","603421287":"603421982",
    "603421288":"603421985","603421289":"603421989","603421290":"603421994",
    "603421291":"603421996","603421292":"6034211001","603421293":"6034211006",
    "603421294":"6034211009","603421295":"6034211014",
    "603421296":"43","603421297":"23","603421298":"25","603421299":"0","603421300":"184"
  },

  // ── 03 Apr Shift 1 · DOMESTIC ──────────────────────────────
  "03Apr_S1_DOM": {
    "347577526":"3475771788","347577527":"3475771791","347577528":"3475771796",
    "347577529":"3475771801","347577530":"3475771804","347577531":"3475771807",
    "347577532":"3475771812","347577533":"3475771817","347577534":"3475771819",
    "347577535":"3475771824","347577536":"3475771829","347577537":"3475771832",
    "347577538":"3475771835","347577539":"3475771838","347577540":"3475771842",
    "347577541":"3475771847","347577542":"3475771850","347577543":"3475771855",
    "347577544":"3475771860","347577545":"3475771862",
    "347577546":"14","347577547":"183","347577548":"120","347577549":"5","347577550":"12",
    "347577551":"3475771874","347577552":"3475771875","347577553":"3475771880",
    "347577554":"3475771885","347577555":"3475771890","347577556":"3475771894",
    "347577557":"3475771897","347577558":"3475771899","347577559":"3475771904",
    "347577560":"3475771908","347577561":"3475771914",
    "347577562":"DROPPED",  // ← full marks for all students
    "347577563":"3475771920","347577564":"3475771925","347577565":"3475771928",
    "347577566":"3475771931","347577567":"3475771938","347577568":"3475771942",
    "347577569":"3475771943","347577570":"3475771950",
    "347577571":"8","347577572":"48","347577573":"1","347577574":"5","347577575":"24",
    "347577576":"3475771958","347577577":"3475771963","347577578":"3475771964",
    "347577579":"3475771970","347577580":"3475771972","347577581":"3475771979",
    "347577582":"3475771982","347577583":"3475771985","347577584":"3475771989",
    "347577585":"3475771993","347577586":"3475771997","347577587":"3475772000",
    "347577588":"3475772007","347577589":"3475772011","347577590":"3475772014",
    "347577591":"3475772019","347577592":"3475772021","347577593":"3475772027",
    "347577594":"3475772028","347577595":"3475772033",
    "347577596":"25","347577597":"2","347577598":"6","347577599":"80","347577600":"109"
  },

  // ── 03 Apr Shift 2 · DOMESTIC ──────────────────────────────
  "03Apr_S2_DOM": {
    "34757776":"347577257","34757777":"347577263","34757778":"347577265",
    "34757779":"347577270","34757780":"347577273","34757781":"347577277",
    "34757782":"347577282","34757783":"347577287","34757784":"347577288",
    "34757785":"347577292","34757786":"347577299","34757787":"347577300",
    "34757788":"347577304","34757789":"347577310","34757790":"347577313",
    "34757791":"347577318","34757792":"347577320","34757793":"347577326",
    "34757794":"347577329","34757795":"347577335",
    // NOTE: "38 OR -38" → we accept both 38 and -38
    "34757796":"239","34757797":"38","34757798":"141","34757799":"128","347577100":"32",
    "347577101":"347577341","347577102":"347577348","347577103":"347577352",
    "347577104":"347577356","347577105":"347577359","347577106":"347577362",
    "347577107":"347577366","347577108":"347577369","347577109":"347577376",
    "347577110":"347577377","347577111":"347577382","347577112":"347577387",
    "347577113":"347577390","347577114":"347577396","347577115":"347577399",
    "347577116":"347577401","347577117":"347577405","347577118":"347577410",
    "347577119":"347577413","347577120":"347577417",
    "347577121":"15","347577122":"8","347577123":"4","347577124":"4","347577125":"2",
    "347577126":"347577427","347577127":"347577430","347577128":"347577434",
    "347577129":"347577438","347577130":"347577443","347577131":"347577448",
    "347577132":"347577451","347577133":"347577456","347577134":"347577459",
    "347577135":"347577463","347577136":"347577468","347577137":"347577470",
    "347577138":"347577474","347577139":"347577479","347577140":"347577485",
    "347577141":"347577489","347577142":"347577493","347577143":"347577495",
    "347577144":"347577500","347577145":"347577504",
    "347577146":"304","347577147":"2500","347577148":"4","347577149":"3","347577150":"8"
  },

  // ── 04 Apr Shift 1 · DOMESTIC ──────────────────────────────
  "04Apr_S1_DOM": {
    "347577151":"347577512","347577152":"347577517","347577153":"347577520",
    "347577154":"347577524","347577155":"347577530","347577156":"347577532",
    "347577157":"347577537","347577158":"347577539","347577159":"347577546",
    "347577160":"347577549","347577161":"347577551","347577162":"347577557",
    "347577163":"347577560","347577164":"347577565","347577165":"347577568",
    "347577166":"347577571","347577167":"347577576","347577168":"347577580",
    "347577169":"347577586","347577170":"347577589",
    "347577171":"22","347577172":"6","347577173":"46","347577174":"3","347577175":"368",
    // NOTE: Q28 → two correct option IDs accepted
    "347577176":"347577597","347577177":"347577601",
    "347577178":"347577604,347577606",
    "347577179":"347577609","347577180":"347577615","347577181":"347577616",
    "347577182":"347577622","347577183":"347577627","347577184":"347577629",
    "347577185":"347577635","347577186":"347577639","347577187":"347577642",
    "347577188":"347577645","347577189":"347577650","347577190":"347577653",
    "347577191":"347577656","347577192":"347577663","347577193":"347577664",
    "347577194":"347577670","347577195":"347577673",
    // NOTE: Q47 → "3.5 OR 4" → we accept both
    "347577196":"45","347577197":"3.5","347577198":"64","347577199":"1","347577200":"10",
    "347577201":"347577684","347577202":"347577687","347577203":"347577690",
    "347577204":"347577693","347577205":"347577700","347577206":"347577704",
    "347577207":"347577708","347577208":"347577712","347577209":"347577714",
    "347577210":"347577717","347577211":"347577723","347577212":"347577727",
    "347577213":"347577731","347577214":"347577735","347577215":"347577740",
    "347577216":"347577744","347577217":"347577747","347577218":"347577751",
    "347577219":"347577756","347577220":"347577758",
    "347577221":"9","347577222":"25","347577223":"20","347577224":"33","347577225":"10"
  },

  // ── 04 Apr Shift 2 · DOMESTIC ──────────────────────────────
  "04Apr_S2_DOM": {
    "603421751":"6034212553","603421752":"6034212557","603421753":"6034212559",
    "603421754":"6034212564","603421755":"6034212568","603421756":"6034212571",
    "603421757":"6034212576","603421758":"6034212582","603421759":"6034212586",
    "603421760":"6034212588","603421761":"6034212592","603421762":"6034212596",
    "603421763":"6034212601","603421764":"6034212604","603421765":"6034212607",
    "603421766":"6034212613","603421767":"6034212617","603421768":"6034212622",
    "603421769":"6034212626","603421770":"6034212628",
    "603421771":"11","603421772":"64","603421773":"2","603421774":"164","603421775":"379",
    "603421776":"6034212637","603421777":"6034212640","603421778":"6034212646",
    "603421779":"6034212651","603421780":"6034212655","603421781":"6034212656",
    "603421782":"6034212663","603421783":"6034212667","603421784":"6034212669",
    "603421785":"6034212674","603421786":"6034212677","603421787":"6034212682",
    "603421788":"6034212686","603421789":"6034212689","603421790":"6034212695",
    "603421791":"6034212698","603421792":"6034212700","603421793":"6034212704",
    "603421794":"6034212708","603421795":"6034212712",
    "603421796":"15","603421797":"6","603421798":"1","603421799":"0","603421800":"32",
    "603421801":"6034212722","603421802":"6034212725","603421803":"6034212731",
    "603421804":"6034212735","603421805":"6034212737","603421806":"6034212743",
    "603421807":"6034212746","603421808":"6034212751","603421809":"6034212754",
    "603421810":"6034212759","603421811":"6034212762","603421812":"6034212766",
    "603421813":"6034212771","603421814":"6034212773","603421815":"6034212777",
    "603421816":"6034212784","603421817":"6034212785","603421818":"6034212792",
    "603421819":"6034212795","603421820":"6034212797",
    "603421821":"3","603421822":"3","603421823":"2","603421824":"63","603421825":"2"
  },

  // ── 07 Apr Shift 1 · DOMESTIC ──────────────────────────────
  "07Apr_S1_DOM": {
    "3475772086":"3475777341","3475772087":"3475777348","3475772088":"3475777351",
    "3475772089":"3475777355","3475772090":"3475777357","3475772091":"3475777361",
    "3475772092":"3475777365","3475772093":"3475777371","3475772094":"3475777374",
    "3475772095":"3475777379","3475772096":"3475777384","3475772097":"3475777387",
    "3475772098":"3475777390","3475772099":"3475777394","3475772100":"3475777399",
    "3475772101":"3475777402","3475772102":"3475777407","3475772103":"3475777412",
    "3475772104":"3475777416","3475772105":"3475777419",
    "3475772106":"13","3475772107":"36","3475772108":"1944","3475772109":"6","3475772110":"8",
    "3475772111":"3475777428","3475772112":"3475777431","3475772113":"3475777435",
    "3475772114":"3475777439","3475772115":"3475777445","3475772116":"3475777446",
    "3475772117":"3475777451","3475772118":"3475777455","3475772119":"3475777458",
    "3475772120":"3475777463","3475772121":"3475777467","3475772122":"3475777470",
    "3475772123":"3475777477","3475772124":"3475777479","3475772125":"3475777484",
    "3475772126":"3475777486","3475772127":"3475777491","3475772128":"3475777495",
    "3475772129":"3475777499","3475772130":"3475777504",
    "3475772131":"199","3475772132":"5","3475772133":"314","3475772134":"5","3475772135":"80",
    "3475772136":"3475777512","3475772137":"3475777518","3475772138":"3475777520",
    "3475772139":"3475777526","3475772140":"3475777529","3475772141":"3475777533",
    "3475772142":"3475777538","3475772143":"3475777541","3475772144":"3475777545",
    "3475772145":"3475777547","3475772146":"3475777551","3475772147":"3475777557",
    "3475772148":"3475777562","3475772149":"3475777563","3475772150":"3475777568",
    "3475772151":"3475777573","3475772152":"3475777577","3475772153":"3475777581",
    "3475772154":"3475777585","3475772155":"3475777590",
    "3475772156":"400","3475772157":"33","3475772158":"2","3475772159":"12","3475772160":"65"
  },

  // ── 07 Apr Shift 2 · DOMESTIC ──────────────────────────────
  "07Apr_S2_DOM": {
    "6034212209":"6034217722","6034212210":"6034217728","6034212211":"6034217729",
    "6034212212":"6034217735","6034212213":"6034217737","6034212214":"6034217742",
    "6034212215":"6034217747","6034212216":"6034217750","6034212217":"6034217754",
    "6034212218":"6034217760","6034212219":"6034217761","6034212220":"6034217768",
    "6034212221":"6034217771","6034212222":"6034217775","6034212223":"6034217777",
    "6034212224":"6034217784","6034212225":"6034217787","6034212226":"6034217790",
    "6034212227":"6034217794","6034212228":"6034217797",
    "6034212229":"34","6034212230":"189","6034212231":"98","6034212232":"19","6034212233":"2",
    "6034212234":"6034217807","6034212235":"6034217813","6034212236":"6034217815",
    "6034212237":"6034217819","6034212238":"6034217825","6034212239":"6034217826",
    "6034212240":"6034217831","6034212241":"6034217834","6034212242":"6034217841",
    "6034212243":"6034217843","6034212244":"6034217846","6034212245":"6034217851",
    "6034212246":"6034217854","6034212247":"6034217859","6034212248":"6034217863",
    "6034212249":"6034217868","6034212250":"6034217872","6034212251":"6034217877",
    "6034212252":"6034217881","6034212253":"6034217885",
    "6034212254":"9","6034212255":"360","6034212256":"1","6034212257":"5","6034212258":"15",
    "6034212259":"6034217893","6034212260":"6034217898","6034212261":"6034217902",
    "6034212262":"6034217905","6034212263":"6034217907","6034212264":"6034217913",
    "6034212265":"6034217916","6034212266":"6034217921","6034212267":"6034217924",
    "6034212268":"6034217929","6034212269":"6034217933","6034212270":"6034217938",
    "6034212271":"6034217941","6034212272":"6034217945","6034212273":"6034217949",
    "6034212274":"6034217951","6034212275":"6034217958","6034212276":"6034217960",
    "6034212277":"6034217963","6034212278":"6034217968",
    "6034212279":"138","6034212280":"48","6034212281":"2","6034212282":"18","6034212283":"7"
  },

  // ── 08 Apr Shift 2 · DOMESTIC ──────────────────────────────
  "08Apr_S2_DOM": {
    "3475772488":"3475778749","3475772489":"3475778753","3475772490":"3475778757",
    "3475772491":"3475778760","3475772492":"3475778763","3475772493":"3475778767",
    "3475772494":"3475778770","3475772495":"3475778776","3475772496":"3475778779",
    "3475772497":"3475778785","3475772498":"3475778788","3475772499":"3475778791",
    "3475772500":"3475778794","3475772501":"3475778800","3475772502":"3475778805",
    "3475772503":"3475778806","3475772504":"3475778811","3475772505":"3475778817",
    "3475772506":"3475778818","3475772507":"3475778822",
    "3475772508":"96","3475772509":"63","3475772510":"30","3475772511":"56","3475772512":"15",
    "3475772513":"3475778833","3475772514":"3475778837","3475772515":"3475778840",
    "3475772516":"3475778845","3475772517":"3475778849","3475772518":"3475778851",
    "3475772519":"3475778856","3475772520":"3475778859","3475772521":"3475778864",
    "3475772522":"3475778867","3475772523":"3475778874","3475772524":"3475778877",
    "3475772525":"3475778881","3475772526":"3475778883","3475772527":"3475778887",
    "3475772528":"3475778891","3475772529":"3475778897","3475772530":"3475778901",
    "3475772531":"3475778906","3475772532":"3475778908",
    "3475772533":"3","3475772534":"40","3475772535":"4","3475772536":"15","3475772537":"2",
    "3475772538":"3475778918","3475772539":"3475778923","3475772540":"3475778925",
    "3475772541":"3475778931",
    "3475772542":"3475778932,3475778935",  // two correct options
    "3475772543":"3475778937","3475772544":"3475778943","3475772545":"3475778946",
    "3475772546":"3475778950","3475772547":"3475778953","3475772548":"3475778956",
    "3475772549":"3475778963","3475772550":"3475778966","3475772551":"3475778971",
    "3475772552":"3475778974","3475772553":"3475778977","3475772554":"3475778981",
    "3475772555":"3475778986","3475772556":"3475778988","3475772557":"3475778993",
    "3475772558":"1","3475772559":"54","3475772560":"98","3475772561":"5","3475772562":"10"
  },

  // ── 02 Apr Shift 1 · INTERNATIONAL ─────────────────────────
  "02Apr_S1_INT": {
    "60342176":"603421256","60342177":"603421262","60342178":"603421264",
    "60342179":"603421271","60342180":"603421274","60342181":"603421277",
    "60342182":"603421283","60342183":"603421284","60342184":"603421291",
    "60342185":"603421293","60342186":"603421299","60342187":"603421301",
    "60342188":"603421307","60342189":"603421309","60342190":"603421314",
    "60342191":"603421317","60342192":"603421321","60342193":"603421326",
    "60342194":"603421329","60342195":"603421335",
    "60342196":"22","60342197":"768","60342198":"8","60342199":"36","603421100":"2477",
    "603421101":"603421342","603421102":"603421348","603421103":"603421350",
    "603421104":"603421353","603421105":"603421359","603421106":"603421363",
    "603421107":"603421368","603421108":"603421372","603421109":"603421373",
    "603421110":"603421378","603421111":"603421383","603421112":"603421385",
    "603421113":"603421392","603421114":"603421394","603421115":"603421400",
    "603421116":"603421404","603421117":"603421405","603421118":"603421409",
    "603421119":"603421413","603421120":"603421419",
    "603421121":"25","603421122":"150","603421123":"3","603421124":"10","603421125":"6",
    "603421126":"603421429","603421127":"603421431","603421128":"603421437",
    "603421129":"603421439","603421130":"603421444","603421131":"603421446",
    "603421132":"603421451","603421133":"603421455","603421134":"603421461",
    "603421135":"603421462","603421136":"603421468","603421137":"603421470",
    "603421138":"603421475","603421139":"603421478","603421140":"603421483",
    "603421141":"603421486","603421142":"603421493","603421143":"603421496",
    "603421144":"603421498","603421145":"603421504",
    "603421146":"6","603421147":"2435","603421148":"74","603421149":"1","603421150":"372"
  },

  // ── 02 Apr Shift 2 · INTERNATIONAL ─────────────────────────
  "02Apr_S2_INT": {
    "603421151":"603421511","603421152":"603421515","603421153":"603421520",
    "603421154":"603421525","603421155":"603421527","603421156":"603421533",
    "603421157":"603421537","603421158":"603421540","603421159":"603421545",
    "603421160":"603421550","603421161":"603421552","603421162":"603421556",
    "603421163":"603421559","603421164":"603421566","603421165":"603421570",
    "603421166":"603421573","603421167":"603421575","603421168":"603421580",
    "603421169":"603421585","603421170":"603421590",
    "603421171":"7","603421172":"441","603421173":"3","603421174":"3","603421175":"21",
    "603421176":"603421599","603421177":"603421603","603421178":"603421606",
    "603421179":"603421609","603421180":"603421613","603421181":"603421617",
    "603421182":"603421620","603421183":"603421624","603421184":"603421631",
    "603421185":"603421635","603421186":"603421637","603421187":"603421642",
    "603421188":"603421646","603421189":"603421648","603421190":"603421654",
    "603421191":"603421659","603421192":"603421661","603421193":"603421666",
    "603421194":"603421670","603421195":"603421672",
    "603421196":"1","603421197":"3","603421198":"1","603421199":"45","603421200":"12",
    "603421201":"603421681","603421202":"603421685","603421203":"603421689",
    "603421204":"603421694","603421205":"603421697","603421206":"603421701",
    "603421207":"603421707","603421208":"603421712","603421209":"603421714",
    "603421210":"603421720","603421211":"603421723","603421212":"603421727",
    "603421213":"603421730","603421214":"603421734","603421215":"603421739",
    "603421216":"603421741","603421217":"603421746","603421218":"603421751",
    "603421219":"603421754","603421220":"603421759",
    "603421221":"43","603421222":"23","603421223":"25","603421224":"0","603421225":"184"
  },

  // ── 03 Apr Shift 1 · INTERNATIONAL ─────────────────────────
  "03Apr_S1_INT": {
    "347577903":"3475773093","347577904":"3475773096","347577905":"3475773101",
    "347577906":"3475773106","347577907":"3475773109","347577908":"3475773112",
    "347577909":"3475773117","347577910":"3475773122","347577911":"3475773124",
    "347577912":"3475773129","347577913":"3475773134","347577914":"3475773137",
    "347577915":"3475773140","347577916":"3475773143","347577917":"3475773147",
    "347577918":"3475773152","347577919":"3475773155","347577920":"3475773160",
    "347577921":"3475773165","347577922":"3475773167",
    "347577923":"14","347577924":"183","347577925":"120","347577926":"5","347577927":"12",
    "347577928":"3475773179","347577929":"3475773180","347577930":"3475773185",
    "347577931":"3475773190","347577932":"3475773195","347577933":"3475773199",
    "347577934":"3475773202","347577935":"3475773204","347577936":"3475773209",
    "347577937":"3475773213","347577938":"3475773219",
    "347577939":"DROPPED",
    "347577940":"3475773225","347577941":"3475773230","347577942":"3475773233",
    "347577943":"3475773236","347577944":"3475773243","347577945":"3475773247",
    "347577946":"3475773248","347577947":"3475773255",
    "347577948":"8","347577949":"48","347577950":"1","347577951":"5","347577952":"24",
    "347577953":"3475773263","347577954":"3475773268","347577955":"3475773269",
    "347577956":"3475773275","347577957":"3475773277","347577958":"3475773284",
    "347577959":"3475773287","347577960":"3475773290","347577961":"3475773294",
    "347577962":"3475773298","347577963":"3475773302","347577964":"3475773305",
    "347577965":"3475773312","347577966":"3475773316","347577967":"3475773319",
    "347577968":"3475773324","347577969":"3475773326","347577970":"3475773332",
    "347577971":"3475773333","347577972":"3475773338",
    "347577973":"25","347577974":"2","347577975":"6","347577976":"80","347577977":"109"
  },

  // ── 03 Apr Shift 2 · INTERNATIONAL ─────────────────────────
  "03Apr_S2_INT": {
    "347577978":"3475773347","347577979":"3475773353","347577980":"3475773355",
    "347577981":"3475773360","347577982":"3475773363","347577983":"3475773367",
    "347577984":"3475773372","347577985":"3475773377","347577986":"3475773378",
    "347577987":"3475773382","347577988":"3475773389","347577989":"3475773390",
    "347577990":"3475773394","347577991":"3475773400","347577992":"3475773403",
    "347577993":"3475773408","347577994":"3475773410","347577995":"3475773416",
    "347577996":"3475773419","347577997":"3475773425",
    "347577998":"239","347577999":"38","3475771000":"141","3475771001":"128","3475771002":"32",
    "3475771003":"3475773431","3475771004":"3475773438","3475771005":"3475773442",
    "3475771006":"3475773446","3475771007":"3475773449","3475771008":"3475773452",
    "3475771009":"3475773456","3475771010":"3475773459","3475771011":"3475773466",
    "3475771012":"3475773467","3475771013":"3475773472","3475771014":"3475773477",
    "3475771015":"3475773480","3475771016":"3475773486","3475771017":"3475773489",
    "3475771018":"3475773491","3475771019":"3475773495","3475771020":"3475773500",
    "3475771021":"3475773503","3475771022":"3475773507",
    "3475771023":"15","3475771024":"8","3475771025":"4","3475771026":"4","3475771027":"2",
    "3475771028":"3475773517","3475771029":"3475773520","3475771030":"3475773524",
    "3475771031":"3475773528","3475771032":"3475773533","3475771033":"3475773538",
    "3475771034":"3475773541","3475771035":"3475773546","3475771036":"3475773549",
    "3475771037":"3475773553","3475771038":"3475773558","3475771039":"3475773560",
    "3475771040":"3475773564","3475771041":"3475773569","3475771042":"3475773575",
    "3475771043":"3475773579","3475771044":"3475773583","3475771045":"3475773585",
    "3475771046":"3475773590","3475771047":"3475773594",
    "3475771048":"304","3475771049":"2500","3475771050":"4","3475771051":"3","3475771052":"8"
  },

  // ── 04 Apr Shift 1 · INTERNATIONAL ─────────────────────────
  "04Apr_S1_INT": {
    "3475771128":"3475773857","3475771129":"3475773862","3475771130":"3475773865",
    "3475771131":"3475773869","3475771132":"3475773875","3475771133":"3475773877",
    "3475771134":"3475773882","3475771135":"3475773884","3475771136":"3475773891",
    "3475771137":"3475773894","3475771138":"3475773896","3475771139":"3475773902",
    "3475771140":"3475773905","3475771141":"3475773910","3475771142":"3475773913",
    "3475771143":"3475773916","3475771144":"3475773921","3475771145":"3475773925",
    "3475771146":"3475773931","3475771147":"3475773934",
    "3475771148":"22","3475771149":"6","3475771150":"46","3475771151":"3","3475771152":"368",
    "3475771153":"3475773942","3475771154":"3475773946",
    "3475771155":"3475773949,3475773951",
    "3475771156":"3475773954","3475771157":"3475773960","3475771158":"3475773961",
    "3475771159":"3475773967","3475771160":"3475773972","3475771161":"3475773974",
    "3475771162":"3475773980","3475771163":"3475773984","3475771164":"3475773987",
    "3475771165":"3475773990","3475771166":"3475773995","3475771167":"3475773998",
    "3475771168":"3475774001","3475771169":"3475774008","3475771170":"3475774009",
    "3475771171":"3475774015","3475771172":"3475774018",
    "3475771173":"45","3475771174":"3.5","3475771175":"64","3475771176":"1","3475771177":"10",
    "3475771178":"3475774029","3475771179":"3475774032","3475771180":"3475774035",
    "3475771181":"3475774038","3475771182":"3475774045","3475771183":"3475774049",
    "3475771184":"3475774053","3475771185":"3475774057","3475771186":"3475774059",
    "3475771187":"3475774062","3475771188":"3475774068","3475771189":"3475774072",
    "3475771190":"3475774076","3475771191":"3475774080","3475771192":"3475774085",
    "3475771193":"3475774089","3475771194":"3475774092","3475771195":"3475774096",
    "3475771196":"3475774101","3475771197":"3475774103",
    "3475771198":"9","3475771199":"25","3475771200":"20","3475771201":"33","3475771202":"10"
  },

  // ── 04 Apr Shift 2 · INTERNATIONAL ─────────────────────────
  "04Apr_S2_INT": {
    "603421826":"6034212808","603421827":"6034212812","603421828":"6034212814",
    "603421829":"6034212819","603421830":"6034212823","603421831":"6034212826",
    "603421832":"6034212831","603421833":"6034212837","603421834":"6034212841",
    "603421835":"6034212843","603421836":"6034212847","603421837":"6034212851",
    "603421838":"6034212856","603421839":"6034212859","603421840":"6034212862",
    "603421841":"6034212868","603421842":"6034212872","603421843":"6034212877",
    "603421844":"6034212881","603421845":"6034212883",
    "603421846":"11","603421847":"64","603421848":"2","603421849":"164","603421850":"379",
    "603421851":"6034212892","603421852":"6034212895","603421853":"6034212901",
    "603421854":"6034212906","603421855":"6034212910","603421856":"6034212911",
    "603421857":"6034212918","603421858":"6034212922","603421859":"6034212924",
    "603421860":"6034212929","603421861":"6034212932","603421862":"6034212937",
    "603421863":"6034212941","603421864":"6034212944","603421865":"6034212950",
    "603421866":"6034212953","603421867":"6034212955","603421868":"6034212959",
    "603421869":"6034212963","603421870":"6034212967",
    "603421871":"15","603421872":"6","603421873":"1","603421874":"0","603421875":"32",
    "603421876":"6034212977","603421877":"6034212980","603421878":"6034212986",
    "603421879":"6034212990","603421880":"6034212992","603421881":"6034212998",
    "603421882":"6034213001","603421883":"6034213006","603421884":"6034213009",
    "603421885":"6034213014","603421886":"6034213017","603421887":"6034213021",
    "603421888":"6034213026","603421889":"6034213028","603421890":"6034213032",
    "603421891":"6034213039","603421892":"6034213040","603421893":"6034213047",
    "603421894":"6034213050","603421895":"6034213052",
    "603421896":"3","603421897":"3","603421898":"2","603421899":"63","603421900":"2"
  },

  // ── 07 Apr Shift 1 · INTERNATIONAL ─────────────────────────
  "07Apr_S1_INT": {
    "3475772161":"3475777596","3475772162":"3475777603","3475772163":"3475777606",
    "3475772164":"3475777610","3475772165":"3475777612","3475772166":"3475777616",
    "3475772167":"3475777620","3475772168":"3475777626","3475772169":"3475777629",
    "3475772170":"3475777634","3475772171":"3475777639","3475772172":"3475777642",
    "3475772173":"3475777645","3475772174":"3475777649","3475772175":"3475777654",
    "3475772176":"3475777657","3475772177":"3475777662","3475772178":"3475777667",
    "3475772179":"3475777671","3475772180":"3475777674",
    "3475772181":"13","3475772182":"36","3475772183":"1944","3475772184":"6","3475772185":"8",
    "3475772186":"3475777683","3475772187":"3475777686","3475772188":"3475777690",
    "3475772189":"3475777694","3475772190":"3475777700","3475772191":"3475777701",
    "3475772192":"3475777706","3475772193":"3475777710","3475772194":"3475777713",
    "3475772195":"3475777718","3475772196":"3475777722","3475772197":"3475777725",
    "3475772198":"3475777732","3475772199":"3475777734","3475772200":"3475777739",
    "3475772201":"3475777741","3475772202":"3475777746","3475772203":"3475777750",
    "3475772204":"3475777754","3475772205":"3475777759",
    "3475772206":"199","3475772207":"5","3475772208":"314","3475772209":"5","3475772210":"80",
    "3475772211":"3475777767","3475772212":"3475777773","3475772213":"3475777775",
    "3475772214":"3475777781","3475772215":"3475777784","3475772216":"3475777788",
    "3475772217":"3475777793","3475772218":"3475777796","3475772219":"3475777800",
    "3475772220":"3475777802","3475772221":"3475777806","3475772222":"3475777812",
    "3475772223":"3475777817","3475772224":"3475777818","3475772225":"3475777823",
    "3475772226":"3475777828","3475772227":"3475777832","3475772228":"3475777836",
    "3475772229":"3475777840","3475772230":"3475777845",
    "3475772231":"400","3475772232":"33","3475772233":"2","3475772234":"12","3475772235":"65"
  },

  // ── 07 Apr Shift 2 · INTERNATIONAL ─────────────────────────
  "07Apr_S2_INT": {
    "6034212359":"6034218232","6034212360":"6034218238","6034212361":"6034218239",
    "6034212362":"6034218245","6034212363":"6034218247","6034212364":"6034218252",
    "6034212365":"6034218257","6034212366":"6034218260","6034212367":"6034218264",
    "6034212368":"6034218270","6034212369":"6034218271","6034212370":"6034218278",
    "6034212371":"6034218281","6034212372":"6034218285","6034212373":"6034218287",
    "6034212374":"6034218294","6034212375":"6034218297","6034212376":"6034218300",
    "6034212377":"6034218304","6034212378":"6034218307",
    "6034212379":"34","6034212380":"189","6034212381":"98","6034212382":"19","6034212383":"2",
    "6034212384":"6034218317","6034212385":"6034218323","6034212386":"6034218325",
    "6034212387":"6034218329","6034212388":"6034218335","6034212389":"6034218336",
    "6034212390":"6034218341","6034212391":"6034218344","6034212392":"6034218351",
    "6034212393":"6034218353","6034212394":"6034218356","6034212395":"6034218361",
    "6034212396":"6034218364","6034212397":"6034218369","6034212398":"6034218373",
    "6034212399":"6034218378","6034212400":"6034218382","6034212401":"6034218387",
    "6034212402":"6034218391","6034212403":"6034218395",
    "6034212404":"9","6034212405":"360","6034212406":"1","6034212407":"5","6034212408":"15",
    "6034212409":"6034218403","6034212410":"6034218408","6034212411":"6034218412",
    "6034212412":"6034218415","6034212413":"6034218417","6034212414":"6034218423",
    "6034212415":"6034218426","6034212416":"6034218431","6034212417":"6034218434",
    "6034212418":"6034218439","6034212419":"6034218443","6034212420":"6034218448",
    "6034212421":"6034218451","6034212422":"6034218455","6034212423":"6034218459",
    "6034212424":"6034218461","6034212425":"6034218468","6034212426":"6034218470",
    "6034212427":"6034218473","6034212428":"6034218478",
    "6034212429":"138","6034212430":"48","6034212431":"2","6034212432":"18","6034212433":"7"
  },

  // ── 08 Apr Shift 2 · INTERNATIONAL ─────────────────────────
  "08Apr_S2_INT": {
    "3475772311":"3475778109","3475772312":"3475778113","3475772313":"3475778117",
    "3475772314":"3475778120","3475772315":"3475778123","3475772316":"3475778127",
    "3475772317":"3475778130","3475772318":"3475778136","3475772319":"3475778139",
    "3475772320":"3475778145","3475772321":"3475778148","3475772322":"3475778151",
    "3475772323":"3475778154","3475772324":"3475778160","3475772325":"3475778165",
    "3475772326":"3475778166","3475772327":"3475778171","3475772328":"3475778177",
    "3475772329":"3475778178","3475772330":"3475778182",
    "3475772331":"96","3475772332":"63","3475772333":"30","3475772334":"56","3475772335":"15",
    "3475772336":"3475778193","3475772337":"3475778197","3475772338":"3475778200",
    "3475772339":"3475778205","3475772340":"3475778209","3475772341":"3475778211",
    "3475772342":"3475778216","3475772343":"3475778219","3475772344":"3475778224",
    "3475772345":"3475778227","3475772346":"3475778234","3475772347":"3475778237",
    "3475772348":"3475778241","3475772349":"3475778243","3475772350":"3475778247",
    "3475772351":"3475778251","3475772352":"3475778257","3475772353":"3475778261",
    "3475772354":"3475778266","3475772355":"3475778268",
    "3475772356":"3","3475772357":"40","3475772358":"4","3475772359":"15","3475772360":"2",
    "3475772361":"3475778278","3475772362":"3475778283","3475772363":"3475778285",
    "3475772364":"3475778291",
    "3475772365":"3475778292,3475778295",
    "3475772366":"3475778297","3475772367":"3475778303","3475772368":"3475778306",
    "3475772369":"3475778310","3475772370":"3475778313","3475772371":"3475778316",
    "3475772372":"3475778323","3475772373":"3475778326","3475772374":"3475778331",
    "3475772375":"3475778334","3475772376":"3475778337","3475772377":"3475778341",
    "3475772378":"3475778346","3475772379":"3475778348","3475772380":"3475778353",
    "3475772381":"1","3475772382":"54","3475772383":"98","3475772384":"5","3475772385":"10"
  }

}; // end SCORE_ANSWER_KEYS


// ── State ─────────────────────────────────────────────────────
const scoreState = {
  // Raw responses from sheet: { questionId: chosenOptionId }
  rawResponses: {},
  // Detected shift key (e.g. "02Apr_S1_DOM")
  detectedShift: null,
};


// ─────────────────────────────────────────────────────────────
// AUTO-DETECT SHIFT FROM RESPONSE SHEET
// Strategy: first question ID found on the sheet is looked up
// across all shift blocks to identify which shift it belongs to.
// This is far more reliable than parsing date strings from HTML.
// ─────────────────────────────────────────────────────────────
function detectShiftByQuestionId(questionIds) {
  for (const qid of questionIds) {
    for (const [shiftKey, keyMap] of Object.entries(SCORE_ANSWER_KEYS)) {
      if (keyMap.hasOwnProperty(qid)) return shiftKey;
    }
  }
  return null;
}

// Friendly label for display
const SHIFT_LABELS = {
  "02Apr_S1_DOM":"02 Apr · Shift 1 · Domestic",  "02Apr_S2_DOM":"02 Apr · Shift 2 · Domestic",
  "03Apr_S1_DOM":"03 Apr · Shift 1 · Domestic",  "03Apr_S2_DOM":"03 Apr · Shift 2 · Domestic",
  "04Apr_S1_DOM":"04 Apr · Shift 1 · Domestic",  "04Apr_S2_DOM":"04 Apr · Shift 2 · Domestic",
  "07Apr_S1_DOM":"07 Apr · Shift 1 · Domestic",  "07Apr_S2_DOM":"07 Apr · Shift 2 · Domestic",
  "08Apr_S2_DOM":"08 Apr · Shift 2 · Domestic",
  "02Apr_S1_INT":"02 Apr · Shift 1 · International","02Apr_S2_INT":"02 Apr · Shift 2 · International",
  "03Apr_S1_INT":"03 Apr · Shift 1 · International","03Apr_S2_INT":"03 Apr · Shift 2 · International",
  "04Apr_S1_INT":"04 Apr · Shift 1 · International","04Apr_S2_INT":"04 Apr · Shift 2 · International",
  "07Apr_S1_INT":"07 Apr · Shift 1 · International","07Apr_S2_INT":"07 Apr · Shift 2 · International",
  "08Apr_S2_INT":"08 Apr · Shift 2 · International",
};


// ─────────────────────────────────────────────────────────────
// RESPONSE SHEET PARSER (FIXED)
//
// Returns: { questionId: chosenOptionId }
//   • questionId   = the 8–14 digit NTA question ID string
//   • chosenOptionId = the option ID the student selected,
//                      OR a numeric string for integer questions,
//                      OR null if not attempted
//
// OLD BUG: used qCounter++ → assigned Q1,Q2... by row order.
//          If sheet had 75 rows but in wrong order, scoring broke.
// FIX:     store { questionId: value } and match against answer
//          key by questionId directly. Order doesn't matter.
// ─────────────────────────────────────────────────────────────
function parseResponseSheetRaw(html) {
  const result = {}; // { questionId: chosenValue | null }

  if (!html || typeof html !== 'string') return result;

  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const rows = Array.from(doc.querySelectorAll('tr'));

    rows.forEach(row => {
      const cells = Array.from(row.querySelectorAll('td, th'))
                        .map(c => c.textContent.replace(/\s+/g,' ').trim());
      const rowStr = cells.join(' | ');

      // Skip pure header rows (no long digit IDs)
      if (/question\s*(no|id|number)/i.test(rowStr) && !/\d{6,}/.test(rowStr)) return;

      // ── Extract the NTA Question ID (8–14 digit number) ──────
      const qIdMatch = rowStr.match(/\b(\d{8,14})\b/);
      if (!qIdMatch) return;
      const questionId = qIdMatch[1];

      // ── Extract chosen option ─────────────────────────────────
      // Case 1: student chose an MCQ option → value is another long ID
      // Case 2: student typed a number for integer type → value is a short number
      // Case 3: student did not attempt → null

      let chosen = null;

      // Look for "Chosen Option" label followed by value in same row
      for (let i = 0; i < cells.length; i++) {
        if (/chosen|selected/i.test(cells[i]) && cells[i+1]) {
          const v = cells[i+1].trim();
          if (v && !/^-+$|^--$|not\s*attempt/i.test(v)) {
            chosen = v;
            break;
          }
        }
      }

      // Fallback: look for long option ID in row (different from question ID)
      if (!chosen) {
        const optMatch = rowStr.match(/(?:chosen|selected)[^|]*\|\s*(\d{6,14})\b/i);
        if (optMatch && optMatch[1] !== questionId) chosen = optMatch[1];
      }

      // Fallback: integer response (short number that's not a question ID)
      if (!chosen) {
        // Last non-empty cell that looks like a number but is short (1-6 digits, possibly decimal/negative)
        for (let i = cells.length - 1; i >= 0; i--) {
          const v = cells[i].trim();
          if (/^-?\d{1,6}(\.\d+)?$/.test(v) && v !== questionId) {
            chosen = v;
            break;
          }
        }
      }

      result[questionId] = chosen || null;
    });

    // Strategy B: if table parsing got nothing, try regex on raw text
    if (Object.keys(result).length === 0) {
      const text = doc.body ? doc.body.textContent : html;
      // Match pairs of long IDs: first=questionId, second=optionId or numeric answer
      const re = /(\d{8,14})\D+?(\d{6,14}|\d{1,6}(?:\.\d+)?)\b/g;
      let m;
      while ((m = re.exec(text)) !== null) {
        const qid = m[1], val = m[2];
        if (!result.hasOwnProperty(qid)) result[qid] = val;
      }
    }

  } catch(e) { /* never crash */ }

  return result;
}


// ─────────────────────────────────────────────────────────────
// SCORING ENGINE (FIXED)
//
// Inputs:
//   rawResponses — { questionId: chosenValue } from parseResponseSheetRaw
//   shiftKey     — one of the keys in SCORE_ANSWER_KEYS
//
// Returns:
//   { score, correct, incorrect, unattempted,
//     physicsScore, chemistryScore, mathsScore,
//     details: [ { qid, position, status, pts, chosen, correct } ] }
//
// Matching rules:
//   • DROPPED → always award +4
//   • Multi-correct (comma-separated) → student's choice must match ANY
//   • Numerical "X OR Y" → stored as primary X; we also accept Y via altAnswers
//   • MCQ → student's optionId must equal correct optionId exactly
//   • Numerical → numeric comparison with ±0.01 tolerance
// ─────────────────────────────────────────────────────────────

// Questions with alternative accepted answers (from PDF notes)
// Key = questionId, value = array of all accepted string values
const ALT_ANSWERS = {
  // 03 Apr S2: "38 OR -38"
  "34757797": ["38","-38"],
  "347577999": ["38","-38"],  // intl version same question
  // 04 Apr S1: "3.5 OR 4"
  "347577197": ["3.5","4"],
  "3475771174": ["3.5","4"],  // intl version
};

function isCorrect(questionId, correctOptionId, chosenValue) {
  if (!chosenValue) return false;
  if (correctOptionId === "DROPPED") return true; // always correct

  const correctVals = correctOptionId.split(',').map(s => s.trim());

  // Check alt answers first
  const alts = ALT_ANSWERS[questionId] || [];
  const allAccepted = [...new Set([...correctVals, ...alts])];

  // Direct string match (covers MCQ option IDs and numeric strings)
  for (const v of allAccepted) {
    if (chosenValue.trim() === v) return true;
  }

  // Numeric comparison (for integer questions where student typed a number)
  const chosenNum = parseFloat(chosenValue);
  for (const v of allAccepted) {
    const correctNum = parseFloat(v);
    if (!isNaN(chosenNum) && !isNaN(correctNum) && Math.abs(chosenNum - correctNum) < 0.01) {
      return true;
    }
  }

  return false;
}

function isNumericalQuestion(correctOptionId) {
  // Numerical questions have a short number answer, not a long NTA option ID
  if (correctOptionId === "DROPPED") return false;
  // If all comma-separated values are short numbers (≤7 chars, not a typical NTA ID)
  const parts = correctOptionId.split(',').map(s => s.trim());
  return parts.every(p => /^-?\d{1,7}(\.\d+)?$/.test(p));
}

function calculateScoreByIds(rawResponses, shiftKey) {
  const answerKey = SCORE_ANSWER_KEYS[shiftKey] || {};
  const questionIds = Object.keys(answerKey);

  let score = 0, correct = 0, incorrect = 0, unattempted = 0;
  let physicsScore = 0, chemistryScore = 0, mathsScore = 0;
  const details = [];

  // Determine section boundaries by position in the key
  // NTA order: Q1-Q25 Physics, Q26-Q50 Chemistry, Q51-Q75 Maths
  const totalQ = questionIds.length; // should be 75

  questionIds.forEach((qid, index) => {
    const position = index + 1; // 1-indexed
    const correctOptionId = answerKey[qid];
    const chosenValue = rawResponses[qid] || null;

    let pts = 0;
    let status = 'unattempted';

    if (correctOptionId === "DROPPED") {
      pts = 4; correct++; status = 'dropped';
    } else if (!chosenValue) {
      unattempted++; status = 'unattempted';
    } else if (isCorrect(qid, correctOptionId, chosenValue)) {
      pts = 4; correct++; status = 'correct';
    } else {
      pts = -1; incorrect++; status = 'wrong';
    }

    score += pts;

    // Section: positions 1-25 = Physics, 26-50 = Chemistry, 51-75 = Maths
    if (position <= 25)       physicsScore   += pts;
    else if (position <= 50)  chemistryScore += pts;
    else                      mathsScore     += pts;

    details.push({
      qid, position, status, pts,
      chosen: chosenValue,
      correctVal: correctOptionId,
      isNumerical: isNumericalQuestion(correctOptionId)
    });
  });

  return { score, correct, incorrect, unattempted, physicsScore, chemistryScore, mathsScore, details };
}


// ─────────────────────────────────────────────────────────────
// APPLY PARSED RESPONSE SHEET (called after parsing HTML/PDF)
// ─────────────────────────────────────────────────────────────
function scoreApplySheet(html) {
  try {
    const rawResponses = parseResponseSheetRaw(html);
    scoreState.rawResponses = rawResponses;

    const questionIds = Object.keys(rawResponses);
    const attempted = Object.values(rawResponses).filter(Boolean).length;

    // Auto-detect shift
    const detectedShift = detectShiftByQuestionId(questionIds);
    scoreState.detectedShift = detectedShift;

    if (detectedShift) {
      const label = SHIFT_LABELS[detectedShift] || detectedShift;
      scoreSetStatus(
        `Parsed ${attempted}/75 responses · Auto-detected: ${label} ✓`,
        attempted > 0 ? 'ok' : 'warn'
      );
      if (attempted > 0) showToast(`Parsed ${attempted} responses · ${label} ✓`, 'success');
    } else {
      scoreSetStatus(
        attempted > 0
          ? `Parsed ${attempted} responses · Shift not auto-detected — select manually`
          : 'No responses found — check file format or enter manually',
        attempted > 0 ? 'warn' : 'warn'
      );
    }

    // Show response indicators in the manual grid (by position in detected key)
    if (detectedShift) {
      const keyQids = Object.keys(SCORE_ANSWER_KEYS[detectedShift]);
      keyQids.forEach((qid, idx) => {
        const pos = idx + 1;
        const ind = document.getElementById('scoreResp_' + pos);
        if (!ind) return;
        const val = rawResponses[qid];
        const isNum = isNumericalQuestion(SCORE_ANSWER_KEYS[detectedShift][qid]);
        // For display: show short number or "●" for MCQ option ID
        ind.textContent = val ? (isNum ? val : '●') : '—';
        ind.className = val ? 'font-mono font-bold text-purple-400' : 'font-mono text-gray-600';
        ind.title = val ? ('Chosen: ' + val) : 'Not attempted';
      });
    }

  } catch(e) {
    scoreSetStatus('Parse error: ' + e.message, 'error');
  }
}


// ─────────────────────────────────────────────────────────────
// MAIN CALCULATE (entry point from "Calculate Score" button)
// ─────────────────────────────────────────────────────────────
function scoreCalculate() {
  const shiftKey = scoreState.detectedShift;

  if (!shiftKey) {
    showToast('Upload your response sheet first — shift could not be detected', '');
    scoreSetStatus('Upload your NTA response sheet HTML/PDF above to auto-detect shift', 'warn');
    return;
  }

  const result = calculateScoreByIds(scoreState.rawResponses, shiftKey);
  const { score, correct, incorrect, unattempted, physicsScore, chemistryScore, mathsScore, details } = result;

  // ── Hero score card ───────────────────────────────────────
  document.getElementById('scoreTotalVal').textContent   = score;
  document.getElementById('scoreTotalCorrect').textContent = correct;
  document.getElementById('scoreTotalWrong').textContent   = incorrect;
  document.getElementById('scoreTotalSkipped').textContent = unattempted;

  // ── Subject cards ─────────────────────────────────────────
  const subjectDefs = [
    { name:'Physics',     score: physicsScore,   range:'Q1–Q25',  color:'#60a5fa', start:0,  end:24  },
    { name:'Chemistry',   score: chemistryScore,  range:'Q26–Q50', color:'#4ade80', start:25, end:49  },
    { name:'Mathematics', score: mathsScore,      range:'Q51–Q75', color:'#fbbf24', start:50, end:74  },
  ];

  const cardsEl = document.getElementById('scoreSubjectCards');
  if (cardsEl) {
    cardsEl.innerHTML = subjectDefs.map(subj => {
      const slice = details.slice(subj.start, subj.end + 1);
      const c = slice.filter(d => d.status === 'correct' || d.status === 'dropped').length;
      const w = slice.filter(d => d.status === 'wrong').length;
      const s = slice.filter(d => d.status === 'unattempted').length;
      const pct = Math.max(0, Math.round(((subj.score + 25) / 125) * 100));
      return `
        <div class="score-subject-card">
          <div class="subject-label" style="color:${subj.color}">${subj.name}</div>
          <div class="text-[10px] text-gray-600 mb-1">${subj.range}</div>
          <div class="font-mono font-bold text-2xl" style="color:${subj.color}">
            ${subj.score}<span class="text-gray-500 text-sm font-normal">/100</span>
          </div>
          <div class="flex gap-3 text-xs mt-1">
            <span class="text-emerald-400">✓ ${c}</span>
            <span class="text-red-400">✗ ${w}</span>
            <span class="text-gray-500">– ${s}</span>
          </div>
          <div class="score-bar-wrap">
            <div class="score-bar" style="width:${pct}%;background:${subj.color}"></div>
          </div>
        </div>`;
    }).join('');
  }

  // ── Question-wise table ───────────────────────────────────
  const tableEl = document.getElementById('scoreQTable');
  if (tableEl) {
    const subjLabels = ['Phy','Phy','Phy','Phy','Phy','Phy','Phy','Phy','Phy','Phy',
                        'Phy','Phy','Phy','Phy','Phy','Phy','Phy','Phy','Phy','Phy',
                        'Phy','Phy','Phy','Phy','Phy',
                        'Che','Che','Che','Che','Che','Che','Che','Che','Che','Che',
                        'Che','Che','Che','Che','Che','Che','Che','Che','Che','Che',
                        'Che','Che','Che','Che','Che',
                        'Mat','Mat','Mat','Mat','Mat','Mat','Mat','Mat','Mat','Mat',
                        'Mat','Mat','Mat','Mat','Mat','Mat','Mat','Mat','Mat','Mat',
                        'Mat','Mat','Mat','Mat','Mat'];
    const colors = { correct:'#4ade80', wrong:'#f87171', unattempted:'#6b7280', dropped:'#a78bfa' };
    const icons  = { correct:'✓', wrong:'✗', unattempted:'—', dropped:'D' };

    tableEl.innerHTML = details.map((d, i) => {
      const displayVal = d.isNumerical
        ? (d.chosen || '—')
        : (d.chosen ? '●' : '—');
      const correctDisplay = d.isNumerical
        ? d.correctVal
        : (d.status === 'wrong' ? '(see key)' : '');
      const ptsLabel = d.status === 'dropped' ? '+4*' : (d.pts > 0 ? '+'+d.pts : d.pts === 0 ? '0' : d.pts);
      return `<div class="score-q-row">
        <span class="score-q-num">Q${d.position}</span>
        <span style="color:var(--muted);font-size:11px">${subjLabels[i]}</span>
        <span style="color:${colors[d.status]};font-weight:700" title="QID: ${d.qid}">
          ${icons[d.status]} ${displayVal}${correctDisplay ? ' → ' + correctDisplay : ''}
        </span>
        <span style="color:${colors[d.status]};font-family:var(--mono);text-align:right">${ptsLabel}</span>
      </div>`;
    }).join('');
  }

  // ── Show results ──────────────────────────────────────────
  const resultsEl = document.getElementById('scoreResults');
  if (resultsEl) {
    resultsEl.classList.remove('hidden');
    resultsEl.scrollIntoView({ behavior:'smooth', block:'nearest' });
  }
  showToast('Score: ' + score + '/300 🎯', 'success');
}


// ─────────────────────────────────────────────────────────────
// FILE / URL HANDLERS (unchanged interface, fixed internals)
// ─────────────────────────────────────────────────────────────
async function scoreFetchUrl() {
  const urlEl = document.getElementById('scoreUrlInput');
  const url = urlEl ? urlEl.value.trim() : '';
  if (!url) { showToast('Paste the response sheet URL first', ''); return; }
  scoreSetStatus('Fetching…', 'loading');
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    scoreApplySheet(await res.text());
  } catch(e) {
    scoreSetStatus('Fetch failed: ' + e.message + ' — try file upload instead.', 'error');
  }
}

function scoreParseFile(input) {
  const file = input ? input.files[0] : null;
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => scoreApplySheet(e.target.result);
  reader.onerror = () => scoreSetStatus('Could not read file.', 'error');
  reader.readAsText(file);
}

function scoreParsePdf(input) {
  const file = input ? input.files[0] : null;
  if (!file) return;
  scoreSetStatus('Reading PDF… (text-mode — HTML upload works better)', 'loading');
  const reader = new FileReader();
  reader.onload = e => scoreApplySheet(e.target.result);
  reader.onerror = () => scoreSetStatus('Could not read PDF.', 'error');
  reader.readAsText(file);
}

function scoreSetStatus(msg, type) {
  const el = document.getElementById('scoreParseStatus');
  if (!el) return;
  el.classList.remove('hidden');
  const colors = { ok:'text-emerald-400', error:'text-red-400', warn:'text-amber-400', loading:'text-purple-400' };
  el.className = 'text-xs text-center mt-2 ' + (colors[type] || 'text-gray-400');
  el.textContent = msg;
}


// ─────────────────────────────────────────────────────────────
// ANSWER KEY GRID INITIALISER
// ─────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', function() {
  const sections = [
    { id:'scoreGridPhysics', start:1,  end:25,  label:'Physics'     },
    { id:'scoreGridChem',    start:26, end:50,  label:'Chemistry'   },
    { id:'scoreGridMath',    start:51, end:75,  label:'Mathematics' },
  ];
  sections.forEach(({ id, start, end }) => {
    const grid = document.getElementById(id);
    if (!grid) return;
    for (let q = start; q <= end; q++) {
      const item = document.createElement('div');
      item.className = 'answer-key-item';
      item.innerHTML = `
        <label>Q${q}</label>
        <span id="scoreResp_${q}" class="font-mono text-gray-600" style="font-size:10px;height:14px;display:block" title="">—</span>`;
      grid.appendChild(item);
    }
  });

  // Drag-and-drop on the HTML drop zone
  const dropZone = document.getElementById('scoreDropZone');
  if (dropZone) {
    dropZone.addEventListener('dragover',  e => { e.preventDefault(); dropZone.classList.add('drag-over'); });
    dropZone.addEventListener('dragleave', ()  => dropZone.classList.remove('drag-over'));
    dropZone.addEventListener('drop', e => {
      e.preventDefault();
      dropZone.classList.remove('drag-over');
      const file = e.dataTransfer.files[0];
      if (file) { const r = new FileReader(); r.onload = ev => scoreApplySheet(ev.target.result); r.readAsText(file); }
    });
  }
});

  // Drag-and-drop
  const dropZone = document.getElementById('scoreDropZone');
  if (dropZone) {
    dropZone.addEventListener('dragover',  e => { e.preventDefault(); dropZone.classList.add('drag-over'); });
    dropZone.addEventListener('dragleave', ()  => dropZone.classList.remove('drag-over'));
    dropZone.addEventListener('drop',      e  => {
      e.preventDefault();
      dropZone.classList.remove('drag-over');
      const file = e.dataTransfer.files[0];
      if (file) { const r = new FileReader(); r.onload = ev => scoreApplySheet(ev.target.result); r.readAsText(file); }
    });
  }
});
