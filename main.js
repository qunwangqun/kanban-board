'use strict';

/*
 * Kanban Board —— 看板式任务板
 *
 * - 四列：未进行 / 已分配 / 进行中 / 已完成，卡片可拖动改状态、同列内可调整顺序
 * - 每次状态变化都会记录时间（卡片上不显示），任务归档后在归档面板里能看完整时间线
 * - 卡片前面的小圆图标随状态变化：空心圈 / 带点 / 半填充 / 打勾实心
 */

const obsidian = require('obsidian');
const { Plugin, ItemView, Modal, Notice, Menu } = obsidian;

const VIEW_TYPE = 'kanban-board-view';

/* 拖动阈值（像素）与触屏长按时长（毫秒） */
const DRAG_SLOP_MOUSE = 4;
const DRAG_SLOP_TOUCH = 10;
const LONG_PRESS_MS = 460;
/** 拖完/长按之后短暂屏蔽 click，避免误清空多选 */
const CLICK_LOCK_MS = 350;

const STATUSES = [
  { id: 'todo', name: '未进行', color: '#c9821f' },
  { id: 'assigned', name: '已分配', color: '#2f9e63' },
  { id: 'doing', name: '进行中', color: '#2f7fd1' },
  { id: 'done', name: '已完成', color: '#8b5cf6' },
];

const STATUS_BY_ID = {};
STATUSES.forEach((s, i) => {
  STATUS_BY_ID[s.id] = s;
  s.index = i;
});

/* 卡片前置图标：跟随状态变化 */
const STATUS_ICON = {
  todo:
    '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">' +
    '<circle cx="8" cy="8" r="5.3" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>',
  assigned:
    '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">' +
    '<circle cx="8" cy="8" r="5.3" fill="none" stroke="currentColor" stroke-width="1.7"/>' +
    '<circle cx="8" cy="8" r="2" fill="currentColor"/></svg>',
  doing:
    '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">' +
    '<circle cx="8" cy="8" r="5.3" fill="none" stroke="currentColor" stroke-width="1.7"/>' +
    '<path d="M8 2.7 A5.3 5.3 0 0 1 8 13.3 Z" fill="currentColor"/></svg>',
  done:
    '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">' +
    '<circle cx="8" cy="8" r="6" fill="currentColor"/>' +
    '<path d="M5 8.2 L7.1 10.3 L11 6.3" fill="none" stroke="var(--kb-card-bg, #1e1e1e)" stroke-width="1.7" ' +
    'stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

const ARCHIVE_ICON =
  '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">' +
  '<rect x="2.2" y="3" width="11.6" height="2.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.4"/>' +
  '<path d="M3.4 5.8 V12.2 A1 1 0 0 0 4.4 13.2 H11.6 A1 1 0 0 0 12.6 12.2 V5.8" fill="none" stroke="currentColor" stroke-width="1.4"/>' +
  '<path d="M6.2 8.4 H9.8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';

const PLUS_ICON =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">' +
  '<path d="M8 3.2 V12.8 M3.2 8 H12.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';

let idSeq = 0;
function newId() {
  idSeq += 1;
  return 'k' + Date.now().toString(36) + idSeq.toString(36) + Math.random().toString(36).slice(2, 5);
}

function pad(n) {
  return n < 10 ? '0' + n : String(n);
}

/** 2026-12-17 05:19 */
function fmtTime(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  return (
    d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
  );
}

/** 12-17 05:19 */
function fmtShort(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

function statusName(id) {
  return (STATUS_BY_ID[id] && STATUS_BY_ID[id].name) || id;
}

function statusColor(id) {
  return (STATUS_BY_ID[id] && STATUS_BY_ID[id].color) || 'var(--text-muted)';
}

const DEFAULT_DATA = {
  tasks: [
    {
      id: newId(),
      title: '任务1',
      status: 'todo',
      order: 0,
      created: Date.now(),
      history: [{ at: Date.now(), from: null, to: 'todo' }],
      archived: false,
      archivedAt: null,
      group: null,
    },
  ],
};

class KanbanPlugin extends Plugin {
  async onload() {
    await this.loadSettings();

    this.registerView(VIEW_TYPE, (leaf) => new KanbanView(leaf, this));

    this.addRibbonIcon('lucide-kanban', '打开看板', () => this.activateView());

    this.addCommand({ id: 'open-board', name: '打开看板', callback: () => this.activateView() });
    this.addCommand({
      id: 'new-task',
      name: '新建任务（未进行）',
      callback: () => new TaskModal(this.app, this, { status: 'todo' }).open(),
    });
    this.addCommand({ id: 'open-archive', name: '打开归档', callback: () => new ArchiveModal(this.app, this).open() });
    this.addCommand({
      id: 'archive-all-done',
      name: '归档全部已完成任务',
      callback: () => {
        const n = this.archiveAllDone();
        new Notice(n ? '已归档 ' + n + ' 个任务' : '没有可归档的已完成任务');
      },
    });
    this.addCommand({ id: 'reset-board', name: '清空看板全部任务', callback: () => this.resetBoard() });
  }

  onunload() {
    this.app.workspace.detachLeavesOfType(VIEW_TYPE);
  }

  async loadSettings() {
    const raw = (await this.loadData()) || {};
    this.data = {
      tasks: Array.isArray(raw.tasks) ? raw.tasks : DEFAULT_DATA.tasks.map((t) => Object.assign({}, t)),
    };
    // 兼容性修补
    for (const t of this.data.tasks) {
      if (!Array.isArray(t.history)) t.history = [{ at: t.created || Date.now(), from: null, to: t.status || 'todo' }];
      if (typeof t.order !== 'number') t.order = 0;
      t.archived = !!t.archived;
      if (!t.group) t.group = null;
    }
    // 老数据里可能残留"只有一条任务"的组，进插件时先清一遍
    this.normalizeGroups();
  }

  async save() {
    this.normalizeGroups();
    await this.saveData({ tasks: this.data.tasks });
  }

  /**
   * 组里只剩一条任务就散组：剩下的那一条把 group 清掉（全库范围，不分列）
   * 归档掉组员后也会触发，避免残留一个只有自己的组号
   */
  normalizeGroups() {
    const counts = Object.create(null);
    for (const t of this.data.tasks) {
      if (!t.archived && t.group) counts[t.group] = (counts[t.group] || 0) + 1;
    }
    let n = 0;
    for (const t of this.data.tasks) {
      if (t.group && (counts[t.group] || 0) < 2) {
        t.group = null;
        n += 1;
      }
    }
    return n;
  }

  async activateView() {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (!leaf) {
      leaf = workspace.getLeaf(true);
      await leaf.setViewState({ type: VIEW_TYPE, active: true });
    }
    workspace.revealLeaf(leaf);
    return leaf;
  }

  /** 重画所有打开着的看板 */
  refresh() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      if (leaf.view && typeof leaf.view.render === 'function') leaf.view.render();
    }
  }

  tasksIn(status) {
    return this.data.tasks
      .filter((t) => !t.archived && t.status === status)
      .sort((a, b) => a.order - b.order);
  }

  task(id) {
    return this.data.tasks.find((t) => t.id === id) || null;
  }

  archivedTasks() {
    return this.data.tasks
      .filter((t) => t.archived)
      .sort((a, b) => (b.archivedAt || 0) - (a.archivedAt || 0));
  }

  addTask(title, status) {
    const list = this.tasksIn(status);
    const task = {
      id: newId(),
      title: title || '未命名任务',
      status,
      order: list.length,
      created: Date.now(),
      history: [{ at: Date.now(), from: null, to: status }],
      archived: false,
      archivedAt: null,
      group: null,
    };
    this.data.tasks.push(task);
    this.save();
    this.refresh();
    return task;
  }

  renameTask(id, title) {
    const t = this.task(id);
    if (!t || !title) return;
    t.title = title;
    this.save();
    this.refresh();
  }

  deleteTask(id) {
    const i = this.data.tasks.findIndex((t) => t.id === id);
    if (i < 0) return;
    this.data.tasks.splice(i, 1);
    this.save();
    this.refresh();
  }

  /** 记录一次状态变更时间（只在归档里展示） */
  recordStatus(task, to) {
    if (!task || task.status === to) return;
    const from = task.status;
    task.status = to;
    if (!Array.isArray(task.history)) task.history = [];
    task.history.push({ at: Date.now(), from, to });
  }

  /**
   * 把任务移到 status 列的第 index 位；同列内就是调顺序，跨列就改状态并记时间
   * opts.group：拖进某个编组框时传该组的 id（undefined 表示按落点左右邻居判断）
   */
  moveTask(id, status, index, opts) {
    const t = this.task(id);
    if (!t || t.archived) return;
    if (!STATUS_BY_ID[status]) return;

    const sameColumn = t.status === status;
    const prevStatus = t.status;
    const prevOrder = t.order;
    // 拖动前它是否真的画在框里（本列里有同组兄弟且紧挨着）——必须在重排 order 之前判断
    const boxedBefore =
      sameColumn &&
      !!t.group &&
      this.data.tasks.some(
        (x) =>
          !x.archived &&
          x.id !== id &&
          x.status === prevStatus &&
          x.group === t.group &&
          Math.abs(x.order - prevOrder) === 1
      );
    this.recordStatus(t, status);

    const col = this.data.tasks
      .filter((x) => !x.archived && x.status === status && x.id !== id)
      .sort((a, b) => a.order - b.order);
    const at = Math.max(0, Math.min(typeof index === 'number' ? index : col.length, col.length));
    col.splice(at, 0, t);
    col.forEach((x, i) => {
      x.order = i;
    });

    // ---- 编组关系 ----
    // 规则（v1.2.1 起不看左右邻居，换分区也不再自动入组）：
    // 1) 同列里拖进某个虚线框（opts.group = 该组 id）→ 并入这个组
    // 2) 同列里把"本来就在框里"的任务拖到框外（opts.group = null）→ 脱离编组
    // 3) 换分区、或本列里它本来就是单独一条（没画在框里）→ 编组原样保留
    const wantGroup = opts && Object.prototype.hasOwnProperty.call(opts, 'group') ? opts.group : undefined;
    if (!sameColumn) {
      // 换分区只改状态与次序，不动编组
    } else if (wantGroup) {
      t.group = wantGroup;
    } else if (wantGroup === null && t.group) {
      // 只有"拖动前它和同组兄弟在框里挨着"才算离开框；单独一条带组号的卡片随便挪都不散
      if (boxedBefore) t.group = null;
    }

    // ---- 同组的任务自动聚到一起（同一列里必须挨着，才会画同一个虚线框）----
    if (t.group) {
      const members = col.filter((x) => x.group === t.group);
      if (members.length > 1) {
        const others = col.filter((x) => x.group !== t.group);
        const at2 = col.slice(0, at).filter((x) => x.group !== t.group).length;
        others.splice(Math.min(at2, others.length), 0, ...members);
        others.forEach((x, i) => {
          x.order = i;
        });
      }
    }

    this.save();
    this.refresh();
  }

  /** 把某个任务单独移出编组（其他组员不受影响） */
  leaveGroup(id) {
    const t = this.task(id);
    if (!t || !t.group) return false;
    t.group = null;
    this.save();
    this.refresh();
    return true;
  }

  /** 某编组里还没归档的任务数量 */
  groupSize(gid) {
    if (!gid) return 0;
    return this.data.tasks.filter((t) => !t.archived && t.group === gid).length;
  }

  /** 把一组任务合成一个编组；同列内自动挪到一起 */
  groupTasks(ids) {
    const list = (ids || []).map((id) => this.task(id)).filter((t) => t && !t.archived);
    if (list.length < 2) return null;
    const gid = 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

    const byStatus = {};
    for (const t of list) {
      (byStatus[t.status] = byStatus[t.status] || []).push(t);
    }
    for (const st of Object.keys(byStatus)) {
      const members = byStatus[st].sort((a, b) => a.order - b.order);
      const col = this.tasksIn(st).filter((t) => members.indexOf(t) < 0);
      const at = Math.min(
        col.length,
        members.reduce((min, t) => Math.min(min, t.order), Number.MAX_SAFE_INTEGER)
      );
      col.splice(at, 0, ...members);
      col.forEach((t, i) => {
        t.order = i;
      });
    }
    list.forEach((t) => {
      t.group = gid;
    });
    this.save();
    this.refresh();
    return gid;
  }

  /** 解散这些任务所在的编组（整组一起散） */
  ungroupTasks(ids) {
    const set = new Set((ids || []).map((id) => (this.task(id) || {}).group).filter(Boolean));
    if (!set.size) return 0;
    let n = 0;
    this.data.tasks.forEach((t) => {
      if (t.group && set.has(t.group)) {
        t.group = null;
        n += 1;
      }
    });
    this.save();
    this.refresh();
    return n;
  }

  archiveTask(id) {
    const t = this.task(id);
    if (!t || t.archived) return;
    t.archived = true;
    t.archivedAt = Date.now();
    // 归档前如果还没到「已完成」，补一条记录，时间线完整
    if (t.status !== 'done') this.recordStatus(t, 'done');
    this.save();
    this.refresh();
  }

  archiveAllDone() {
    const list = this.tasksIn('done');
    if (!list.length) return 0;
    const now = Date.now();
    list.forEach((t) => {
      t.archived = true;
      t.archivedAt = now;
    });
    this.save();
    this.refresh();
    return list.length;
  }

  unarchiveTask(id) {
    const t = this.task(id);
    if (!t || !t.archived) return;
    t.archived = false;
    t.archivedAt = null;
    const col = this.tasksIn(t.status).filter((x) => x.id !== t.id);
    t.order = col.length;
    this.save();
    this.refresh();
  }

  async resetBoard() {
    this.data.tasks = [];
    await this.save();
    this.refresh();
  }
}

/* ------------------------------------------------------------------ */
/* 看板视图                                                            */
/* ------------------------------------------------------------------ */

class KanbanView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.drag = null;
    this.ghostEl = null;
    this.placeholderEl = null;
    this.selection = new Set();
    this.suppressClickUntil = 0;
    this._blockScroll = false;
  }

  getViewType() {
    return VIEW_TYPE;
  }

  getDisplayText() {
    return '看板';
  }

  getIcon() {
    return 'lucide-kanban';
  }

  async onOpen() {
    this.contentEl.addClass('kb-root-container');
    // 触屏拖拽/长按期间要挡住页面滚动：非 passive 监听才拦得住
    this._onTouchMove = (ev) => {
      if (this._blockScroll && ev.cancelable) ev.preventDefault();
    };
    document.addEventListener('touchmove', this._onTouchMove, { passive: false });
    this.render();
  }

  async onClose() {
    this.cancelDrag();
    if (this._onTouchMove) document.removeEventListener('touchmove', this._onTouchMove);
    this._onTouchMove = null;
    this.contentEl.removeClass('kb-root-container');
  }

  get data() {
    return this.plugin.data;
  }

  render() {
    const root = this.contentEl;
    root.empty();
    root.addClass('kb-root');

    const bar = root.createDiv({ cls: 'kb-toolbar' });
    bar.createDiv({ cls: 'kb-toolbar-title', text: '整个工作区' });

    const actions = bar.createDiv({ cls: 'kb-toolbar-actions' });
    this.actionsEl = actions;

    const addBtn = actions.createDiv({ cls: 'kb-tbtn' });
    addBtn.innerHTML = PLUS_ICON + '<span>新建任务</span>';
    addBtn.setAttr('aria-label', '新建任务');
    addBtn.addEventListener('click', () => new TaskModal(this.app, this.plugin, { status: 'todo' }).open());

    const archived = this.plugin.archivedTasks().length;
    const archBtn = actions.createDiv({ cls: 'kb-tbtn' });
    archBtn.innerHTML = ARCHIVE_ICON + '<span>归档' + (archived ? ' ' + archived : '') + '</span>';
    archBtn.addEventListener('click', () => new ArchiveModal(this.app, this.plugin).open());

    const board = root.createDiv({ cls: 'kb-board' });
    board.addEventListener('mousedown', (ev) => {
      // 点空白处清掉多选
      if (ev.target === board && this.selection.size) {
        this.selection.clear();
        this.applySelection();
      }
    });
    for (const st of STATUSES) this.renderColumn(board, st);

    this.renderSelectionBar();
  }

  /* ---------- 多选 ---------- */

  renderSelectionBar() {
    if (!this.actionsEl) return;
    const old = this.actionsEl.querySelector('.kb-selbar');
    if (old) old.remove();
    if (!this.selection.size) return;

    const sel = this.actionsEl.createDiv({ cls: 'kb-selbar' });
    sel.createSpan({ cls: 'kb-selbar-count', text: '已选 ' + this.selection.size });

    const groupBtn = sel.createDiv({ cls: 'kb-sbtn' });
    groupBtn.setText('编组');
    groupBtn.setAttr('aria-label', '把选中的任务编成一组');
    if (this.selection.size < 2) groupBtn.addClass('is-disabled');
    groupBtn.addEventListener('click', () => {
      if (this.selection.size < 2) {
        new Notice('至少选两个任务才能编组');
        return;
      }
      const gid = this.plugin.groupTasks(Array.from(this.selection));
      if (gid) new Notice('已编组 ' + this.selection.size + ' 个任务');
      this.selection.clear();
      this.applySelection();
    });

    const unBtn = sel.createDiv({ cls: 'kb-sbtn' });
    unBtn.setText('解散');
    unBtn.setAttr('aria-label', '解散选中任务所在的编组');
    unBtn.addEventListener('click', () => {
      const n = this.plugin.ungroupTasks(Array.from(this.selection));
      new Notice(n ? '已解散编组' : '选中的任务没有编组');
      this.selection.clear();
      this.applySelection();
    });

    const clearBtn = sel.createDiv({ cls: 'kb-sbtn kb-sbtn-ghost' });
    clearBtn.setText('取消');
    clearBtn.setAttr('aria-label', '取消选择');
    clearBtn.addEventListener('click', () => {
      this.selection.clear();
      this.applySelection();
    });
  }

  applySelection() {
    const root = this.contentEl;
    root.querySelectorAll('.kb-card').forEach((el) => {
      const on = this.selection.has(el.getAttr ? el.getAttr('data-id') : el.dataset.id);
      if (on) el.addClass('is-selected');
      else el.removeClass('is-selected');
    });
    root.querySelectorAll('.kb-group').forEach((el) => {
      const gid = el.dataset.group;
      const on = Array.from(this.selection).some((id) => {
        const t = this.plugin.task(id);
        return t && t.group === gid;
      });
      if (on) el.addClass('is-group-active');
      else el.removeClass('is-group-active');
    });
    this.renderSelectionBar();
  }

  toggleSelect(id) {
    if (this.selection.has(id)) this.selection.delete(id);
    else this.selection.add(id);
    this.applySelection();
  }

  clearSelection() {
    if (!this.selection.size) return;
    this.selection.clear();
    this.applySelection();
  }

  renderColumn(board, st) {
    const list = this.plugin.tasksIn(st.id);
    const col = board.createDiv({ cls: 'kb-column' });
    col.setAttr('data-status', st.id);
    col.style.setProperty('--kb-color', st.color);

    const head = col.createDiv({ cls: 'kb-col-head' });
    head.createSpan({ cls: 'kb-col-name', text: st.name });
    head.createSpan({ cls: 'kb-col-count', text: String(list.length) });

    const addColBtn = head.createDiv({ cls: 'kb-col-add' });
    addColBtn.innerHTML = PLUS_ICON;
    addColBtn.setAttr('aria-label', '在「' + st.name + '」中新建任务');
    addColBtn.addEventListener('click', () => new TaskModal(this.app, this.plugin, { status: st.id }).open());

    if (st.id === 'done' && list.length) {
      const archAll = head.createDiv({ cls: 'kb-col-arch', text: '归档' });
      archAll.setAttr('aria-label', '归档全部已完成任务');
      archAll.addEventListener('click', () => {
        const n = this.plugin.archiveAllDone();
        new Notice('已归档 ' + n + ' 个任务');
      });
    }

    const box = col.createDiv({ cls: 'kb-list' });
    box.setAttr('data-status', st.id);

    if (!list.length) box.createDiv({ cls: 'kb-empty', text: '空' });

    // 相邻且同组的任务连成一个带虚线框的编组块
    let run = null;
    let runGroup = null;
    for (const task of list) {
      const gid = task.group && this.plugin.groupSize(task.group) >= 2 ? task.group : null;
      if (gid && runGroup === gid && run) {
        this.renderCard(run, task, st);
        continue;
      }
      runGroup = gid;
      if (gid) {
        run = box.createDiv({ cls: 'kb-group' });
        run.setAttr('data-group', gid);
        run.setAttr('title', '同一编组：拖动可换组，右键可解散');
        this.renderCard(run, task, st);
      } else {
        run = null;
        this.renderCard(box, task, st);
      }
    }
  }

  renderCard(box, task, st) {
    const card = box.createDiv({ cls: 'kb-card' });
    card.setAttr('data-id', task.id);
    if (this.selection.has(task.id)) card.addClass('is-selected');

    const icon = card.createDiv({ cls: 'kb-card-icon' });
    icon.innerHTML = STATUS_ICON[st.id] || STATUS_ICON.todo;

    card.createDiv({ cls: 'kb-card-title', text: task.title });

    if (st.id === 'done') {
      const btn = card.createDiv({ cls: 'kb-card-arch' });
      btn.innerHTML = ARCHIVE_ICON;
      btn.setAttr('aria-label', '归档这个任务');
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.plugin.archiveTask(task.id);
        new Notice('已归档：' + task.title);
      });
    }

    card.addEventListener('dblclick', () => {
      new TaskModal(this.app, this.plugin, { task }).open();
    });

    card.addEventListener('click', (ev) => {
      if (Date.now() < this.suppressClickUntil) return;
      if (ev.ctrlKey || ev.metaKey) this.toggleSelect(task.id);
      else this.clearSelection();
    });

    card.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      this.suppressClickUntil = Date.now() + CLICK_LOCK_MS;
      this.openCardMenu(task, { x: ev.clientX, y: ev.clientY });
    });

    this.wireCard(card, task);
  }

  /** 右键菜单 / 触屏长按菜单，两者共用 */
  openCardMenu(task, point) {
    const menu = new Menu();

    // 手机上没有拖拽也能换状态：直接列出其余三列
    const others = STATUSES.filter((s) => s.id !== task.status);
    others.forEach((s) => {
      menu.addItem((i) =>
        i.setTitle('移到「' + s.name + '」').onClick(() => {
          this.plugin.moveTask(task.id, s.id, 9999);
          new Notice('已移到「' + s.name + '」');
        })
      );
    });
    if (others.length) menu.addSeparator();

    const selected = this.selection.has(task.id);
    menu.addItem((i) =>
      i.setTitle(selected ? '取消选中' : '选中（可多选）').onClick(() => this.toggleSelect(task.id))
    );

    const selIds = Array.from(this.selection);
    if (selIds.length >= 2) {
      menu.addItem((i) =>
        i
          .setTitle('把选中的 ' + selIds.length + ' 个任务编成一组')
          .onClick(() => {
            const gid = this.plugin.groupTasks(selIds);
            if (gid) new Notice('已编组 ' + selIds.length + ' 个任务');
            this.selection.clear();
            this.applySelection();
          })
      );
    }

    if (task.group) {
      menu.addSeparator();
      menu.addItem((i) =>
        i.setTitle('移出编组（只移这一个）').onClick(() => {
          this.plugin.leaveGroup(task.id);
          new Notice('已把「' + task.title + '」移出编组');
        })
      );
      menu.addItem((i) =>
        i.setTitle('解散该编组').onClick(() => {
          const n = this.plugin.ungroupTasks([task.id]);
          new Notice(n ? '已解散编组' : '这个任务没有编组');
        })
      );
    }

    menu.addSeparator();
    menu.addItem((i) =>
      i.setTitle('编辑标题').onClick(() => new TaskModal(this.app, this.plugin, { task }).open())
    );
    if (task.status !== 'done') {
      menu.addItem((i) => i.setTitle('标记为已完成').onClick(() => this.plugin.moveTask(task.id, 'done', 9999)));
    }
    menu.addItem((i) => i.setTitle('归档').onClick(() => this.plugin.archiveTask(task.id)));
    menu.addSeparator();
    menu.addItem((i) =>
      i
        .setTitle('删除任务')
        .onClick(() => {
          this.plugin.deleteTask(task.id);
          new Notice('已删除：' + task.title);
        })
    );

    if (typeof menu.showAtPosition === 'function') menu.showAtPosition({ x: point.x, y: point.y });
    else menu.showAtMouseEvent(point);
  }

  /* ---------- 拖拽（鼠标 + 触屏，Pointer Events） ---------- */

  setScrollLock(on) {
    this._blockScroll = !!on;
    if (on) document.body.addClass('kb-dragging');
    else if (!this.drag) document.body.removeClass('kb-dragging');
  }

  wireCard(card, task) {
    let press = null;

    const detach = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };

    const clearTimer = () => {
      if (press && press.longTimer) {
        clearTimeout(press.longTimer);
        press.longTimer = null;
      }
    };

    const reset = () => {
      clearTimer();
      card.removeClass('is-armed');
      this.setScrollLock(false);
      press = null;
    };

    const onDown = (ev) => {
      if (ev.target && ev.target.closest && ev.target.closest('.kb-card-arch')) return;
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      if (this.drag || press) return;

      press = {
        pointerId: ev.pointerId,
        mouse: ev.pointerType === 'mouse',
        x0: ev.clientX,
        y0: ev.clientY,
        x: ev.clientX,
        y: ev.clientY,
        mode: 'pending',
        longTimer: null,
      };

      if (!press.mouse) {
        press.longTimer = setTimeout(() => {
          if (!press || press.mode !== 'pending') return;
          press.mode = 'armed';
          press.x0 = press.x;
          press.y0 = press.y;
          card.addClass('is-armed');
          this.setScrollLock(true);
          try {
            if (navigator.vibrate) navigator.vibrate(12);
          } catch (e) {
            /* 不支持震动就算了 */
          }
        }, LONG_PRESS_MS);
      }

      window.addEventListener('pointermove', onMove, { passive: false });
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
    };

    const onMove = (ev) => {
      if (!press || ev.pointerId !== press.pointerId) return;
      press.x = ev.clientX;
      press.y = ev.clientY;
      const dx = ev.clientX - press.x0;
      const dy = ev.clientY - press.y0;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (press.mode === 'pending') {
        if (press.mouse) {
          if (dist >= DRAG_SLOP_MOUSE) {
            clearTimer();
            press.mode = 'drag';
            this.startDrag(card, task, ev);
          }
        } else if (dist >= DRAG_SLOP_TOUCH) {
          if (Math.abs(dx) > Math.abs(dy) * 1.35) {
            // 明显横向滑动 → 直接拖（换列），不和纵向滚动抢
            clearTimer();
            press.mode = 'drag';
            this.setScrollLock(true);
            this.startDrag(card, task, ev);
          } else {
            // 纵向先动 → 认为是滚动列表，放弃这次手势
            reset();
            detach();
            return;
          }
        }
      } else if (press.mode === 'armed' && dist >= DRAG_SLOP_MOUSE) {
        press.mode = 'drag';
        this.startDrag(card, task, ev);
      }

      if (press.mode === 'drag') {
        if (ev.cancelable) ev.preventDefault();
        this.moveDrag(ev);
      }
    };

    const onUp = (ev) => {
      if (!press || ev.pointerId !== press.pointerId) return;
      const mode = press.mode;
      const point = { x: ev.clientX, y: ev.clientY };
      if (mode === 'drag') {
        this.finishDrag(point);
        this.suppressClickUntil = Date.now() + CLICK_LOCK_MS;
      } else if (mode === 'armed') {
        // 长按后没移动 → 当作右键菜单
        this.suppressClickUntil = Date.now() + CLICK_LOCK_MS;
        this.openCardMenu(task, point);
      }
      reset();
      detach();
    };

    const onCancel = () => {
      this.cancelDrag();
      reset();
      detach();
    };

    card.addEventListener('pointerdown', onDown);
  }

  startDrag(card, task, ev) {
    const r = card.getBoundingClientRect();
    this.drag = { id: task.id, offX: ev.clientX - r.left, offY: ev.clientY - r.top, card };
    card.addClass('is-dragging');

    const ghost = card.cloneNode(true);
    ghost.classList.add('kb-drag-ghost');
    ghost.classList.remove('is-dragging', 'is-selected', 'is-armed');
    ghost.style.width = r.width + 'px';
    ghost.style.left = r.left + 'px';
    ghost.style.top = r.top + 'px';
    const col = card.closest ? card.closest('.kb-column') : null;
    const color = col && col.style ? col.style.getPropertyValue('--kb-color') : '';
    if (color) ghost.style.setProperty('--kb-color', color);
    document.body.appendChild(ghost);
    this.ghostEl = ghost;

    document.body.addClass('kb-dragging');
    this.setScrollLock(true);
    this.placeholderH = r.height;
  }

  moveDrag(ev) {
    if (!this.ghostEl || !this.drag) return;
    this.ghostEl.style.left = ev.clientX - this.drag.offX + 'px';
    this.ghostEl.style.top = ev.clientY - this.drag.offY + 'px';

    const box = this.listAt(ev.clientX, ev.clientY);
    if (!box) {
      this.clearPlaceholder();
      return;
    }
    this.autoScroll(box, ev.clientX, ev.clientY);
    this.placePlaceholder(this.slotAt(box, ev.clientY));
  }

  finishDrag(point) {
    const drag = this.drag;
    const box = this.listAt(point.x, point.y);
    const slot = box ? this.slotAt(box, point.y) : null;
    const status = box ? (box.getAttr ? box.getAttr('data-status') : box.dataset.status) : null;
    const task = drag ? this.plugin.task(drag.id) : null;
    this.cancelDrag();
    if (!drag || !box || !slot || !status) return;

    let opts = { group: slot.group };
    // 同列里松手在编组框之外 → 明确脱离编组，否则拖不出组
    if (slot.group === undefined && task && task.group && task.status === status) opts = { group: null };
    this.plugin.moveTask(drag.id, status, slot.index, opts);
  }

  cancelDrag() {
    if (this.ghostEl && this.ghostEl.parentElement) this.ghostEl.parentElement.removeChild(this.ghostEl);
    this.ghostEl = null;
    if (this.drag && this.drag.card) this.drag.card.removeClass('is-dragging');
    this.drag = null;
    this.placeholderH = 0;
    this.clearPlaceholder();
    this.setScrollLock(false);
    document.body.removeClass('kb-dragging');
  }

  /** 手指/鼠标下面的那一列；落在列头或列间空隙时按水平距离取最近的一列 */
  listAt(x, y) {
    const lists = Array.prototype.slice.call(this.contentEl.querySelectorAll('.kb-list'));
    if (!lists.length) return null;
    for (const el of lists) {
      const r = el.getBoundingClientRect();
      if (x >= r.left - 6 && x <= r.right + 6 && y >= r.top - 46 && y <= r.bottom + 46) return el;
    }
    let best = null;
    let bestD = Infinity;
    for (const el of lists) {
      const r = el.getBoundingClientRect();
      const d = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
      if (d < bestD) {
        bestD = d;
        best = el;
      }
    }
    return bestD <= 120 ? best : null;
  }

  autoScroll(box, x, y) {
    const r = box.getBoundingClientRect();
    const edge = 34;
    if (y < r.top + edge) box.scrollTop -= 16;
    else if (y > r.bottom - edge && y <= r.bottom + edge) box.scrollTop += 16;

    const board = this.contentEl.querySelector('.kb-board');
    if (!board) return;
    const br = board.getBoundingClientRect();
    if (y < br.top || y > br.bottom) return;
    if (x < br.left + 46) board.scrollLeft -= 14;
    else if (x > br.right - 46) board.scrollLeft += 14;
  }


  /**
   * 计算落点：返回 { container, before, index, group }
   * - 落在某个虚线编组框里 → 落在该组内，group 为该组 id（松开即并入这组）
   * - 落在框外 → 按卡片中线判断插入位置，group 为 undefined（由插件按左右邻居判断）
   */
  slotAt(box, clientY) {
    const cards = Array.prototype.slice.call(box.querySelectorAll('.kb-card')).filter((el) => {
      return !el.classList.contains('is-dragging');
    });

    // 1) 是否在某个编组框内部
    let groupEl = null;
    const groups = Array.prototype.slice.call(box.querySelectorAll('.kb-group'));
    for (const g of groups) {
      const r = g.getBoundingClientRect();
      if (clientY >= r.top && clientY <= r.bottom) groupEl = g;
    }

    if (groupEl) {
      const inG = cards.filter((c) => groupEl.contains(c));
      let before = null;
      for (const c of inG) {
        const r = c.getBoundingClientRect();
        if (clientY <= r.top + r.height / 2) {
          before = c;
          break;
        }
      }
      let index;
      if (before) index = cards.indexOf(before);
      else if (inG.length) index = cards.indexOf(inG[inG.length - 1]) + 1;
      else index = 0;
      return { container: groupEl, before, index, group: groupEl.getAttribute('data-group') };
    }

    // 2) 列级：按卡片中线找插入点
    let before = null;
    for (const c of cards) {
      const r = c.getBoundingClientRect();
      if (clientY <= r.top + r.height / 2) {
        before = c;
        break;
      }
    }

    if (before) {
      const g = before.closest ? before.closest('.kb-group') : null;
      if (g) {
        // 落在组框上方（框外）→ 插到整组前面
        const firstCard = g.querySelector('.kb-card');
        return { container: box, before: g, index: cards.indexOf(firstCard), group: undefined };
      }
      return { container: box, before, index: cards.indexOf(before), group: undefined };
    }

    return { container: box, before: null, index: cards.length, group: undefined };
  }

  placePlaceholder(slot) {
    if (!slot) return;
    if (!this.placeholderEl) {
      this.placeholderEl = document.createElement('div');
      this.placeholderEl.className = 'kb-placeholder';
    }
    if (this.placeholderH) this.placeholderEl.style.height = Math.round(this.placeholderH) + 'px';
    const host = slot.container || this.contentEl;
    if (slot.before && slot.before.parentElement === host) {
      host.insertBefore(this.placeholderEl, slot.before);
    } else if (slot.before && slot.before.parentElement) {
      slot.before.parentElement.insertBefore(this.placeholderEl, slot.before);
    } else {
      host.appendChild(this.placeholderEl);
    }
  }

  clearPlaceholder() {
    if (this.placeholderEl && this.placeholderEl.parentElement) {
      this.placeholderEl.parentElement.removeChild(this.placeholderEl);
    }
    this.placeholderEl = null;
  }
}

/* ------------------------------------------------------------------ */
/* 新建 / 编辑任务                                                     */
/* ------------------------------------------------------------------ */

class TaskModal extends Modal {
  constructor(app, plugin, opts) {
    super(app);
    this.plugin = plugin;
    this.opts = opts || {};
    this.task = this.opts.task || null;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass('kb-modal');
    contentEl.createEl('h3', { text: this.task ? '编辑任务' : '新建任务' });

    const input = contentEl.createEl('textarea', { cls: 'kb-input kb-textarea' });
    input.rows = 1;
    input.placeholder = '任务标题';
    input.value = this.task ? this.task.title : '';
    const autosize = () => {
      input.style.height = 'auto';
      input.style.height = Math.max(input.scrollHeight, 34) + 'px';
    };
    input.addEventListener('input', autosize);
    setTimeout(() => {
      input.focus();
      autosize();
      const n = input.value.length;
      try {
        input.setSelectionRange(n, n);
      } catch (e) {}
    }, 30);
    contentEl.createDiv({ cls: 'kb-input-hint', text: '回车保存，Shift + 回车换行' });

    let status = this.task ? this.task.status : this.opts.status || 'todo';
    const row = contentEl.createDiv({ cls: 'kb-status-row' });
    const chips = {};
    for (const st of STATUSES) {
      const chip = row.createDiv({ cls: 'kb-chip', text: st.name });
      chip.style.setProperty('--kb-color', st.color);
      if (st.id === status) chip.addClass('is-active');
      chips[st.id] = chip;
      chip.addEventListener('click', () => {
        status = st.id;
        Object.keys(chips).forEach((k) => chips[k].classList.toggle('is-active', k === status));
      });
    }

    const buttons = contentEl.createDiv({ cls: 'kb-modal-buttons' });
    const ok = buttons.createEl('button', { text: this.task ? '保存' : '创建', cls: 'mod-cta' });
    const cancel = buttons.createEl('button', { text: '取消' });

    const submit = () => {
      const title = (input.value || '').trim();
      if (!title) {
        input.focus();
        return;
      }
      if (this.task) {
        this.plugin.renameTask(this.task.id, title);
        if (this.task.status !== status) {
          const order = this.plugin.tasksIn(status).length;
          this.plugin.moveTask(this.task.id, status, order);
        }
      } else {
        this.plugin.addTask(title, status);
      }
      this.close();
    };

    ok.addEventListener('click', submit);
    cancel.addEventListener('click', () => this.close());
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
        ev.preventDefault();
        submit();
      }
    });
  }

  onClose() {
    this.contentEl.empty();
  }
}

/* ------------------------------------------------------------------ */
/* 归档面板：这里才显示每次状态变更的具体时间                            */
/* ------------------------------------------------------------------ */

class ArchiveModal extends Modal {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass('kb-modal');
    contentEl.addClass('kb-archive-modal');
    contentEl.createEl('h3', { text: '已归档任务' });

    const list = this.plugin.archivedTasks();
    if (!list.length) {
      contentEl.createEl('p', { cls: 'kb-archive-empty', text: '还没有归档的任务。已完成的任务可以在卡片上点归档按钮。' });
      return;
    }

    const wrap = contentEl.createDiv({ cls: 'kb-archive-list' });
    for (const task of list) {
      const row = wrap.createDiv({ cls: 'kb-archive-item' });
      const head = row.createDiv({ cls: 'kb-archive-head' });
      head.createSpan({ cls: 'kb-archive-title', text: task.title });
      head.createSpan({ cls: 'kb-archive-when', text: '归档于 ' + fmtTime(task.archivedAt) });

      const timeline = row.createDiv({ cls: 'kb-archive-timeline' });
      const hist = Array.isArray(task.history) ? task.history.slice() : [];
      const created = task.created || (hist[0] && hist[0].at);
      const line = timeline.createDiv({ cls: 'kb-tl-item' });
      line.createSpan({ cls: 'kb-tl-dot' });
      line.createSpan({ cls: 'kb-tl-text', text: '创建' });
      line.createSpan({ cls: 'kb-tl-time', text: fmtTime(created) });

      for (const h of hist) {
        const item = timeline.createDiv({ cls: 'kb-tl-item' });
        const dot = item.createSpan({ cls: 'kb-tl-dot' });
        dot.style.setProperty('--kb-color', statusColor(h.to));
        const text = item.createSpan({ cls: 'kb-tl-text' });
        text.setText(h.from ? statusName(h.from) + ' → ' + statusName(h.to) : '归入 ' + statusName(h.to));
        text.style.setProperty('--kb-color', statusColor(h.to));
        item.createSpan({ cls: 'kb-tl-time', text: fmtTime(h.at) });
      }

      const lastBeforeArchive = hist.length ? hist[hist.length - 1] : null;
      if (lastBeforeArchive && lastBeforeArchive.to !== 'done') {
        // 理论上不会出现（归档前会补 done 记录），这里兜底
        const item = timeline.createDiv({ cls: 'kb-tl-item' });
        item.createSpan({ cls: 'kb-tl-dot' });
        item.createSpan({ cls: 'kb-tl-text', text: '完成' });
        item.createSpan({ cls: 'kb-tl-time', text: fmtTime(task.archivedAt) });
      }
      const archItem = timeline.createDiv({ cls: 'kb-tl-item is-archive' });
      archItem.createSpan({ cls: 'kb-tl-dot' });
      archItem.createSpan({ cls: 'kb-tl-text', text: '归档' });
      archItem.createSpan({ cls: 'kb-tl-time', text: fmtTime(task.archivedAt) });

      // 从创建到归档的总耗时
      const span = (task.archivedAt || 0) - (created || 0);
      if (span > 0) {
        row.createDiv({ cls: 'kb-archive-span', text: '总历时 ' + humanize(span) });
      }

      const ops = row.createDiv({ cls: 'kb-archive-ops' });
      const restore = ops.createEl('button', { text: '恢复' });
      restore.addEventListener('click', () => {
        this.plugin.unarchiveTask(task.id);
        this.onOpen();
      });
      const del = ops.createEl('button', { text: '删除', cls: 'mod-warning' });
      del.addEventListener('click', () => {
        this.plugin.deleteTask(task.id);
        this.onOpen();
      });
    }
  }

  onClose() {
    this.contentEl.empty();
  }
}

function humanize(ms) {
  const m = Math.round(ms / 60000);
  if (m < 60) return m + ' 分钟';
  const h = Math.floor(m / 60);
  if (h < 24) return h + ' 小时 ' + (m % 60) + ' 分';
  const d = Math.floor(h / 24);
  return d + ' 天 ' + (h % 24) + ' 小时';
}

module.exports = KanbanPlugin;
