'use strict';

/* ============================================================
   CONSTANTS
============================================================ */
const STORAGE_KEYS = {
  ITEMS: 'grocery_items',
  THEME: 'grocery_theme',
  FILTERS: 'grocery_filters',
  HISTORY: 'grocery_history',
};

const CATEGORIES = {
  vegetables: { label: 'Vegetables', icon: '🥦', color: '#16a34a' },
  fruits:     { label: 'Fruits',     icon: '🍎', color: '#dc2626' },
  meat:       { label: 'Meat',       icon: '🥩', color: '#b91c1c' },
  dairy:      { label: 'Dairy',      icon: '🥛', color: '#2563eb' },
  bakery:     { label: 'Bakery',     icon: '🍞', color: '#b45309' },
  drinks:     { label: 'Drinks',     icon: '🥤', color: '#0891b2' },
  snacks:     { label: 'Snacks',     icon: '🍬', color: '#db2777' },
  household:  { label: 'Household',  icon: '🧴', color: '#7c3aed' },
  petfood:    { label: 'Pet Food',   icon: '🐶', color: '#92400e' },
  others:     { label: 'Others',     icon: '📦', color: '#475569' },
};

const PRIORITIES = {
  high:   { label: 'High',   color: '#ef4444' },
  medium: { label: 'Medium', color: '#f97316' },
  low:    { label: 'Low',    color: '#22c55e' },
};

const RECENT_WINDOW_MS = 24 * 60 * 60 * 1000; // 24 hours
const UNDO_TIMEOUT_MS = 6000;

/* ============================================================
   HELPERS
============================================================ */
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => document.querySelectorAll(selector);

const generateId = () =>
  (window.crypto && crypto.randomUUID)
    ? crypto.randomUUID()
    : `id-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

const escapeHtml = (str = '') =>
  String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));

const timeAgo = (timestamp) => {
  const diff = Math.floor((Date.now() - timestamp) / 1000);
  if (diff < 10) return 'just now';
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 604800) return `${Math.floor(diff / 86400)}d ago`;
  return new Date(timestamp).toLocaleDateString();
};

const debounce = (fn, delay = 200) => {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
};

/* ============================================================
   MAIN APPLICATION CLASS
============================================================ */
class GroceryApp {
  constructor() {
    // ---- State ----
    this.items = this.loadItems();
    this.history = this.loadHistory();
    this.filters = this.loadFilters();
    this.selection = new Set();
    this.editingId = null;
    this.lastFocusedEl = null;
    this.confirmCallback = null;

    this.cacheDom();
    this.applyStoredTheme();
    this.bindEvents();
    this.restoreFilterUI();
    this.render();
    this.initOnlineStatus();
    this.hideLoader();
  }

  /* ---------------- DOM CACHE ---------------- */
  cacheDom() {
    this.dom = {
      loader: $('#loader'),
      offlineBanner: $('#offlineBanner'),
      themeToggle: $('#themeToggle'),
      historyBtn: $('#historyBtn'),
      exportBtn: $('#exportBtn'),
      importInput: $('#importInput'),
      printBtn: $('#printBtn'),

      statTotal: $('#statTotal'),
      statCompleted: $('#statCompleted'),
      statPending: $('#statPending'),
      statHighPriority: $('#statHighPriority'),
      progressText: $('#progressText'),
      progressFill: $('#progressFill'),
      categoryStatsRow: $('#categoryStatsRow'),

      form: $('#itemForm'),
      nameInput: $('#itemName'),
      qtyInput: $('#itemQty'),
      unitInput: $('#itemUnit'),
      categoryInput: $('#itemCategory'),
      notesInput: $('#itemNotes'),
      nameError: $('#nameError'),
      qtyError: $('#qtyError'),
      submitBtn: $('#formSubmitBtn'),
      cancelEditBtn: $('#cancelEditBtn'),

      searchInput: $('#searchInput'),
      categoryFilter: $('#categoryFilter'),
      priorityFilter: $('#priorityFilter'),
      sortSelect: $('#sortSelect'),
      chips: $$('.chip'),

      selectAllCheckbox: $('#selectAllCheckbox'),
      deleteSelectedBtn: $('#deleteSelectedBtn'),
      selCount: $('#selCount'),
      deleteCompletedBtn: $('#deleteCompletedBtn'),
      clearAllBtn: $('#clearAllBtn'),

      itemList: $('#itemList'),
      emptyState: $('#emptyState'),

      modal: $('#confirmModal'),
      modalTitle: $('#confirmTitle'),
      modalMessage: $('#confirmMessage'),
      modalCancel: $('#confirmCancel'),
      modalOk: $('#confirmOk'),

      historyPanel: $('#historyPanel'),
      historyList: $('#historyList'),
      closeHistoryBtn: $('#closeHistory'),
      clearHistoryBtn: $('#clearHistoryBtn'),

      toastContainer: $('#toastContainer'),
    };
  }

  /* ---------------- STORAGE ---------------- */
  loadItems() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEYS.ITEMS)) || []; }
    catch { return []; }
  }
  saveItems() { localStorage.setItem(STORAGE_KEYS.ITEMS, JSON.stringify(this.items)); }

  loadHistory() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEYS.HISTORY)) || []; }
    catch { return []; }
  }
  saveHistory() { localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(this.history)); }

  loadFilters() {
    const defaults = { search: '', category: 'all', priority: 'all', status: 'all', sort: 'newest' };
    try { return { ...defaults, ...(JSON.parse(localStorage.getItem(STORAGE_KEYS.FILTERS)) || {}) }; }
    catch { return defaults; }
  }
  saveFilters() { localStorage.setItem(STORAGE_KEYS.FILTERS, JSON.stringify(this.filters)); }

  restoreFilterUI() {
    this.dom.searchInput.value = this.filters.search;
    this.dom.categoryFilter.value = this.filters.category;
    this.dom.priorityFilter.value = this.filters.priority;
    this.dom.sortSelect.value = this.filters.sort;
    this.dom.chips.forEach((c) => c.classList.toggle('active', c.dataset.status === this.filters.status));
  }

  /* ---------------- THEME ---------------- */
  applyStoredTheme() {
    const stored = localStorage.getItem(STORAGE_KEYS.THEME);
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const theme = stored || (prefersDark ? 'dark' : 'light');
    document.documentElement.setAttribute('data-theme', theme);
    this.dom.themeToggle.textContent = theme === 'dark' ? '☀️' : '🌙';
  }
  toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme');
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem(STORAGE_KEYS.THEME, next);
    this.dom.themeToggle.textContent = next === 'dark' ? '☀️' : '🌙';
  }

  /* ---------------- LOADER & OFFLINE ---------------- */
  hideLoader() {
    setTimeout(() => {
      this.dom.loader.classList.add('hidden');
      setTimeout(() => this.dom.loader.remove(), 400);
    }, 450);
  }
  initOnlineStatus() {
    const update = () => { this.dom.offlineBanner.hidden = navigator.onLine; };
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    update();
  }

  /* ---------------- EVENT BINDING ---------------- */
  bindEvents() {
    // Form
    this.dom.form.addEventListener('submit', (e) => this.handleFormSubmit(e));
    this.dom.cancelEditBtn.addEventListener('click', () => this.resetForm());

    // Header actions
    this.dom.themeToggle.addEventListener('click', () => this.toggleTheme());
    this.dom.exportBtn.addEventListener('click', () => this.exportJSON());
    this.dom.importInput.addEventListener('change', (e) => this.handleImport(e));
    this.dom.printBtn.addEventListener('click', () => window.print());
    this.dom.historyBtn.addEventListener('click', () => this.openHistory());
    this.dom.closeHistoryBtn.addEventListener('click', () => this.closeHistory());
    this.dom.clearHistoryBtn.addEventListener('click', () => {
      this.openConfirm({
        title: 'Clear history?',
        message: 'This will remove all history entries. This cannot be undone.',
        confirmLabel: 'Clear',
        onConfirm: () => { this.history = []; this.saveHistory(); this.renderHistory(); },
      });
    });

    // Search & filters
    this.dom.searchInput.addEventListener('input', debounce(() => {
      this.filters.search = this.dom.searchInput.value.trim().toLowerCase();
      this.saveFilters(); this.render();
    }, 200));
    this.dom.categoryFilter.addEventListener('change', () => {
      this.filters.category = this.dom.categoryFilter.value; this.saveFilters(); this.render();
    });
    this.dom.priorityFilter.addEventListener('change', () => {
      this.filters.priority = this.dom.priorityFilter.value; this.saveFilters(); this.render();
    });
    this.dom.sortSelect.addEventListener('change', () => {
      this.filters.sort = this.dom.sortSelect.value; this.saveFilters(); this.render();
    });
    this.dom.chips.forEach((chip) => {
      chip.addEventListener('click', () => {
        this.filters.status = chip.dataset.status;
        this.dom.chips.forEach((c) => c.classList.toggle('active', c === chip));
        this.saveFilters(); this.render();
      });
    });

    // Bulk actions
    this.dom.selectAllCheckbox.addEventListener('change', () => {
      const visible = this.getFilteredItems();
      if (this.dom.selectAllCheckbox.checked) visible.forEach((i) => this.selection.add(i.id));
      else this.selection.clear();
      this.render();
    });
    this.dom.deleteSelectedBtn.addEventListener('click', () => {
      const ids = [...this.selection];
      if (!ids.length) return;
      this.openConfirm({
        title: 'Delete selected items?',
        message: `You're about to delete ${ids.length} item(s). You can undo right after.`,
        confirmLabel: 'Delete',
        onConfirm: () => this.performDelete(ids),
      });
    });
    this.dom.deleteCompletedBtn.addEventListener('click', () => {
      const ids = this.items.filter((i) => i.completed).map((i) => i.id);
      if (!ids.length) return this.showToast('No completed items to delete', 'info');
      this.openConfirm({
        title: 'Delete completed items?',
        message: `This will delete ${ids.length} completed item(s).`,
        confirmLabel: 'Delete',
        onConfirm: () => this.performDelete(ids),
      });
    });
    this.dom.clearAllBtn.addEventListener('click', () => {
      if (!this.items.length) return this.showToast('Your list is already empty', 'info');
      this.openConfirm({
        title: 'Clear entire list?',
        message: 'This will permanently remove every item from your grocery list.',
        confirmLabel: 'Clear All',
        onConfirm: () => this.performDelete(this.items.map((i) => i.id)),
      });
    });

    // Modal
    this.dom.modalCancel.addEventListener('click', () => this.closeConfirm());
    this.dom.modalOk.addEventListener('click', () => {
      if (this.confirmCallback) this.confirmCallback();
      this.closeConfirm();
    });
    this.dom.modal.addEventListener('click', (e) => {
      if (e.target === this.dom.modal) this.closeConfirm();
    });

    // Item list — event delegation for clicks and checkboxes
    this.dom.itemList.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const card = e.target.closest('.item-card');
      const id = card?.dataset.id;
      if (!id) return;
      const actions = {
        favorite: () => this.toggleFavorite(id),
        pin: () => this.togglePin(id),
        duplicate: () => this.duplicateItem(id),
        edit: () => this.editItem(id),
        delete: () => this.confirmDeleteSingle(id),
      };
      actions[btn.dataset.action]?.();
    });
    this.dom.itemList.addEventListener('change', (e) => {
      const card = e.target.closest('.item-card');
      if (!card) return;
      const id = card.dataset.id;
      if (e.target.dataset.action === 'toggle-complete') this.toggleComplete(id);
      if (e.target.dataset.action === 'select') {
        e.target.checked ? this.selection.add(id) : this.selection.delete(id);
        this.updateBulkUI();
      }
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!this.dom.modal.hidden) this.closeConfirm();
        else if (!this.dom.historyPanel.hidden) this.closeHistory();
      }
    });
  }

  /* ---------------- VALIDATION ---------------- */
  clearErrors() {
    this.dom.nameError.textContent = '';
    this.dom.qtyError.textContent = '';
    this.dom.nameInput.classList.remove('invalid');
    this.dom.qtyInput.classList.remove('invalid');
  }

  validateForm(name, qty) {
    this.clearErrors();
    let valid = true;
    if (!name) {
      this.dom.nameError.textContent = 'Item name is required.';
      this.dom.nameInput.classList.add('invalid');
      valid = false;
    } else if (this.items.some((i) => i.name.toLowerCase() === name.toLowerCase() && i.id !== this.editingId)) {
      this.dom.nameError.textContent = 'This item is already on your list.';
      this.dom.nameInput.classList.add('invalid');
      valid = false;
    }
    if (!qty || qty <= 0) {
      this.dom.qtyError.textContent = 'Enter a quantity greater than 0.';
      this.dom.qtyInput.classList.add('invalid');
      valid = false;
    }
    return valid;
  }

  /* ---------------- FORM SUBMIT ---------------- */
  handleFormSubmit(e) {
    e.preventDefault();
    const name = this.dom.nameInput.value.trim();
    const quantity = Number(this.dom.qtyInput.value);
    const unit = this.dom.unitInput.value;
    const category = this.dom.categoryInput.value;
    const notes = this.dom.notesInput.value.trim();
    const priority = this.dom.form.querySelector('input[name="priority"]:checked')?.value || 'medium';

    if (!this.validateForm(name, quantity)) return;

    if (this.editingId) {
      const item = this.items.find((i) => i.id === this.editingId);
      Object.assign(item, { name, quantity, unit, category, priority, notes });
      this.addHistory('edited', `Edited "${name}"`);
      this.showToast('Item updated', 'success');
    } else {
      this.items.unshift({
        id: generateId(), name, quantity, unit, category, priority, notes,
        completed: false, pinned: false, favorite: false, createdAt: Date.now(),
      });
      this.addHistory('added', `Added "${name}"`);
      this.showToast('Item added to your list', 'success');
    }
    this.saveItems();
    this.resetForm();
    this.render();
  }

  resetForm() {
    this.dom.form.reset();
    this.dom.form.querySelector('input[name="priority"][value="medium"]').checked = true;
    this.editingId = null;
    this.dom.submitBtn.textContent = '➕ Add Item';
    this.dom.cancelEditBtn.hidden = true;
    this.clearErrors();
  }

  editItem(id) {
    const item = this.items.find((i) => i.id === id);
    if (!item) return;
    this.editingId = id;
    this.dom.nameInput.value = item.name;
    this.dom.qtyInput.value = item.quantity;
    this.dom.unitInput.value = item.unit;
    this.dom.categoryInput.value = item.category;
    this.dom.notesInput.value = item.notes || '';
    this.dom.form.querySelector(`input[name="priority"][value="${item.priority}"]`).checked = true;
    this.dom.submitBtn.textContent = '💾 Update Item';
    this.dom.cancelEditBtn.hidden = false;
    this.clearErrors();
    this.dom.form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    this.dom.nameInput.focus();
  }

  /* ---------------- ITEM ACTIONS ---------------- */
  toggleComplete(id) {
    const item = this.items.find((i) => i.id === id);
    if (!item) return;
    item.completed = !item.completed;
    this.addHistory(item.completed ? 'completed' : 'reopened',
      `${item.completed ? 'Checked off' : 'Reopened'} "${item.name}"`);
    this.saveItems();
    this.render();
  }

  togglePin(id) {
    const item = this.items.find((i) => i.id === id);
    if (!item) return;
    item.pinned = !item.pinned;
    this.saveItems();
    this.render();
    this.showToast(item.pinned ? 'Pinned to top' : 'Unpinned', 'info');
  }

  toggleFavorite(id) {
    const item = this.items.find((i) => i.id === id);
    if (!item) return;
    item.favorite = !item.favorite;
    this.saveItems();
    this.render();
  }

  duplicateItem(id) {
    const item = this.items.find((i) => i.id === id);
    if (!item) return;
    const copy = { ...item, id: generateId(), createdAt: Date.now(), completed: false, pinned: false };
    this.items.unshift(copy);
    this.addHistory('duplicated', `Duplicated "${item.name}"`);
    this.saveItems();
    this.render();
    this.showToast('Item duplicated', 'success');
  }

  confirmDeleteSingle(id) {
    const item = this.items.find((i) => i.id === id);
    if (!item) return;
    this.openConfirm({
      title: 'Delete item?',
      message: `Delete "${item.name}" from your list?`,
      confirmLabel: 'Delete',
      onConfirm: () => this.performDelete([id]),
    });
  }

  performDelete(ids) {
    const deleted = this.items.filter((i) => ids.includes(i.id));
    this.items = this.items.filter((i) => !ids.includes(i.id));
    ids.forEach((id) => this.selection.delete(id));
    this.addHistory('deleted', `Deleted ${deleted.length} item(s): ${deleted.map((i) => i.name).join(', ')}`);
    this.saveItems();
    this.render();
    this.showToast(
      `${deleted.length} item${deleted.length > 1 ? 's' : ''} deleted`,
      'danger',
      () => this.restoreItems(deleted),
    );
  }

  restoreItems(deleted) {
    this.items.unshift(...deleted);
    this.saveItems();
    this.render();
    this.showToast('Item(s) restored', 'success');
  }

  /* ---------------- FILTER / SORT ---------------- */
  getFilteredItems() {
    let list = [...this.items];
    const { search, category, priority, status, sort } = this.filters;

    if (search) {
      list = list.filter((i) =>
        i.name.toLowerCase().includes(search) || (i.notes || '').toLowerCase().includes(search));
    }
    if (category !== 'all') list = list.filter((i) => i.category === category);
    if (priority !== 'all') list = list.filter((i) => i.priority === priority);

    switch (status) {
      case 'pending': list = list.filter((i) => !i.completed); break;
      case 'completed': list = list.filter((i) => i.completed); break;
      case 'favorites': list = list.filter((i) => i.favorite); break;
      case 'pinned': list = list.filter((i) => i.pinned); break;
      case 'recent': list = list.filter((i) => Date.now() - i.createdAt < RECENT_WINDOW_MS); break;
    }

    switch (sort) {
      case 'newest': list.sort((a, b) => b.createdAt - a.createdAt); break;
      case 'oldest': list.sort((a, b) => a.createdAt - b.createdAt); break;
      case 'alphabetical': list.sort((a, b) => a.name.localeCompare(b.name)); break;
      case 'priority': {
        const order = { high: 0, medium: 1, low: 2 };
        list.sort((a, b) => order[a.priority] - order[b.priority]);
        break;
      }
      case 'category':
        list.sort((a, b) => CATEGORIES[a.category].label.localeCompare(CATEGORIES[b.category].label));
        break;
    }
    // Pinned items always float to the top (Array.sort is stable, so relative order is preserved)
    list.sort((a, b) => (b.pinned === true) - (a.pinned === true));
    return list;
  }

  /* ---------------- RENDER ---------------- */
  render() {
    this.renderStats();
    this.renderCategoryStats();
    this.renderList();
    this.updateBulkUI();
  }

  renderStats() {
    const total = this.items.length;
    const completed = this.items.filter((i) => i.completed).length;
    const pending = total - completed;
    const highPriority = this.items.filter((i) => i.priority === 'high' && !i.completed).length;
    const percent = total ? Math.round((completed / total) * 100) : 0;

    this.dom.statTotal.textContent = total;
    this.dom.statCompleted.textContent = completed;
    this.dom.statPending.textContent = pending;
    this.dom.statHighPriority.textContent = highPriority;
    this.dom.progressText.textContent = `${completed} / ${total} · ${percent}%`;
    this.dom.progressFill.style.width = `${percent}%`;
  }

  renderCategoryStats() {
    if (!this.items.length) { this.dom.categoryStatsRow.innerHTML = ''; return; }
    const counts = {};
    this.items.forEach((i) => { counts[i.category] = (counts[i.category] || 0) + 1; });
    this.dom.categoryStatsRow.innerHTML = Object.entries(counts)
      .map(([key, count]) => {
        const cat = CATEGORIES[key] || CATEGORIES.others;
        return `<span class="cat-pill" style="--cat-color:${cat.color}">${cat.icon} ${cat.label} <b>${count}</b></span>`;
      }).join('');
  }

  renderList() {
    const filtered = this.getFilteredItems();
    this.dom.itemList.innerHTML = filtered.map((item) => this.itemTemplate(item)).join('');

    if (!this.items.length) {
      this.dom.emptyState.hidden = false;
      this.dom.emptyState.querySelector('.empty-text').textContent =
        'Your grocery list is empty. Add your first item above!';
    } else if (!filtered.length) {
      this.dom.emptyState.hidden = false;
      this.dom.emptyState.querySelector('.empty-text').textContent =
        'No items match your search or filters. Try adjusting them.';
    } else {
      this.dom.emptyState.hidden = true;
    }
  }

  itemTemplate(item) {
    const cat = CATEGORIES[item.category] || CATEGORIES.others;
    const pr = PRIORITIES[item.priority] || PRIORITIES.medium;
    const checked = this.selection.has(item.id) ? 'checked' : '';
    return `
      <li class="item-card priority-${item.priority} ${item.completed ? 'completed' : ''} ${item.pinned ? 'pinned' : ''}" data-id="${item.id}">
        <input type="checkbox" class="select-checkbox" data-action="select" ${checked} aria-label="Select ${escapeHtml(item.name)}" />
        <label class="complete-wrap">
          <input type="checkbox" class="complete-checkbox" data-action="toggle-complete" ${item.completed ? 'checked' : ''} aria-label="Mark ${escapeHtml(item.name)} as complete" />
        </label>
        <div class="item-info">
          <div class="item-top">
            <span class="category-badge" style="--cat-color:${cat.color}">${cat.icon} ${cat.label}</span>
            <span class="priority-tag" style="--pr-color:${pr.color}">${pr.label}</span>
            ${item.pinned ? '<span class="mini-badge" title="Pinned">📌</span>' : ''}
            ${item.favorite ? '<span class="mini-badge" title="Favorite">⭐</span>' : ''}
          </div>
          <h3 class="item-name">${escapeHtml(item.name)}</h3>
          <p class="item-meta">${item.quantity} ${escapeHtml(item.unit)}</p>
          ${item.notes ? `<p class="item-notes">📝 ${escapeHtml(item.notes)}</p>` : ''}
        </div>
        <div class="item-actions">
          <button data-action="favorite" class="icon-action ${item.favorite ? 'active' : ''}" aria-label="Toggle favorite" title="Favorite">⭐</button>
          <button data-action="pin" class="icon-action ${item.pinned ? 'active' : ''}" aria-label="Pin to top" title="Pin">📌</button>
          <button data-action="duplicate" class="icon-action" aria-label="Duplicate item" title="Duplicate">📋</button>
          <button data-action="edit" class="icon-action" aria-label="Edit item" title="Edit">✏️</button>
          <button data-action="delete" class="icon-action danger" aria-label="Delete item" title="Delete">🗑️</button>
        </div>
      </li>`;
  }

  updateBulkUI() {
    const count = this.selection.size;
    this.dom.selCount.textContent = count;
    this.dom.deleteSelectedBtn.hidden = count === 0;
    const visible = this.getFilteredItems();
    this.dom.selectAllCheckbox.checked = visible.length > 0 && visible.every((i) => this.selection.has(i.id));
  }

  /* ---------------- CONFIRM MODAL ---------------- */
  openConfirm({ title, message, confirmLabel = 'Delete', onConfirm }) {
    this.dom.modalTitle.textContent = title;
    this.dom.modalMessage.textContent = message;
    this.dom.modalOk.textContent = confirmLabel;
    this.confirmCallback = onConfirm;
    this.lastFocusedEl = document.activeElement;
    this.dom.modal.hidden = false;
    this.dom.modalOk.focus();
  }
  closeConfirm() {
    this.dom.modal.hidden = true;
    this.confirmCallback = null;
    this.lastFocusedEl?.focus();
  }

  /* ---------------- HISTORY PANEL ---------------- */
  addHistory(action, text) {
    this.history.unshift({ id: generateId(), action, text, timestamp: Date.now() });
    if (this.history.length > 100) this.history.length = 100;
    this.saveHistory();
  }
  openHistory() {
    this.renderHistory();
    this.dom.historyPanel.hidden = false;
    this.dom.historyPanel.setAttribute('aria-hidden', 'false');
    this.dom.closeHistoryBtn.focus();
  }
  closeHistory() {
    this.dom.historyPanel.hidden = true;
    this.dom.historyPanel.setAttribute('aria-hidden', 'true');
    this.dom.historyBtn.focus();
  }
  renderHistory() {
    if (!this.history.length) {
      this.dom.historyList.innerHTML = '<li class="history-empty">No history yet.</li>';
      return;
    }
    const icons = { added: '➕', edited: '✏️', deleted: '🗑️', completed: '✅', reopened: '↩️', duplicated: '📋', imported: '⬆️' };
    this.dom.historyList.innerHTML = this.history.map((h) => `
      <li class="history-item">
        <span class="history-icon">${icons[h.action] || '•'}</span>
        <span class="history-text">${escapeHtml(h.text)}</span>
        <span class="history-time">${timeAgo(h.timestamp)}</span>
      </li>`).join('');
  }

  /* ---------------- TOAST NOTIFICATIONS ---------------- */
  showToast(message, type = 'success', undoCallback = null) {
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.innerHTML = `<span>${escapeHtml(message)}</span>`;

    let removed = false;
    const remove = () => {
      if (removed) return;
      removed = true;
      toast.classList.add('toast-hide');
      setTimeout(() => toast.remove(), 300);
    };

    if (undoCallback) {
      const undoBtn = document.createElement('button');
      undoBtn.className = 'toast-undo';
      undoBtn.textContent = 'Undo';
      undoBtn.addEventListener('click', () => { undoCallback(); remove(); });
      toast.appendChild(undoBtn);
    }

    this.dom.toastContainer.appendChild(toast);
    setTimeout(remove, undoCallback ? UNDO_TIMEOUT_MS : 3000);
  }

  /* ---------------- EXPORT / IMPORT ---------------- */
  exportJSON() {
    if (!this.items.length) return this.showToast('Nothing to export yet', 'info');
    const blob = new Blob([JSON.stringify(this.items, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `grocery-list-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    this.showToast('List exported as JSON', 'success');
  }

  handleImport(e) {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      let parsed;
      try {
        parsed = JSON.parse(reader.result);
        if (!Array.isArray(parsed)) throw new Error('Invalid format');
      } catch {
        this.showToast('Invalid JSON file', 'danger');
        e.target.value = '';
        return;
      }
      this.openConfirm({
        title: 'Import items?',
        message: `Import ${parsed.length} item(s)? They'll be merged with your current list (duplicate names are skipped).`,
        confirmLabel: 'Import',
        onConfirm: () => this.mergeImportedItems(parsed),
      });
      e.target.value = '';
    };
    reader.readAsText(file);
  }

  mergeImportedItems(parsed) {
    let added = 0;
    parsed.forEach((obj) => {
      if (!obj || !obj.name) return;
      const name = String(obj.name).trim();
      if (!name) return;
      if (this.items.some((i) => i.name.toLowerCase() === name.toLowerCase())) return;
      this.items.unshift({
        id: generateId(),
        name,
        quantity: Number(obj.quantity) > 0 ? Number(obj.quantity) : 1,
        unit: obj.unit || 'pcs',
        category: CATEGORIES[obj.category] ? obj.category : 'others',
        priority: PRIORITIES[obj.priority] ? obj.priority : 'medium',
        notes: obj.notes || '',
        completed: !!obj.completed,
        pinned: false,
        favorite: !!obj.favorite,
        createdAt: Date.now(),
      });
      added++;
    });
    this.saveItems();
    this.addHistory('imported', `Imported ${added} item(s)`);
    this.render();
    this.showToast(`${added} item(s) imported`, 'success');
  }
}

/* ============================================================
   INITIALIZE APP
============================================================ */
document.addEventListener('DOMContentLoaded', () => {
  window.groceryApp = new GroceryApp();
});
