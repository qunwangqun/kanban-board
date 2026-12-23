# Grouped Kanban Board

A four-column task board inside Obsidian: **Backlog / Assigned / In Progress / Done**. Drag a card into a column to change its status — the small icon in front of each card follows the status. Status-change timestamps are recorded silently (never shown on the card) and become visible as a full timeline once the task is archived.

Select several cards with Ctrl/Cmd-click and group them: grouped cards are wrapped in one dashed frame, move together, and can be dragged in and out of the group. Cards stay readable at any column width — long titles wrap and the card grows vertically, and the card editor is a multi-line textarea too.

把任务拖到哪一列就是哪个状态；多选后可以编组，同组任务被虚线框圈在一起整体移动；状态变更时间默默记录，归档后能看到完整时间线。下面的中文说明更详细。

## Install

**From the community plugins browser** (after this plugin is accepted): Settings → Community plugins → Browse → search "Grouped Kanban Board".

**Manually**: copy `main.js`, `manifest.json` and `styles.css` into `<your vault>/.obsidian/plugins/kanban-board/`, then enable it in Settings → Community plugins.

## Features

- Four fixed columns with their own colors and status icons
- Drag & drop between columns and within a column; drop position decides the order
- Multi-select grouping: grouped tasks share one dashed frame (2.6px), the frame follows the group when it moves across columns
- Silent status history: timestamps are stored on every status change but hidden until the task is archived
- Archive column: archived tasks show their complete status timeline
- Long titles wrap to the column width; the card editor is a multi-line textarea (Enter saves, Shift+Enter inserts a line break)
- Optional Excalidraw handwriting font for card titles
- **Works on phones**: drag with a finger, long-press a card for the full menu, columns scroll sideways on narrow screens
- All data lives in the plugin's `data.json` — no notes are created or modified

---

## 中文说明

Obsidian 里的四列看板：**未进行 / 已分配 / 进行中 / 已完成**。任务拖到哪一列就是哪个状态，卡片前面的小圆图标跟着状态变；状态变更时间会默默记下来，卡片上不显示，等任务归档后在归档面板里能看到完整时间线。

## 安装

1. 把 `kanban-board` 整个文件夹放到 `你的库/.obsidian/plugins/` 下
2. Obsidian → 设置 → 第三方插件 → 刷新 → 启用 **Kanban Board**

## 用法

### 打开看板

- 左侧栏的看板图标（拖动条），或
- 命令面板（`Ctrl+P`）→ `Kanban Board: 打开看板`

### 操作

| 想做的事 | 怎么做 |
|---|---|
| 改状态 | 把卡片拖到目标列的任意位置（列内位置也由落点决定） |
| 同列调顺序 | 拖到同一列的另一张卡片上方/下方 |
| 多选 | `Ctrl`（Mac 上 `Cmd`）点卡片，再点一次取消；点空白处清空选择 |
| 编组 | 选中 2 张以上 → 顶栏「编组」，或右键 → 把选中的 N 个任务编成一组 |
| 编组的视觉效果 | 同组且挨在一起的任务会被一圈虚线框圈住，框色跟随所在列的颜色 |
| 换组 | 在**同一列**里把卡片拖进另一组虚线框里，松手就并入该组 |
| 脱离编组 | 在同一列里把卡片拖到虚线框外面（这一列里本组还有其他成员时）；或右键 → 解散该编组（整组一起散） |
| 新建任务 | 列标题右边的 `+`，或顶栏「新建任务」 |
| 编辑标题 | 双击卡片，或右键 → 编辑标题 |
| 归档 | 已完成卡片悬停时右上角的归档图标；或右键 → 归档；或列标题的「归档」一次归档全部 |
| 查看归档 | 顶栏「归档 N」按钮 |
| 恢复 / 删除归档任务 | 归档面板里每条右侧的按钮 |

## 手机 / 平板

从 1.3.0 起拖拽改成指针事件（Pointer Events），鼠标和手指都能拖：

| 想做的事 | 手机上怎么做 |
|---|---|
| 换状态 | 手指按住卡片**横向**一拖，松手落在目标列就行（不用长按） |
| 同列调顺序 | 长按卡片约半秒，卡片浮起后上下拖到目标位置松手 |
| 打开完整菜单 | 长按卡片（不移动）后松手，等同电脑上右键：换状态、选中、编组/解散、编辑、归档、删除都在里面 |
| 多选编组 | 长按 →「选中（可多选）」逐张加进来 → 顶栏「编组」 |
| 新建任务 | 列标题右边的 `+` |
| 编辑标题 | 长按 →「编辑标题」（也可以双击卡片） |
| 看别的列 | 看板整体左右滑动，一屏大约露出一列半 |

手机上纵向滑动是滚动列表、横向滑动是拖卡片，两者不打架。

### 编组规则

- 编组跟着任务走：把组里某个任务拖到别的列改状态，它在新列里依旧带虚线框，和原来的组还算同一组
- **换分区不改编组**：跨列拖动只改状态和次序，不会因为落点在某个组员上下就被拽进那组
- **单条也能自由挪**：某一列里本组只有这一条任务时，在列内上下拖动不会丢掉组号
- **同组任务会自动聚拢**：一次状态切换后如果有两个同组任务落进同一列，插件会把它们排到一起，共用同一个虚线框（中间不会被别的卡片隔开）
- **组里只剩 1 条任务时自动散组**：组号会被清掉，不会残留一个只有自己的组
- 出组：在同一列里把卡片拖到虚线框**外面**松手即可（拖到别的组框里就是换组）
- 右键 →「移出编组（只移这一个）」单独出组；右键 →「解散该编组」整组散开

### 字体与排版

- 卡片文字用手写体：优先用 Excalidraw 插件的小赖体（Xiaolai），拉丁字母用 Virgil，都没有时退回系统楷体
- 长标题不再单行省略：按当前列的宽度自动换行，卡片跟着变高

### 状态与图标

| 状态 | 颜色 | 卡片前置图标 |
|---|---|---|
| 未进行 | 橙 | 空心圆环 |
| 已分配 | 绿 | 圆环 + 中心点 |
| 进行中 | 蓝 | 圆环 + 半填充 |
| 已完成 | 紫 | 实心圆 + 勾 |

### 时间记录

- 每次跨列移动都会记一条 `{时间, 从哪个状态, 到哪个状态}`，**看板上完全不显示**
- 归档时如果任务还没到「已完成」，会先补一条完成记录，保证时间线完整
- 归档面板里逐条列出：创建 → 每一步状态变更 → 归档，右侧是具体日期时间，最后给出「总历时」
- 所有时间都用本地时区，格式 `2026-12-17 05:19`

## 数据存在哪

`插件目录/data.json`：

```json
{
  "tasks": [
    {
      "id": "kxxx",
      "title": "任务1",
      "status": "todo",
      "order": 0,
      "created": 1765912345678,
      "history": [
        { "at": 1765912345678, "from": null, "to": "todo" },
        { "at": 1765912999000, "from": "todo", "to": "done" }
      ],
      "archived": false,
      "archivedAt": null,
      "group": null
    }
  ]
}
```

- `status` 取值：`todo` / `assigned` / `doing` / `done`
- `order` 是列内顺序
- `group` 是编组 id，`null` 表示不属于任何组
- `history` 就是状态时间线，只有归档面板会读它
- 归档任务保留在同一个数组里（`archived: true`），随时能恢复

## 更新记录

- **1.3.0**：**手机可用**——拖拽改成 Pointer Events（手指横向拖动换列、长按后上下拖调顺序），长按松手等同右键（菜单里新增「移到…」直接改状态）；窄屏一屏约一列半、看板整体左右滑；触屏上归档按钮常显；顺带修了恢复归档任务时 order 多算一位的小问题。
- **1.2.2**：编辑/新建任务的标题框改为多行——随内容自动长高、超过弹窗宽度自动换行，Shift + 回车换行、回车保存；标题里保留换行，卡片上按原样分行显示（列内超长仍然自动折行）。
- **1.2.1**：编组判定不再看左右邻居——①列内移动"本列只有这一条"的组员不再丢组；②换分区时落在组员下方/上方不再被自动并入该组（跨列只改状态，换组请在同一列里拖进框）；③组里只剩 1 条任务时自动清空组号。
- **1.2.0**：修好拖不出编组（同列拖到虚线框外即出组），状态切换后同组任务自动聚拢共用一个框，编组虚线加粗；右键新增「移出编组（只移这一个）」。
- **1.1.0**：多选编组（同组虚线框、可拖拽换组、右键解散）、状态变化后编组保留、卡片手写字体（Excalidraw 小赖体 / Virgil）、长标题按列宽自动换行。
- **1.0.0**：首个版本。四列拖拽看板、完成即归档、状态时间线（仅归档可见）、图标随状态同步、新建/编辑/删除任务、全部归档。

## 已知限制

- 看板是**全库一块**（数据在插件 data.json），不跟单个笔记绑定；如果需要「每个笔记一块看板」，可以改成读写在笔记的代码块里。
- 列名与颜色固定为这四种（对应你给的图）；要加列或换配色告诉我。
- 移动端可点按，但拖拽体验以桌面端为准。
