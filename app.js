const STORAGE_KEY = 'rudel_hub_v1';
const TAB_ORDER = ['dashboard', 'notes', 'tasks', 'vocab', 'friends', 'planner'];
const SRS_INTERVALS = [1, 3, 7, 14, 30];

const todayISO = () => new Date().toISOString().slice(0, 10);

const defaultState = {
  settings: { username: 'Nicolas', friendCode: 'RDL-' + Math.floor(1000 + Math.random() * 9000), theme: 'dark', accent: 'blue', compact: false },
  streak: { count: 1, lastDate: todayISO() },
  lists: [
    { id: 'all', name: 'Alle' },
    { id: 'privat', name: 'Privat' },
    { id: 'arbeit', name: 'Arbeit' }
  ],
  friends: [
    { id: 1, name: 'Lukas', handle: '@lukas' },
    { id: 2, name: 'Maya', handle: '@maya' }
  ],
  tasks: [
    { id: 1, listId: 'arbeit', text: 'Pulse Hub v6 auf GitHub Pages prüfen', done: false, priority: 'high', dueDate: todayISO(), sharedWith: [1] },
    { id: 2, listId: 'privat', text: 'Vokabel-Quiz starten (5 Wörter)', done: false, priority: 'medium', dueDate: '', sharedWith: [] }
  ],
  notes: [
    { id: 1, title: 'Willkommen im Rudel', tag: 'Info', color: 'blue', pinned: true, body: '**Neu in v6:**\n- Mehrere **Checklisten** mit Fortschrittsbalken\n- **Markdown-Notizen** mit Farben & Tag-Filtern\n- **Vokabel-Quiz** mit Direkteingabe & CSV-Export', updatedAt: new Date().toISOString(), sharedWith: [1] }
  ],
  vocab: [
    { id: 1, word: 'resilient', translation: 'widerstandsfähig', category: 'Englisch', meaning: 'Fähig, sich nach Rückschlägen schnell wieder zu erholen.', learned: false, srs: { box: 1, intervalDays: 1, dueAt: new Date().toISOString() }, sharedWith: [] },
    { id: 2, word: 'efficient', translation: 'effizient', category: 'Englisch', meaning: 'Mit geringem Aufwand das bestmögliche Ergebnis erzielen.', learned: true, srs: { box: 4, intervalDays: 14, dueAt: new Date(Date.now() + 14 * 86400000).toISOString() }, sharedWith: [1] },
    { id: 3, word: 'sustainable', translation: 'nachhaltig', category: 'Englisch', meaning: 'Langfristig umwelt- und ressourcenschonend.', learned: false, srs: { box: 1, intervalDays: 1, dueAt: new Date().toISOString() }, sharedWith: [] }
  ],
  plan: [
    { id: 1, time: '09:00', duration: 60, title: 'Tagesstart & Übersicht' },
    { id: 2, time: '14:00', duration: 90, title: 'Fokus-Block & Vokabel-Quiz' }
  ]
};

let state = loadState();
let currentTab = 'dashboard';
let activeListId = 'all';
let taskFilter = 'all';
let noteTagFilter = 'all';
let selectedNoteColor = 'default';
let vocabFilter = 'all';
let quizMode = false;
let shareTarget = null;
let editTarget = null;
let lastDeleted = null;
let pendingIncomingShare = null;

// Active Quiz State
let quizSession = { queue: [], index: 0, score: 0, answered: false };

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      if (!nw) return;
      nw.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) {
          showToast('Neue Version verfügbar', () => location.reload(), 'Neu laden');
        }
      });
    });
  }).catch(() => {});
}

function ensureVocabSrs(v) {
  if (!v.srs) {
    v.srs = {
      box: v.learned ? 4 : 1,
      intervalDays: v.learned ? 14 : 1,
      dueAt: v.learned ? new Date(Date.now() + 14 * 86400000).toISOString() : new Date().toISOString()
    };
  }
  return v;
}
function isVocabDue(v) { ensureVocabSrs(v); return new Date(v.srs.dueAt).getTime() <= Date.now(); }

function touchStreak() {
  const today = todayISO();
  if (!state.streak) state.streak = { count: 1, lastDate: today };
  if (state.streak.lastDate === today) return;
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  state.streak.count = state.streak.lastDate === yesterday ? state.streak.count + 1 : 1;
  state.streak.lastDate = today;
  saveState();
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('pulse_hub_v8') || localStorage.getItem('pulse_hub_v6') || localStorage.getItem('pulse_hub_v5') || localStorage.getItem('pulse_hub_v4') || localStorage.getItem('pulse_hub_v3') || localStorage.getItem('pulse_hub_v2');
    if (!raw) return JSON.parse(JSON.stringify(defaultState));
    const parsed = JSON.parse(raw);
    const merged = {
      ...JSON.parse(JSON.stringify(defaultState)),
      ...parsed,
      settings: { ...defaultState.settings, ...(parsed.settings || {}) }
    };
    if (!Array.isArray(merged.lists) || !merged.lists.length) merged.lists = JSON.parse(JSON.stringify(defaultState.lists));
    merged.tasks = (merged.tasks || []).map(t => ({ ...t, listId: t.listId || 'privat' }));
    merged.notes = (merged.notes || []).map(n => ({ ...n, color: n.color || 'default', updatedAt: n.updatedAt || new Date().toISOString() }));
    merged.vocab = (merged.vocab || []).map(ensureVocabSrs);
    merged.plan = (merged.plan || []).map(p => ({ ...p, duration: Number(p.duration) || 60 }));
    return merged;
  } catch {
    return JSON.parse(JSON.stringify(defaultState));
  }
}

function saveState() { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }

function escapeHtml(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderSafeMarkdown(raw) {
  const lines = escapeHtml(raw || '').split(/\r?\n/);
  let html = '';
  let inList = false;
  lines.forEach(line => {
    const trimmed = line.trim();
    if (/^[-*]\s+/.test(trimmed)) {
      if (!inList) { html += '<ul>'; inList = true; }
      html += `<li>${inlineMd(trimmed.replace(/^[-*]\s+/, ''))}</li>`;
    } else {
      if (inList) { html += '</ul>'; inList = false; }
      if (trimmed) html += `<p>${inlineMd(line)}</p>`;
    }
  });
  if (inList) html += '</ul>';
  return html;
}
function inlineMd(s) {
  return s
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
}

function showToast(msg, actionCb = null, actionLabel = 'Rückgängig') {
  const el = document.getElementById('toast');
  const msgEl = document.getElementById('toast-msg');
  const btn = document.getElementById('toast-action');
  msgEl.textContent = msg;
  if (actionCb) {
    btn.textContent = actionLabel;
    btn.classList.remove('hidden');
    btn.onclick = () => { actionCb(); el.classList.add('hidden'); };
  } else {
    btn.classList.add('hidden');
    btn.onclick = null;
  }
  el.classList.remove('hidden');
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.add('hidden'), actionCb ? 4800 : 2400);
}

function applySettings() {
  const s = state.settings;
  document.documentElement.setAttribute('data-theme', s.theme);
  document.documentElement.setAttribute('data-accent', s.accent);
  document.body.classList.toggle('compact', !!s.compact);
  document.getElementById('greeting-name').textContent = s.username || 'User';
  document.getElementById('setting-username').value = s.username || '';
  document.getElementById('setting-compact').checked = !!s.compact;
  document.querySelectorAll('[data-theme-choice]').forEach(btn => btn.classList.toggle('active', btn.dataset.themeChoice === s.theme));
  document.querySelectorAll('[data-accent-choice]').forEach(btn => btn.classList.toggle('active', btn.dataset.accentChoice === s.accent));
}

function updateClock() {
  const now = new Date();
  document.getElementById('live-clock').textContent = now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  document.getElementById('today-date').textContent = now.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
}

const titles = { dashboard: 'Übersicht', notes: 'Notizen', tasks: 'Checklisten', vocab: 'Vokabelbuch', friends: 'Freunde', planner: 'Planer' };

function switchTab(tab, focusId = null) {
  if (!TAB_ORDER.includes(tab)) return;
  currentTab = tab;
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById(`view-${tab}`).classList.add('active');
  document.querySelectorAll('.dock-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.tab === tab));
  document.getElementById('page-title').textContent = titles[tab] || 'Übersicht';
  if (focusId) setTimeout(() => document.getElementById(focusId)?.focus(), 80);
}

document.querySelectorAll('.dock-btn').forEach(btn => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));
document.querySelectorAll('[data-go]').forEach(btn => btn.addEventListener('click', () => switchTab(btn.dataset.go, btn.dataset.focus || null)));

// Keyboard shortcuts
document.addEventListener('keydown', (e) => {
  const tag = (e.target.tagName || '').toLowerCase();
  if (e.key === 'Escape') {
    ['share-modal', 'settings-modal', 'import-vocab-modal', 'edit-modal', 'search-modal', 'incoming-share-modal', 'quiz-modal', 'new-list-modal', 'collab-modal'].forEach(id => {
      document.getElementById(id).classList.add('hidden');
    });
  } else if (e.key === '/' && !['input', 'textarea', 'select'].includes(tag)) {
    e.preventDefault(); openGlobalSearch();
  } else if (e.altKey && ['1','2','3','4','5','6'].includes(e.key)) {
    e.preventDefault(); switchTab(TAB_ORDER[Number(e.key) - 1]);
  }
});

// Mobile swipe gestures
let touchStartX = 0, touchStartY = 0;
const swipeArea = document.getElementById('swipe-area');
swipeArea.addEventListener('touchstart', (e) => {
  if (e.target.closest('input, textarea, select')) return;
  touchStartX = e.changedTouches[0].screenX; touchStartY = e.changedTouches[0].screenY;
}, { passive: true });
swipeArea.addEventListener('touchend', (e) => {
  if (e.target.closest('input, textarea, select')) return;
  const dx = e.changedTouches[0].screenX - touchStartX;
  const dy = e.changedTouches[0].screenY - touchStartY;
  if (Math.abs(dx) > 75 && Math.abs(dy) < 50) {
    const idx = TAB_ORDER.indexOf(currentTab);
    if (dx < 0 && idx < TAB_ORDER.length - 1) switchTab(TAB_ORDER[idx + 1]);
    if (dx > 0 && idx > 0) switchTab(TAB_ORDER[idx - 1]);
  }
}, { passive: true });

function getSharedNames(ids = []) {
  return ids.map(id => state.friends.find(f => f.id === id)?.name).filter(Boolean);
}

function deleteWithUndo(collectionKey, id, label) {
  const arr = state[collectionKey];
  const idx = arr.findIndex(x => x.id === id);
  if (idx === -1) return;
  const item = arr[idx];
  arr.splice(idx, 1);
  saveState(); renderAll();
  lastDeleted = { collectionKey, item, idx };
  showToast(`${label} gelöscht`, () => {
    if (!lastDeleted) return;
    state[lastDeleted.collectionKey].splice(lastDeleted.idx, 0, lastDeleted.item);
    lastDeleted = null; saveState(); renderAll();
  }, 'Rückgängig');
}

function speakText(text, category = '') {
  if (!('speechSynthesis' in window)) { showToast('Sprachausgabe nicht unterstützt'); return; }
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  const cat = (category || '').toLowerCase();
  utter.lang = cat.includes('engl') ? 'en-US' : cat.includes('franz') ? 'fr-FR' : cat.includes('span') ? 'es-ES' : 'de-DE';
  window.speechSynthesis.speak(utter);
}

// Planner conflict helpers
function timeToMinutes(hhmm) { const [h, m] = (hhmm || '00:00').split(':').map(Number); return (h || 0) * 60 + (m || 0); }
function formatEndTime(start, duration) {
  const total = (timeToMinutes(start) + (Number(duration) || 60)) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
function findPlanConflicts(plans) {
  const conflicts = new Set();
  for (let i = 0; i < plans.length; i++) {
    const s1 = timeToMinutes(plans[i].time), e1 = s1 + (Number(plans[i].duration) || 60);
    for (let j = i + 1; j < plans.length; j++) {
      const s2 = timeToMinutes(plans[j].time), e2 = s2 + (Number(plans[j].duration) || 60);
      if (s1 < e2 && s2 < e1) { conflicts.add(plans[i].id); conflicts.add(plans[j].id); }
    }
  }
  return conflicts;
}

// Share Links
function encodeSharePayload(payload) {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let bin = ''; bytes.forEach(b => bin += String.fromCharCode(b));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function decodeSharePayload(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}
function checkIncomingShareHash() {
  if (!location.hash.startsWith('#share=')) return;
  try {
    const data = decodeSharePayload(location.hash.slice(7));
    if (data && data.type === 'rudel_bundle') {
      pendingIncomingShare = data;
      document.getElementById('incoming-share-preview').textContent =
        `Rudel-Paket von ${data.from || 'Freund'}: ${(data.friends||[]).length} Freunde, ${(data.notes||[]).length} Notizen, ${(data.tasks||[]).length} Punkte, ${(data.vocab||[]).length} Vokabeln übernehmen?`;
      document.getElementById('incoming-share-modal').classList.remove('hidden');
    } else if (data && data.type && data.item) {
      pendingIncomingShare = data;
      const preview = data.type === 'task' ? `Checklisten-Punkt: „${data.item.text}“`
        : data.type === 'note' ? `Notiz: „${data.item.title}“`
        : `Vokabel: „${data.item.word} → ${data.item.translation}“`;
      document.getElementById('incoming-share-preview').textContent = `${preview} in dein Pulse Hub übernehmen?`;
      document.getElementById('incoming-share-modal').classList.remove('hidden');
    }
  } catch { showToast('Share-Link ungültig'); }
  finally { history.replaceState(null, '', location.pathname + location.search); }
}
document.getElementById('accept-incoming-share-btn').addEventListener('click', () => {
  if (pendingIncomingShare) {
    if (pendingIncomingShare.type === 'rudel_bundle') {
      const b = pendingIncomingShare;
      (b.friends || []).forEach((f, i) => {
        if (!state.friends.some(x => x.handle === f.handle)) state.friends.push({ ...f, id: Date.now() + i });
      });
      (b.notes || []).forEach((n, i) => state.notes.unshift({ ...n, id: Date.now() + 100 + i }));
      (b.tasks || []).forEach((t, i) => state.tasks.unshift({ ...t, id: Date.now() + 200 + i }));
      (b.vocab || []).forEach((v, i) => state.vocab.unshift(ensureVocabSrs({ ...v, id: Date.now() + 300 + i })));
      logRudelActivity(`Rudel-Paket von ${b.from || 'Freund'} importiert.`);
    } else {
      const { type, item } = pendingIncomingShare;
    const clone = { ...item, id: Date.now(), sharedWith: [] };
    if (type === 'task') state.tasks.unshift(clone);
    if (type === 'note') state.notes.unshift(clone);
    if (type === 'vocab') state.vocab.unshift(ensureVocabSrs(clone));
    }
    saveState(); renderAll(); showToast('Geteilter Inhalt übernommen');
  }
  pendingIncomingShare = null; document.getElementById('incoming-share-modal').classList.add('hidden');
});
['close-incoming-share-btn', 'decline-incoming-share-btn'].forEach(id => {
  document.getElementById(id).addEventListener('click', () => { pendingIncomingShare = null; document.getElementById('incoming-share-modal').classList.add('hidden'); });
});

// Global Search
function openGlobalSearch() {
  document.getElementById('search-modal').classList.remove('hidden');
  const inp = document.getElementById('global-search-input');
  inp.value = ''; renderGlobalSearch(''); setTimeout(() => inp.focus(), 50);
}
document.getElementById('open-search-btn').addEventListener('click', openGlobalSearch);
document.getElementById('close-search-btn').addEventListener('click', () => document.getElementById('search-modal').classList.add('hidden'));
document.getElementById('global-search-input').addEventListener('input', (e) => renderGlobalSearch(e.target.value));

function renderGlobalSearch(rawQuery) {
  const q = rawQuery.trim().toLowerCase();
  const list = document.getElementById('global-search-results');
  list.innerHTML = '';
  if (!q) { list.innerHTML = '<li class="empty-state">Tippe einen Suchbegriff ein...</li>'; return; }
  const hits = [];
  state.notes.forEach(n => { if (n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q) || (n.tag || '').toLowerCase().includes(q)) hits.push({ tab: 'notes', kind: 'Notiz', label: n.title }); });
  state.tasks.forEach(t => { if (t.text.toLowerCase().includes(q)) hits.push({ tab: 'tasks', kind: 'Checkliste', label: t.text }); });
  state.vocab.forEach(v => { if (v.word.toLowerCase().includes(q) || v.translation.toLowerCase().includes(q) || (v.meaning || '').toLowerCase().includes(q)) hits.push({ tab: 'vocab', kind: 'Vokabel', label: `${v.word} → ${v.translation}` }); });
  state.friends.forEach(f => { if (f.name.toLowerCase().includes(q) || f.handle.toLowerCase().includes(q)) hits.push({ tab: 'friends', kind: 'Freund', label: `${f.name} (${f.handle})` }); });
  state.plan.forEach(p => { if (p.title.toLowerCase().includes(q)) hits.push({ tab: 'planner', kind: 'Termin', label: `${p.time} · ${p.title}` }); });
  if (!hits.length) { list.innerHTML = '<li class="empty-state">Keine Treffer gefunden.</li>'; return; }
  hits.slice(0, 18).forEach(h => {
    const li = document.createElement('li'); li.className = 'list-item search-hit';
    const wrap = document.createElement('div'); wrap.className = 'item-meta-wrap';
    const badge = document.createElement('span'); badge.className = 'tag-pill'; badge.style.width = 'fit-content'; badge.textContent = h.kind;
    const text = document.createElement('span'); text.textContent = h.label;
    wrap.append(badge, text); li.appendChild(wrap);
    li.addEventListener('click', () => { document.getElementById('search-modal').classList.add('hidden'); switchTab(h.tab); });
    list.appendChild(li);
  });
}

// MARKDOWN TOOLBAR & NOTE COLOR
document.querySelectorAll('.md-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const ta = document.getElementById('note-body');
    const start = ta.selectionStart, end = ta.selectionEnd;
    const sel = ta.value.slice(start, end) || 'Text';
    const mode = btn.dataset.md;
    const insert = mode === 'bold' ? `**${sel}**` : mode === 'italic' ? `*${sel}*` : mode === 'code' ? `\`${sel}\`` : `\n- ${sel}`;
    ta.value = ta.value.slice(0, start) + insert + ta.value.slice(end);
    ta.focus();
  });
});
document.querySelectorAll('.note-color-dot').forEach(dot => {
  dot.addEventListener('click', () => {
    selectedNoteColor = dot.dataset.ncolor;
    document.querySelectorAll('.note-color-dot').forEach(d => d.classList.toggle('active', d === dot));
  });
});

// NOTES
document.getElementById('note-form').addEventListener('submit', e => {
  e.preventDefault();
  const titleEl = document.getElementById('note-title');
  const tagEl = document.getElementById('note-tag');
  const bodyEl = document.getElementById('note-body');
  const title = titleEl.value.trim(), tag = tagEl.value.trim(), body = bodyEl.value.trim();
  if (!title || !body) return;
  state.notes.unshift({ id: Date.now(), title, tag, color: selectedNoteColor, pinned: false, body, updatedAt: new Date().toISOString(), sharedWith: [] });
  titleEl.value = ''; tagEl.value = ''; bodyEl.value = '';
  touchStreak(); saveState(); renderAll(); showToast('Notiz gespeichert');
});
document.getElementById('note-search').addEventListener('input', () => renderNotes());
function toggleNotePin(id) {
  const n = state.notes.find(x => x.id === id);
  if (n) n.pinned = !n.pinned;
  saveState(); renderNotes(); renderDashboard();
}

// CHECKLISTS / TASKS
document.getElementById('new-list-btn').addEventListener('click', () => {
  document.getElementById('new-list-modal').classList.remove('hidden');
  setTimeout(() => document.getElementById('new-list-name').focus(), 50);
});
document.getElementById('close-new-list-btn').addEventListener('click', () => document.getElementById('new-list-modal').classList.add('hidden'));
document.getElementById('new-list-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = document.getElementById('new-list-name').value.trim();
  if (!name) return;
  const id = 'list_' + Date.now();
  state.lists.push({ id, name });
  activeListId = id;
  document.getElementById('new-list-name').value = '';
  document.getElementById('new-list-modal').classList.add('hidden');
  saveState(); renderTasks(); showToast(`Liste „${name}“ erstellt`);
});
document.getElementById('clear-done-tasks-btn').addEventListener('click', () => {
  const before = state.tasks.length;
  state.tasks = state.tasks.filter(t => !(t.done && (activeListId === 'all' || t.listId === activeListId)));
  const removed = before - state.tasks.length;
  if (!removed) { showToast('Keine erledigten Punkte'); return; }
  saveState(); renderAll(); showToast(`${removed} erledigte entfernt`);
});

document.getElementById('task-form').addEventListener('submit', e => {
  e.preventDefault();
  const input = document.getElementById('task-input');
  const prio = document.getElementById('task-priority').value;
  const dueDate = document.getElementById('task-due').value;
  const text = input.value.trim();
  if (!text) return;
  const listId = activeListId === 'all' ? 'privat' : activeListId;
  state.tasks.unshift({ id: Date.now(), listId, text, done: false, priority: prio, dueDate, sharedWith: [] });
  input.value = ''; document.getElementById('task-due').value = '';
  touchStreak(); saveState(); renderAll(); showToast('Punkt hinzugefügt');
});
document.querySelectorAll('.chip[data-filter]').forEach(chip => {
  chip.addEventListener('click', () => {
    taskFilter = chip.dataset.filter;
    document.querySelectorAll('.chip[data-filter]').forEach(c => c.classList.toggle('active', c === chip));
    renderTasks();
  });
});
function toggleTask(id) {
  const t = state.tasks.find(x => x.id === id);
  if (t) t.done = !t.done;
  touchStreak(); saveState(); renderAll();
}

// VOCABULARY
document.getElementById('vocab-form').addEventListener('submit', e => {
  e.preventDefault();
  const wordEl = document.getElementById('vocab-word');
  const transEl = document.getElementById('vocab-translation');
  const catEl = document.getElementById('vocab-category');
  const meanEl = document.getElementById('vocab-meaning');
  const word = wordEl.value.trim(), translation = transEl.value.trim();
  const category = catEl.value.trim(), meaning = meanEl.value.trim();
  if (!word || !translation) return;
  state.vocab.unshift({
    id: Date.now(), word, translation, category, meaning, learned: false,
    srs: { box: 1, intervalDays: 1, dueAt: new Date().toISOString() }, sharedWith: []
  });
  wordEl.value = ''; transEl.value = ''; catEl.value = ''; meanEl.value = '';
  touchStreak(); saveState(); renderAll(); showToast('Vokabel gespeichert');
});
document.getElementById('vocab-search').addEventListener('input', () => renderVocab());
document.querySelectorAll('.chip[data-vfilter]').forEach(chip => {
  chip.addEventListener('click', () => {
    vocabFilter = chip.dataset.vfilter;
    document.querySelectorAll('.chip[data-vfilter]').forEach(c => c.classList.toggle('active', c === chip));
    renderVocab();
  });
});
document.getElementById('quiz-mode-btn').addEventListener('click', (e) => {
  quizMode = !quizMode;
  e.currentTarget.classList.toggle('active', quizMode);
  e.currentTarget.textContent = quizMode ? 'Verdecken: An' : 'Verdecken: Aus';
  renderVocab();
});
document.getElementById('export-vocab-csv-btn').addEventListener('click', () => {
  const header = 'Wort;Übersetzung;Kategorie;Bedeutung;Box\n';
  const rows = state.vocab.map(v => [v.word, v.translation, v.category || '', (v.meaning || '').replace(/[;\n]/g, ' '), v.srs?.box || 1].join(';')).join('\n');
  const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'pulse-hub-vokabeln.csv'; a.click(); URL.revokeObjectURL(a.href);
  showToast('Vokabelbuch als CSV exportiert');
});

function toggleVocabLearned(id) {
  const v = state.vocab.find(x => x.id === id);
  if (!v) return;
  ensureVocabSrs(v);
  v.learned = !v.learned;
  if (v.learned) {
    v.srs.box = Math.max(3, v.srs.box);
    const days = SRS_INTERVALS[v.srs.box - 1] || 7;
    v.srs.intervalDays = days; v.srs.dueAt = new Date(Date.now() + days * 86400000).toISOString();
    showToast('Als gelernt markiert');
  } else {
    v.srs.box = 1; v.srs.intervalDays = 1; v.srs.dueAt = new Date().toISOString();
    showToast('Wieder auf Offen gesetzt');
  }
  touchStreak(); saveState(); renderAll();
}
function reviewVocab(id, rating) {
  const v = state.vocab.find(x => x.id === id);
  if (!v) return;
  ensureVocabSrs(v);
  if (rating === 'again') { v.srs.box = 1; v.srs.intervalDays = 0; v.srs.dueAt = new Date().toISOString(); v.learned = false; showToast('Box 1 · sofort üben'); }
  else if (rating === 'hard') { v.srs.intervalDays = 1; v.srs.dueAt = new Date(Date.now() + 86400000).toISOString(); showToast('Wiedervorlage: morgen'); }
  else {
    v.srs.box = Math.min(5, v.srs.box + 1);
    const days = SRS_INTERVALS[v.srs.box - 1] || 30;
    v.srs.intervalDays = days; v.srs.dueAt = new Date(Date.now() + days * 86400000).toISOString();
    v.learned = v.srs.box >= 3;
    showToast(`Box ${v.srs.box} · in ${days} ${days === 1 ? 'Tag' : 'Tagen'}`);
  }
  touchStreak(); saveState(); renderAll();
}

// ACTIVE VOCABULARY QUIZ
function startVocabQuiz() {
  const due = state.vocab.filter(isVocabDue);
  const pool = due.length ? due : state.vocab;
  if (!pool.length) { showToast('Füge zuerst Vokabeln hinzu'); return; }
  const shuffled = [...pool].sort(() => Math.random() - 0.5).slice(0, 10);
  quizSession = { queue: shuffled, index: 0, score: 0, answered: false };
  document.getElementById('quiz-modal').classList.remove('hidden');
  renderQuizCard();
}
function renderQuizCard() {
  const q = quizSession.queue[quizSession.index];
  if (!q) {
    showToast(`Quiz fertig: ${quizSession.score}/${quizSession.queue.length} richtig`);
    document.getElementById('quiz-modal').classList.add('hidden');
    return;
  }
  quizSession.answered = false;
  document.getElementById('quiz-counter').textContent = `${quizSession.index + 1} / ${quizSession.queue.length}`;
  document.getElementById('quiz-score').textContent = `${quizSession.score} richtig`;
  document.getElementById('quiz-category').textContent = q.category || 'Allgemein';
  document.getElementById('quiz-word').textContent = q.word;
  document.getElementById('quiz-meaning-hint').textContent = q.meaning || '';
  document.getElementById('quiz-input').value = '';
  document.getElementById('quiz-feedback').className = 'quiz-feedback hidden';
  document.getElementById('quiz-submit-btn').classList.remove('hidden');
  document.getElementById('quiz-reveal-btn').classList.remove('hidden');
  document.getElementById('quiz-next-btn').classList.add('hidden');
  setTimeout(() => document.getElementById('quiz-input').focus(), 50);
}
document.getElementById('open-quiz-modal-btn').addEventListener('click', startVocabQuiz);
document.getElementById('dash-start-quiz-btn').addEventListener('click', startVocabQuiz);
document.getElementById('close-quiz-btn').addEventListener('click', () => document.getElementById('quiz-modal').classList.add('hidden'));
document.getElementById('quiz-tts-btn').addEventListener('click', () => {
  const q = quizSession.queue[quizSession.index];
  if (q) speakText(q.word, q.category);
});
document.getElementById('quiz-answer-form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (quizSession.answered) { quizSession.index++; renderQuizCard(); return; }
  const q = quizSession.queue[quizSession.index];
  const ans = document.getElementById('quiz-input').value.trim().toLowerCase();
  const target = (q.translation || '').trim().toLowerCase();
  if (!ans) return;
  const ok = ans === target;
  const fb = document.getElementById('quiz-feedback');
  if (ok) {
    quizSession.score++;
    fb.textContent = `Richtig! (${q.translation})`;
    fb.className = 'quiz-feedback ok';
    reviewVocab(q.id, 'good');
  } else {
    fb.textContent = `Nicht ganz – Lösung: ${q.translation}`;
    fb.className = 'quiz-feedback err';
    reviewVocab(q.id, 'again');
  }
  quizSession.answered = true;
  document.getElementById('quiz-score').textContent = `${quizSession.score} richtig`;
  document.getElementById('quiz-submit-btn').classList.add('hidden');
  document.getElementById('quiz-reveal-btn').classList.add('hidden');
  document.getElementById('quiz-next-btn').classList.remove('hidden');
});
document.getElementById('quiz-reveal-btn').addEventListener('click', () => {
  const q = quizSession.queue[quizSession.index];
  const fb = document.getElementById('quiz-feedback');
  fb.textContent = `Lösung: ${q.translation}`;
  fb.className = 'quiz-feedback err';
  quizSession.answered = true;
  document.getElementById('quiz-submit-btn').classList.add('hidden');
  document.getElementById('quiz-reveal-btn').classList.add('hidden');
  document.getElementById('quiz-next-btn').classList.remove('hidden');
});
document.getElementById('quiz-next-btn').addEventListener('click', () => { quizSession.index++; renderQuizCard(); });

// Vocab Bulk Import
function parseVocabLines(raw) {
  const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const existing = new Set(state.vocab.map(v => v.word.trim().toLowerCase()));
  const parsed = []; let dupes = 0;
  lines.forEach(line => {
    let parts = [];
    if (line.includes('\t')) parts = line.split('\t');
    else if (line.includes(';')) parts = line.split(';');
    else parts = line.split(/\s+[-–]\s+/);
    parts = parts.map(p => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      if (existing.has(parts[0].toLowerCase())) dupes++;
      else { parsed.push({ word: parts[0], translation: parts[1], meaning: parts.slice(2).join(' - ') }); existing.add(parts[0].toLowerCase()); }
    }
  });
  return { parsed, dupes };
}
document.getElementById('vocab-import-text').addEventListener('input', (e) => {
  const { parsed, dupes } = parseVocabLines(e.target.value);
  document.getElementById('vocab-import-preview').textContent = parsed.length || dupes
    ? `Erkannt: ${parsed.length} neu${dupes ? ` · ${dupes} Duplikate übersprungen` : ''}` : '';
});
document.getElementById('open-vocab-import-btn').addEventListener('click', () => document.getElementById('import-vocab-modal').classList.remove('hidden'));
document.getElementById('close-vocab-import-btn').addEventListener('click', () => document.getElementById('import-vocab-modal').classList.add('hidden'));
document.getElementById('run-vocab-import-btn').addEventListener('click', () => {
  const raw = document.getElementById('vocab-import-text').value.trim();
  if (!raw) return;
  const { parsed, dupes } = parseVocabLines(raw);
  parsed.forEach((p, i) => {
    state.vocab.unshift({
      id: Date.now() + i, word: p.word, translation: p.translation, category: 'Import', meaning: p.meaning,
      learned: false, srs: { box: 1, intervalDays: 1, dueAt: new Date().toISOString() }, sharedWith: []
    });
  });
  document.getElementById('vocab-import-text').value = '';
  document.getElementById('vocab-import-preview').textContent = '';
  document.getElementById('import-vocab-modal').classList.add('hidden');
  touchStreak(); saveState(); renderAll();
  showToast(`${parsed.length} importiert${dupes ? ` (${dupes} Duplikate übersprungen)` : ''}`);
});

// EDIT MODAL
function openEditModal(type, id) {
  editTarget = { type, id };
  const container = document.getElementById('edit-fields');
  container.innerHTML = '';
  const map = { task: state.tasks, note: state.notes, vocab: state.vocab, plan: state.plan };
  const item = map[type].find(x => x.id === id);
  if (!item) return;

  if (type === 'task') {
    container.innerHTML = `<input id="ef-text" type="text" required /><select id="ef-prio"><option value="low">Priorität: Niedrig</option><option value="medium">Priorität: Mittel</option><option value="high">Priorität: Hoch</option></select><input id="ef-due" type="date" aria-label="Fälligkeitsdatum" />`;
    container.querySelector('#ef-text').value = item.text;
    container.querySelector('#ef-prio').value = item.priority || 'medium';
    container.querySelector('#ef-due').value = item.dueDate || '';
  } else if (type === 'note') {
    container.innerHTML = `<input id="ef-title" type="text" placeholder="Titel" required /><input id="ef-tag" type="text" placeholder="Kategorie" /><textarea id="ef-body" rows="5" required></textarea>`;
    container.querySelector('#ef-title').value = item.title;
    container.querySelector('#ef-tag').value = item.tag || '';
    container.querySelector('#ef-body').value = item.body;
  } else if (type === 'vocab') {
    container.innerHTML = `<input id="ef-word" type="text" placeholder="Vokabel" required /><input id="ef-trans" type="text" placeholder="Übersetzung" required /><input id="ef-cat" type="text" placeholder="Kategorie" /><textarea id="ef-mean" rows="2" placeholder="Bedeutung / Beispiel"></textarea>`;
    container.querySelector('#ef-word').value = item.word;
    container.querySelector('#ef-trans').value = item.translation;
    container.querySelector('#ef-cat').value = item.category || '';
    container.querySelector('#ef-mean').value = item.meaning || '';
  } else if (type === 'plan') {
    container.innerHTML = `<input id="ef-time" type="time" required /><input id="ef-dur" type="number" min="5" max="720" step="5" required /><input id="ef-title" type="text" placeholder="Termin" required />`;
    container.querySelector('#ef-time').value = item.time;
    container.querySelector('#ef-dur').value = item.duration || 60;
    container.querySelector('#ef-title').value = item.title;
  }
  document.getElementById('edit-modal').classList.remove('hidden');
}
document.getElementById('close-edit-btn').addEventListener('click', () => { document.getElementById('edit-modal').classList.add('hidden'); editTarget = null; });
document.getElementById('edit-form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (!editTarget) return;
  const { type, id } = editTarget;
  const map = { task: state.tasks, note: state.notes, vocab: state.vocab, plan: state.plan };
  const item = map[type].find(x => x.id === id);
  if (!item) return;
  if (type === 'task') { item.text = document.getElementById('ef-text').value.trim(); item.priority = document.getElementById('ef-prio').value; item.dueDate = document.getElementById('ef-due').value; }
  else if (type === 'note') { item.title = document.getElementById('ef-title').value.trim(); item.tag = document.getElementById('ef-tag').value.trim(); item.body = document.getElementById('ef-body').value.trim(); item.updatedAt = new Date().toISOString(); }
  else if (type === 'vocab') { item.word = document.getElementById('ef-word').value.trim(); item.translation = document.getElementById('ef-trans').value.trim(); item.category = document.getElementById('ef-cat').value.trim(); item.meaning = document.getElementById('ef-mean').value.trim(); }
  else if (type === 'plan') { item.time = document.getElementById('ef-time').value; item.duration = Math.max(5, Number(document.getElementById('ef-dur').value) || 60); item.title = document.getElementById('ef-title').value.trim(); state.plan.sort((a, b) => a.time.localeCompare(b.time)); }
  saveState(); renderAll(); document.getElementById('edit-modal').classList.add('hidden'); editTarget = null; showToast('Gespeichert');
});

// FRIENDS
document.getElementById('friend-form').addEventListener('submit', e => {
  e.preventDefault();
  const nameEl = document.getElementById('friend-name'), handleEl = document.getElementById('friend-handle');
  const name = nameEl.value.trim(), handle = handleEl.value.trim() || `@${name.toLowerCase().replace(/\s+/g, '')}`;
  if (!name) return;
  state.friends.push({ id: Date.now(), name, handle, status: 'online', note: '' });
  logRudelActivity(`${name} (${handle}) ist dem Rudel beigetreten.`);
  nameEl.value = ''; handleEl.value = ''; saveState(); renderAll(); showToast(`${name} hinzugefügt`);
});
function deleteFriend(id) {
  state.friends = state.friends.filter(f => f.id !== id);
  ['tasks', 'notes', 'vocab'].forEach(key => state[key].forEach(item => { if (item.sharedWith) item.sharedWith = item.sharedWith.filter(fid => fid !== id); }));
  saveState(); renderAll();
}

// PLANNER
document.getElementById('plan-form').addEventListener('submit', e => {
  e.preventDefault();
  const time = document.getElementById('plan-time').value;
  const duration = Math.max(5, Number(document.getElementById('plan-duration').value) || 60);
  const titleEl = document.getElementById('plan-title');
  const title = titleEl.value.trim();
  if (!time || !title) return;
  state.plan.push({ id: Date.now(), time, duration, title });
  state.plan.sort((a, b) => a.time.localeCompare(b.time));
  titleEl.value = ''; saveState(); renderAll(); showToast('Termin geplant');
});

// SHARE MODAL
function openShareModal(type, id) {
  const map = { task: state.tasks, note: state.notes, vocab: state.vocab };
  const item = map[type].find(x => x.id === id);
  if (!item) return;
  shareTarget = { type, id };
  document.getElementById('share-item-preview').textContent =
    type === 'task' ? `Checklisten-Punkt: „${item.text}“` : type === 'note' ? `Notiz: „${item.title}“` : `Vokabel: „${item.word} → ${item.translation}“`;
  const container = document.getElementById('share-friends-checkboxes');
  container.innerHTML = '';
  const current = item.sharedWith || [];
  if (!state.friends.length) container.innerHTML = '<p class="muted-small">Keine Freunde angelegt – du kannst unten einen Share-Link kopieren.</p>';
  else {
    state.friends.forEach(f => {
      const label = document.createElement('label'); label.className = 'share-option';
      const span = document.createElement('span'); span.textContent = `${f.name} (${f.handle})`;
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.value = f.id; cb.checked = current.includes(f.id);
      label.append(span, cb); container.appendChild(label);
    });
  }
  document.getElementById('share-modal').classList.remove('hidden');
}
document.getElementById('close-share-btn').addEventListener('click', () => { document.getElementById('share-modal').classList.add('hidden'); shareTarget = null; });
document.getElementById('save-share-btn').addEventListener('click', () => {
  if (!shareTarget) return;
  const checked = Array.from(document.querySelectorAll('#share-friends-checkboxes input:checked')).map(cb => Number(cb.value));
  const map = { task: state.tasks, note: state.notes, vocab: state.vocab };
  const item = map[shareTarget.type].find(x => x.id === shareTarget.id);
  if (item) { item.sharedWith = checked; saveState(); renderAll(); showToast(checked.length ? 'Erfolgreich geteilt' : 'Freigabe entfernt'); }
  document.getElementById('share-modal').classList.add('hidden'); shareTarget = null;
});
document.getElementById('copy-share-link-btn').addEventListener('click', async () => {
  if (!shareTarget) return;
  const map = { task: state.tasks, note: state.notes, vocab: state.vocab };
  const item = map[shareTarget.type].find(x => x.id === shareTarget.id);
  if (!item) return;
  const url = `${location.origin}${location.pathname}#share=${encodeSharePayload({ type: shareTarget.type, item })}`;
  try { await navigator.clipboard.writeText(url); showToast('Share-Link kopiert'); }
  catch { prompt('Share-Link kopieren:', url); }
});

// SETTINGS
document.getElementById('open-settings-btn').addEventListener('click', () => document.getElementById('settings-modal').classList.remove('hidden'));
document.getElementById('close-settings-btn').addEventListener('click', () => document.getElementById('settings-modal').classList.add('hidden'));
document.getElementById('setting-username').addEventListener('input', (e) => { state.settings.username = e.target.value.trim() || 'User'; saveState(); ensureFriendCode();
applySettings(); });
document.querySelectorAll('[data-theme-choice]').forEach(btn => btn.addEventListener('click', () => { state.settings.theme = btn.dataset.themeChoice; saveState(); ensureFriendCode();
applySettings(); }));
document.querySelectorAll('[data-accent-choice]').forEach(btn => btn.addEventListener('click', () => { state.settings.accent = btn.dataset.accentChoice; saveState(); ensureFriendCode();
applySettings(); }));
document.getElementById('setting-compact').addEventListener('change', (e) => { state.settings.compact = e.target.checked; saveState(); ensureFriendCode();
applySettings(); });
document.getElementById('export-data-btn').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'pulse-hub-backup.json'; a.click(); URL.revokeObjectURL(a.href);
  showToast('Backup heruntergeladen');
});
document.getElementById('import-data-input').addEventListener('change', (e) => {
  const file = e.target.files?.[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(reader.result);
      const validArrays = ['tasks', 'notes', 'vocab', 'friends', 'plan'].every(k => !parsed[k] || Array.isArray(parsed[k]));
      if (!validArrays) throw new Error('Invalid schema');
      state = { ...JSON.parse(JSON.stringify(defaultState)), ...parsed, settings: { ...defaultState.settings, ...(parsed.settings || {}) } };
      state.vocab = state.vocab.map(ensureVocabSrs);
      state.plan = state.plan.map(p => ({ ...p, duration: Number(p.duration) || 60 }));
      saveState(); ensureFriendCode();
applySettings(); renderAll();
      document.getElementById('settings-modal').classList.add('hidden');
      showToast('Backup erfolgreich geladen');
    } catch { showToast('Ungültige Backup-Datei'); }
  };
  reader.readAsText(file); e.target.value = '';
});
document.getElementById('reset-data-btn').addEventListener('click', () => {
  if (!confirm('Alle gespeicherten Daten wirklich zurücksetzen?')) return;
  state = JSON.parse(JSON.stringify(defaultState));
  saveState(); ensureFriendCode();
applySettings(); renderAll();
  document.getElementById('settings-modal').classList.add('hidden');
  showToast('Daten zurückgesetzt');
});

['share-modal', 'settings-modal', 'import-vocab-modal', 'edit-modal', 'search-modal', 'incoming-share-modal', 'quiz-modal', 'new-list-modal', 'collab-modal'].forEach(id => {
  document.getElementById(id).addEventListener('click', (e) => { if (e.target.id === id) e.target.classList.add('hidden'); });
});

// RENDERERS
function renderDashboard() {
  const openTasks = state.tasks.filter(t => !t.done);
  const totalTasks = state.tasks.length;
  const taskPct = totalTasks ? Math.round(((totalTasks - openTasks.length) / totalTasks) * 100) : 0;
  const pinnedNotes = state.notes.filter(n => n.pinned).length;
  const dueVocab = state.vocab.filter(isVocabDue).length;
  const learnedVocab = state.vocab.filter(v => v.learned).length;
  const vocabPct = state.vocab.length ? Math.round((learnedVocab / state.vocab.length) * 100) : 0;
  const sharedCount = ['tasks', 'notes', 'vocab'].reduce((sum, k) => sum + state[k].filter(x => (x.sharedWith || []).length > 0).length, 0);

  document.getElementById('stat-tasks').textContent = openTasks.length;
  document.getElementById('stat-tasks-bar').style.width = `${taskPct}%`;
  document.getElementById('stat-notes').textContent = state.notes.length;
  document.getElementById('stat-notes-pinned').textContent = `${pinnedNotes} angepinnt`;
  document.getElementById('stat-vocab-due').textContent = dueVocab;
  document.getElementById('stat-vocab-bar').style.width = `${vocabPct}%`;
  document.getElementById('stat-vocab-pct').textContent = `${vocabPct}%`;
  document.getElementById('stat-vocab-total').textContent = `${learnedVocab}/${state.vocab.length} gelernt`;
  document.getElementById('shared-badge').textContent = `${sharedCount} geteilt`;
  const sc = state.streak?.count || 1;
  document.getElementById('streak-badge').textContent = `${sc} ${sc === 1 ? 'Tag' : 'Tage'} Streak`;

  const dashTasks = document.getElementById('dash-tasks-list');
  dashTasks.innerHTML = '';
  const topTasks = openTasks.slice(0, 3);
  if (!topTasks.length) dashTasks.innerHTML = '<li class="empty-state">Alle Checklisten-Punkte erledigt.</li>';
  else topTasks.forEach(t => dashTasks.appendChild(createTaskElement(t)));

  const dashPlan = document.getElementById('dash-plan-list');
  dashPlan.innerHTML = '';
  const conflicts = findPlanConflicts(state.plan);
  const topPlan = state.plan.slice(0, 3);
  if (!topPlan.length) dashPlan.innerHTML = '<li class="empty-state">Noch keine Termine für heute.</li>';
  else topPlan.forEach(p => dashPlan.appendChild(createPlanElement(p, conflicts.has(p.id))));
}

const prioLabels = { high: 'Hoch', medium: 'Mittel', low: 'Niedrig' };

function createTaskElement(t) {
  const li = document.createElement('li'); li.className = 'list-item';
  const left = document.createElement('div'); left.className = 'list-item-left';
  const check = document.createElement('button');
  check.className = `check-btn ${t.done ? 'done' : ''}`;
  check.textContent = t.done ? '✓' : '';
  check.addEventListener('click', () => toggleTask(t.id));

  const wrap = document.createElement('div'); wrap.className = 'item-meta-wrap';
  const span = document.createElement('span'); span.className = `item-text ${t.done ? 'done' : ''}`; span.textContent = t.text;
  wrap.appendChild(span);

  const meta = document.createElement('div'); meta.className = 'meta-row';
  const prio = t.priority || 'medium';
  const pBadge = document.createElement('span'); pBadge.className = `prio-badge prio-${prio}`; pBadge.textContent = prioLabels[prio] || 'Mittel';
  meta.appendChild(pBadge);

  const listObj = state.lists.find(l => l.id === t.listId);
  if (listObj && activeListId === 'all') {
    const lTag = document.createElement('span'); lTag.className = 'tag-pill'; lTag.textContent = listObj.name;
    meta.appendChild(lTag);
  }
  if (t.dueDate) {
    const dBadge = document.createElement('span');
    const today = todayISO();
    const isOverdue = !t.done && t.dueDate < today;
    const isToday = t.dueDate === today;
    dBadge.className = `due-badge ${isOverdue ? 'overdue' : isToday ? 'today' : ''}`;
    dBadge.textContent = isToday ? 'Heute' : isOverdue ? `Überfällig (${t.dueDate})` : t.dueDate;
    meta.appendChild(dBadge);
  }
  const sharedNames = getSharedNames(t.sharedWith);
  if (sharedNames.length) { const tag = document.createElement('span'); tag.className = 'shared-tag'; tag.textContent = `Geteilt: ${sharedNames.join(', ')}`; meta.appendChild(tag); }
  wrap.appendChild(meta); left.append(check, wrap);

  const actions = document.createElement('div'); actions.className = 'item-actions';
  const editBtn = document.createElement('button'); editBtn.className = 'action-icon-btn'; editBtn.title = 'Bearbeiten'; editBtn.textContent = '✎'; editBtn.addEventListener('click', () => openEditModal('task', t.id));
  const shareBtn = document.createElement('button'); shareBtn.className = 'action-icon-btn'; shareBtn.title = 'Teilen'; shareBtn.textContent = '↗'; shareBtn.addEventListener('click', () => openShareModal('task', t.id));
  const del = document.createElement('button'); del.className = 'delete-btn'; del.textContent = '×'; del.addEventListener('click', () => deleteWithUndo('tasks', t.id, 'Punkt'));
  actions.append(editBtn, shareBtn, del); li.append(left, actions);
  return li;
}

function renderTasks() {
  const tabsEl = document.getElementById('checklist-tabs');
  tabsEl.innerHTML = '';
  state.lists.forEach(l => {
    const btn = document.createElement('button');
    btn.className = `chip ${activeListId === l.id ? 'active' : ''}`;
    btn.textContent = l.name;
    btn.addEventListener('click', () => { activeListId = l.id; renderTasks(); });
    tabsEl.appendChild(btn);
  });

  const scoped = activeListId === 'all' ? state.tasks : state.tasks.filter(t => t.listId === activeListId);
  const doneCount = scoped.filter(t => t.done).length;
  const pct = scoped.length ? Math.round((doneCount / scoped.length) * 100) : 0;
  const listObj = state.lists.find(l => l.id === activeListId);
  document.getElementById('active-list-name').textContent = listObj ? listObj.name : 'Alle';
  document.getElementById('active-list-pct').textContent = `${doneCount}/${scoped.length} (${pct}%)`;
  document.getElementById('active-list-bar').style.width = `${pct}%`;

  const list = document.getElementById('task-list');
  list.innerHTML = '';
  const today = todayISO();
  const filtered = scoped.filter(t => {
    if (taskFilter === 'open') return !t.done;
    if (taskFilter === 'done') return t.done;
    if (taskFilter === 'high') return (t.priority || 'medium') === 'high';
    if (taskFilter === 'today') return t.dueDate === today;
    if (taskFilter === 'shared') return (t.sharedWith || []).length > 0;
    return true;
  });
  if (!filtered.length) { list.innerHTML = '<li class="empty-state">Keine Punkte in dieser Ansicht.</li>'; return; }
  filtered.forEach(t => list.appendChild(createTaskElement(t)));
}

function renderNotes() {
  const tagRow = document.getElementById('note-tag-filters');
  const tags = Array.from(new Set(state.notes.map(n => n.tag).filter(Boolean)));
  tagRow.innerHTML = '';
  ['all', ...tags].forEach(tg => {
    const b = document.createElement('button');
    b.className = `chip ${noteTagFilter === tg ? 'active' : ''}`;
    b.textContent = tg === 'all' ? 'Alle' : tg;
    b.addEventListener('click', () => { noteTagFilter = tg; renderNotes(); });
    tagRow.appendChild(b);
  });

  const grid = document.getElementById('notes-grid');
  const query = document.getElementById('note-search').value.trim().toLowerCase();
  grid.innerHTML = '';
  const filtered = state.notes
    .filter(n => {
      if (noteTagFilter !== 'all' && n.tag !== noteTagFilter) return false;
      return n.title.toLowerCase().includes(query) || n.body.toLowerCase().includes(query) || (n.tag || '').toLowerCase().includes(query);
    })
    .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));

  if (!filtered.length) { grid.innerHTML = '<p class="empty-state">Keine Notizen gefunden.</p>'; return; }
  filtered.forEach(n => {
    const card = document.createElement('article');
    card.className = `glass-card note-card ${n.pinned ? 'is-pinned' : ''} nc-${n.color || 'default'}`;
    const head = document.createElement('div'); head.className = 'note-card-head';
    const h3 = document.createElement('h3'); h3.textContent = n.title;

    const actions = document.createElement('div'); actions.className = 'item-actions';
    const pinBtn = document.createElement('button'); pinBtn.className = `action-icon-btn ${n.pinned ? 'active-pin' : ''}`; pinBtn.title = n.pinned ? 'Lösen' : 'Anpinnen'; pinBtn.textContent = '★'; pinBtn.addEventListener('click', () => toggleNotePin(n.id));
    const editBtn = document.createElement('button'); editBtn.className = 'action-icon-btn'; editBtn.title = 'Bearbeiten'; editBtn.textContent = '✎'; editBtn.addEventListener('click', () => openEditModal('note', n.id));
    const shareBtn = document.createElement('button'); shareBtn.className = 'action-icon-btn'; shareBtn.title = 'Teilen'; shareBtn.textContent = '↗'; shareBtn.addEventListener('click', () => openShareModal('note', n.id));
    const del = document.createElement('button'); del.className = 'delete-btn'; del.textContent = '×'; del.addEventListener('click', () => deleteWithUndo('notes', n.id, 'Notiz'));
    const collabBtn = document.createElement('button'); collabBtn.className = 'action-icon-btn'; collabBtn.title = 'Gemeinsam bearbeiten'; collabBtn.textContent = '👥'; collabBtn.addEventListener('click', () => openCollabModal(n.id));
    actions.append(pinBtn, collabBtn, editBtn, shareBtn, del);
    head.append(h3, actions);

    const bodyDiv = document.createElement('div');
    bodyDiv.className = 'note-rendered';
    bodyDiv.innerHTML = renderSafeMarkdown(n.body);
    card.append(head, bodyDiv);

    const footer = document.createElement('div'); footer.className = 'note-footer';
    const meta = document.createElement('div'); meta.className = 'meta-row';
    if (n.tag) { const tPill = document.createElement('span'); tPill.className = 'tag-pill'; tPill.textContent = n.tag; meta.appendChild(tPill); }
    const sharedNames = getSharedNames(n.sharedWith);
    if (sharedNames.length) { const tag = document.createElement('span'); tag.className = 'shared-tag'; tag.textContent = `Geteilt: ${sharedNames.join(', ')}`; meta.appendChild(tag); }
    const dateSpan = document.createElement('span'); dateSpan.className = 'muted-small';
    dateSpan.textContent = n.updatedAt ? new Date(n.updatedAt).toLocaleDateString('de-DE') : '';
    footer.append(meta, dateSpan);
    card.appendChild(footer);
    grid.appendChild(card);
  });
}

function renderVocab() {
  const grid = document.getElementById('vocab-grid');
  const query = document.getElementById('vocab-search').value.trim().toLowerCase();
  grid.innerHTML = '';
  const filtered = state.vocab.filter(v => {
    ensureVocabSrs(v);
    const matchText = v.word.toLowerCase().includes(query) || v.translation.toLowerCase().includes(query) || (v.category || '').toLowerCase().includes(query) || (v.meaning || '').toLowerCase().includes(query);
    if (!matchText) return false;
    if (vocabFilter === 'due') return isVocabDue(v);
    if (vocabFilter === 'learned') return !!v.learned;
    if (vocabFilter === 'shared') return (v.sharedWith || []).length > 0;
    return true;
  });
  if (!filtered.length) { grid.innerHTML = '<p class="empty-state">Keine Vokabeln gefunden.</p>'; return; }
  filtered.forEach(v => {
    const due = isVocabDue(v);
    const card = document.createElement('article');
    card.className = `glass-card vocab-card ${quizMode ? 'hidden-answer' : ''} ${v.learned ? 'is-learned' : ''}`;
    const head = document.createElement('div'); head.className = 'note-card-head';
    const word = document.createElement('span'); word.className = 'vocab-word'; word.textContent = v.word;

    const actions = document.createElement('div'); actions.className = 'item-actions';
    const learnBtn = document.createElement('button'); learnBtn.className = `action-icon-btn ${v.learned ? 'learned-active' : ''}`; learnBtn.title = v.learned ? 'Als offen markieren' : 'Als gelernt markieren'; learnBtn.textContent = '✓'; learnBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleVocabLearned(v.id); });
    const ttsBtn = document.createElement('button'); ttsBtn.className = 'action-icon-btn'; ttsBtn.title = 'Vorlesen'; ttsBtn.textContent = '🔊'; ttsBtn.addEventListener('click', (e) => { e.stopPropagation(); speakText(v.word, v.category); });
    const editBtn = document.createElement('button'); editBtn.className = 'action-icon-btn'; editBtn.title = 'Bearbeiten'; editBtn.textContent = '✎'; editBtn.addEventListener('click', (e) => { e.stopPropagation(); openEditModal('vocab', v.id); });
    const shareBtn = document.createElement('button'); shareBtn.className = 'action-icon-btn'; shareBtn.title = 'Teilen'; shareBtn.textContent = '↗'; shareBtn.addEventListener('click', (e) => { e.stopPropagation(); openShareModal('vocab', v.id); });
    const del = document.createElement('button'); del.className = 'delete-btn'; del.textContent = '×'; del.addEventListener('click', (e) => { e.stopPropagation(); deleteWithUndo('vocab', v.id, 'Vokabel'); });
    actions.append(learnBtn, ttsBtn, editBtn, shareBtn, del);
    head.append(word, actions);

    const trans = document.createElement('span'); trans.className = 'vocab-translation'; trans.textContent = v.translation;
    card.append(head, trans);
    if (v.meaning) { const mean = document.createElement('p'); mean.className = 'vocab-meaning'; mean.textContent = v.meaning; card.appendChild(mean); }

    const meta = document.createElement('div'); meta.className = 'meta-row';
    const srsPill = document.createElement('span'); srsPill.className = `srs-pill ${due ? 'due' : ''}`;
    srsPill.textContent = due ? `Box ${v.srs.box} · fällig` : `Box ${v.srs.box} · ${v.srs.intervalDays}T`;
    meta.appendChild(srsPill);
    if (v.category) { const cPill = document.createElement('span'); cPill.className = 'tag-pill'; cPill.textContent = v.category; meta.appendChild(cPill); }
    const sharedNames = getSharedNames(v.sharedWith);
    if (sharedNames.length) { const sTag = document.createElement('span'); sTag.className = 'shared-tag'; sTag.textContent = `Geteilt: ${sharedNames.join(', ')}`; meta.appendChild(sTag); }
    card.appendChild(meta);

    const srsRow = document.createElement('div'); srsRow.className = 'srs-actions';
    [['again', 'Nochmal'], ['hard', 'Schwer'], ['good', 'Gut']].forEach(([rating, label]) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = `srs-btn ${rating}`; b.textContent = label;
      b.addEventListener('click', (e) => { e.stopPropagation(); reviewVocab(v.id, rating); });
      srsRow.appendChild(b);
    });
    card.appendChild(srsRow);
    if (quizMode) { card.title = 'Antippen zum Aufdecken'; card.addEventListener('click', () => card.classList.toggle('hidden-answer')); }
    grid.appendChild(card);
  });
}


const FRIEND_STATUSES = ['online', 'focus', 'away'];
const FRIEND_STATUS_LABELS = { online: 'Aktiv', focus: 'Im Fokus', away: 'Unterwegs' };

function logRudelActivity(text) {
  if (!Array.isArray(state.activity)) state.activity = [];
  state.activity.unshift({ id: Date.now() + Math.random(), text, at: new Date().toISOString() });
  state.activity = state.activity.slice(0, 30);
}

function cycleFriendStatus(id) {
  const f = state.friends.find(x => x.id === id);
  if (!f) return;
  const idx = FRIEND_STATUSES.indexOf(f.status || 'online');
  f.status = FRIEND_STATUSES[(idx + 1) % FRIEND_STATUSES.length];
  logRudelActivity(`${f.name} ist jetzt „${FRIEND_STATUS_LABELS[f.status]}“.`);
  saveState();
  renderFriends();
}

function updateFriendNote(id, value) {
  const f = state.friends.find(x => x.id === id);
  if (!f) return;
  f.note = value;
  saveState();
}

function countSharedWithFriend(friendId) {
  const t = state.tasks.filter(x => (x.sharedWith || []).includes(friendId)).length;
  const n = state.notes.filter(x => (x.sharedWith || []).includes(friendId)).length;
  const v = state.vocab.filter(x => (x.sharedWith || []).includes(friendId)).length;
  return { t, n, v, total: t + n + v };
}

const copyBundleBtn = document.getElementById('copy-rudel-bundle-btn');
if (copyBundleBtn) {
  copyBundleBtn.addEventListener('click', async () => {
    const bundle = {
      type: 'rudel_bundle',
      from: state.settings.username || 'User',
      friends: state.friends,
      notes: state.notes.filter(n => (n.sharedWith || []).length),
      tasks: state.tasks.filter(t => (t.sharedWith || []).length),
      vocab: state.vocab.filter(v => (v.sharedWith || []).length)
    };
    const url = `${location.origin}${location.pathname}#share=${encodeSharePayload(bundle)}`;
    try { await navigator.clipboard.writeText(url); showToast('Rudel-Paket-Link kopiert'); }
    catch { prompt('Rudel-Paket-Link kopieren:', url); }
  });
}

function renderFriends() {
  const list = document.getElementById('friends-list');
  document.getElementById('friend-count').textContent = `${state.friends.length} ${state.friends.length === 1 ? 'Freund' : 'Freunde'}`;
  list.innerHTML = '';
  if (!state.friends.length) list.innerHTML = '<li class="empty-state">Noch keine Freunde hinzugefügt.</li>';
  else {
    state.friends.forEach(f => {
      const st = f.status || 'online';
      const counts = countSharedWithFriend(f.id);
      const li = document.createElement('li'); li.className = 'list-item';
      const left = document.createElement('div'); left.className = 'list-item-left';
      const avatar = document.createElement('div'); avatar.className = 'avatar-circle'; avatar.textContent = (f.name[0] || '?').toUpperCase();
      const wrap = document.createElement('div'); wrap.className = 'item-meta-wrap';
      const name = document.createElement('strong'); name.textContent = f.name;
      const handle = document.createElement('span'); handle.className = 'muted-small'; handle.textContent = `${f.handle} · ${counts.total} geteilt (${counts.n}N/${counts.t}C/${counts.v}V)`;
      const noteInp = document.createElement('input');
      noteInp.type = 'text';
      noteInp.className = 'friend-note-input';
      noteInp.placeholder = 'Notiz zum Mitglied (z. B. Lernpartner)...';
      noteInp.value = f.note || '';
      noteInp.addEventListener('change', (e) => updateFriendNote(f.id, e.target.value));
      wrap.append(name, handle, noteInp); left.append(avatar, wrap);

      const actions = document.createElement('div'); actions.className = 'item-actions';
      const stBtn = document.createElement('button');
      stBtn.type = 'button';
      stBtn.className = `friend-status-pill ${st}`;
      stBtn.textContent = FRIEND_STATUS_LABELS[st] || 'Aktiv';
      stBtn.title = 'Status wechseln';
      stBtn.addEventListener('click', () => cycleFriendStatus(f.id));

      const del = document.createElement('button'); del.className = 'delete-btn'; del.textContent = '×'; del.addEventListener('click', () => deleteFriend(f.id));
      actions.append(stBtn, del);
      li.append(left, actions); list.appendChild(li);
    });
  }

  const actList = document.getElementById('friends-activity-list');
  const actCount = document.getElementById('activity-count');
  if (actList) {
    const acts = state.activity || [];
    if (actCount) actCount.textContent = `${acts.length} Events`;
    actList.innerHTML = '';
    if (!acts.length) {
      actList.innerHTML = '<li class="empty-state">Noch keine Rudel-Aktivitäten erfasst.</li>';
    } else {
      acts.slice(0, 8).forEach(a => {
        const li = document.createElement('li');
        li.className = 'activity-item';
        const t = document.createElement('span');
        t.textContent = a.text;
        const m = document.createElement('span');
        m.className = 'activity-meta';
        m.textContent = new Date(a.at).toLocaleString('de-DE', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' });
        li.append(t, m);
        actList.appendChild(li);
      });
    }
  }

  const sharedList = document.getElementById('shared-overview-list');
  sharedList.innerHTML = '';
  const items = [];
  state.tasks.forEach(t => { if ((t.sharedWith || []).length) items.push({ kind: 'Checkliste', label: t.text, with: getSharedNames(t.sharedWith) }); });
  state.notes.forEach(n => { if ((n.sharedWith || []).length) items.push({ kind: 'Notiz', label: n.title, with: getSharedNames(n.sharedWith) }); });
  state.vocab.forEach(v => { if ((v.sharedWith || []).length) items.push({ kind: 'Vokabel', label: `${v.word} → ${v.translation}`, with: getSharedNames(v.sharedWith) }); });
  if (!items.length) sharedList.innerHTML = '<li class="empty-state">Noch nichts geteilt. Tippe bei einem Eintrag auf ↗.</li>';
  else items.forEach(it => {
    const li = document.createElement('li'); li.className = 'list-item';
    const wrap = document.createElement('div'); wrap.className = 'item-meta-wrap';
    const title = document.createElement('span'); title.textContent = `${it.kind}: ${it.label}`;
    const sub = document.createElement('span'); sub.className = 'shared-tag'; sub.textContent = `Geteilt mit ${it.with.join(', ')}`;
    wrap.append(title, sub); li.appendChild(wrap); sharedList.appendChild(li);
  });
}

function createPlanElement(p, hasConflict = false) {
  const li = document.createElement('li'); li.className = `list-item ${hasConflict ? 'conflict' : ''}`;
  const left = document.createElement('div'); left.className = 'list-item-left';
  const badge = document.createElement('span'); badge.className = 'time-badge'; badge.textContent = `${p.time}–${formatEndTime(p.time, p.duration)}`;
  const wrap = document.createElement('div'); wrap.className = 'item-meta-wrap';
  const span = document.createElement('span'); span.className = 'item-text'; span.textContent = p.title; wrap.appendChild(span);
  if (hasConflict) { const c = document.createElement('span'); c.className = 'conflict-tag'; c.textContent = 'Überschneidung'; wrap.appendChild(c); }
  left.append(badge, wrap);
  const actions = document.createElement('div'); actions.className = 'item-actions';
  const editBtn = document.createElement('button'); editBtn.className = 'action-icon-btn'; editBtn.title = 'Bearbeiten'; editBtn.textContent = '✎'; editBtn.addEventListener('click', () => openEditModal('plan', p.id));
  const del = document.createElement('button'); del.className = 'delete-btn'; del.textContent = '×'; del.addEventListener('click', () => deleteWithUndo('plan', p.id, 'Termin'));
  actions.append(editBtn, del); li.append(left, actions);
  return li;
}

function renderPlan() {
  const list = document.getElementById('plan-list'); list.innerHTML = '';
  if (!state.plan.length) { list.innerHTML = '<li class="empty-state">Noch keine Termine geplant.</li>'; return; }
  const conflicts = findPlanConflicts(state.plan);
  state.plan.forEach(p => list.appendChild(createPlanElement(p, conflicts.has(p.id))));
}


// === COLLABORATIVE NOTES & FRIEND CODE (v8) ===
let activeCollabNoteId = null;

function ensureFriendCode() {
  if (!state.settings.friendCode) {
    state.settings.friendCode = 'PH-' + Math.floor(1000 + Math.random() * 9000);
    saveState();
  }
  const codeEl = document.getElementById('my-friend-code');
  if (codeEl) codeEl.textContent = state.settings.friendCode;
}

const copyCodeBtn = document.getElementById('copy-my-code-btn');
if (copyCodeBtn) {
  copyCodeBtn.addEventListener('click', async () => {
    const code = `${state.settings.username} (${state.settings.friendCode})`;
    try { await navigator.clipboard.writeText(code); showToast('Freundes-Code kopiert'); }
    catch { prompt('Dein Freundes-Code:', code); }
  });
}

function openCollabModal(noteId) {
  const note = state.notes.find(n => n.id === noteId);
  if (!note) return;
  activeCollabNoteId = noteId;
  if (!Array.isArray(note.comments)) note.comments = [];
  if (!Array.isArray(note.sharedWith)) note.sharedWith = [];

  document.getElementById('collab-note-title').textContent = note.title;
  const names = getSharedNames(note.sharedWith);
  document.getElementById('collab-participants').textContent = names.length
    ? `Du, ${names.join(', ')}`
    : 'Nur du (über „Link teilen“ Freunde einladen)';
  document.getElementById('collab-editor-body').value = note.body || '';
  renderCollabActivity(note);
  document.getElementById('collab-modal').classList.remove('hidden');
}

function renderCollabActivity(note) {
  const list = document.getElementById('collab-activity-list');
  list.innerHTML = '';
  const items = note.comments || [];
  if (!items.length) {
    list.innerHTML = '<div class="empty-state">Noch keine Kommentare oder Änderungen.</div>';
    return;
  }
  items.slice().reverse().forEach(c => {
    const div = document.createElement('div');
    div.className = 'activity-item';
    const text = document.createElement('span');
    text.textContent = c.text;
    const meta = document.createElement('span');
    meta.className = 'activity-meta';
    meta.textContent = `${c.author || 'Du'} · ${new Date(c.at).toLocaleString('de-DE', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' })}`;
    div.append(text, meta);
    list.appendChild(div);
  });
}

document.getElementById('close-collab-btn').addEventListener('click', () => {
  document.getElementById('collab-modal').classList.add('hidden');
  activeCollabNoteId = null;
});

document.getElementById('collab-modal').addEventListener('click', (e) => {
  if (e.target.id === 'collab-modal') {
    e.target.classList.add('hidden');
    activeCollabNoteId = null;
  }
});

document.getElementById('collab-comment-form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (!activeCollabNoteId) return;
  const note = state.notes.find(n => n.id === activeCollabNoteId);
  const inp = document.getElementById('collab-comment-input');
  const txt = inp.value.trim();
  if (!note || !txt) return;
  if (!Array.isArray(note.comments)) note.comments = [];
  note.comments.push({ author: state.settings.username || 'Du', text: txt, at: new Date().toISOString() });
  inp.value = '';
  saveState();
  renderCollabActivity(note);
  showToast('Kommentar hinzugefügt');
});

document.getElementById('collab-save-btn').addEventListener('click', () => {
  if (!activeCollabNoteId) return;
  const note = state.notes.find(n => n.id === activeCollabNoteId);
  if (!note) return;
  const newBody = document.getElementById('collab-editor-body').value.trim();
  if (newBody !== note.body) {
    note.body = newBody;
    note.updatedAt = new Date().toISOString();
    if (!Array.isArray(note.comments)) note.comments = [];
    note.comments.push({ author: state.settings.username || 'Du', text: 'Hat die Notiz bearbeitet.', at: new Date().toISOString() });
    saveState();
    renderNotes();
    renderCollabActivity(note);
    logRudelActivity(`${state.settings.username || 'Du'} hat „${note.title}“ aktualisiert.`);
    showToast('Gemeinsame Notiz gespeichert');
  } else {
    showToast('Keine Änderungen');
  }
});

document.getElementById('collab-share-link-btn').addEventListener('click', async () => {
  if (!activeCollabNoteId) return;
  const note = state.notes.find(n => n.id === activeCollabNoteId);
  if (!note) return;
  const url = `${location.origin}${location.pathname}#share=${encodeSharePayload({ type: 'note', item: note })}`;
  try { await navigator.clipboard.writeText(url); showToast('Kollaborations-Link kopiert'); }
  catch { prompt('Link kopieren:', url); }
});

function renderAll() { renderDashboard(); renderNotes(); renderTasks(); renderVocab(); renderFriends(); renderPlan(); }

ensureFriendCode();
applySettings();
updateClock();
setInterval(updateClock, 15000);
renderAll();
checkIncomingShareHash();
