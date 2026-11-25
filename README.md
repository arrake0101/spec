# spec 1.0 — 大道至简的 SQLite 产品图谱与三视图伴随工作台

`spec 1.0` 将产品需求管理收敛为**脱水后的四大核心板块**（剥离易腐烂的手填源码物理路径 `--files` 与底层数据表 Schema），配合**静态原型草图内嵌预览**、**同命令验证去重**、**真分波归档**以及**跨项目子树导出与 Fork 复用**。

## 核心设计

1. **四大极简图谱板块**：
   - **产品总纲（Charter）**：`goal`（一句话目标）、`form`（`cli | web | desktop` + 窗口/视觉基调说明）、`non_goals`（明确不做的红线）；未锁定时自动给出元约束告警。
   - **功能模块树（Modules/Screens → Features）**：
     - 一级节点支持 `module`（纯后台模块）与 `screen`（界面/窗口模块，支持 `layout` 空间分栏结构与 `.spec/prototypes/*.html` 原型草图内嵌预览）。
     - 二级原子功能支持确定性规则 `rule`、前置依赖 `deps`（自动环检测）、波次计划 `plan`（`active` 本波必做 | `later` 留待后续波次 | `cut` 明确砍掉）与客观可执行验收命令 `verify_cmd`（`active` 必填）。
   - **业务闭环（Flows，按需启用）**：按 `--scene` 记录状态变迁，自动执行两项元约束检查：① 非终态有入无出的死胡同/孤岛态告警；② 每条流转边至少绑定 1 个有效功能承接。
   - **拍板决策（Questions）**：阻塞对应模块或功能的未决问题；未结清前硬拦截业务源码写入（`can_code = false`），随每次 `spec commit` 通过 Git Trailer 精确绑定。
2. **验证去重与真分波归档**：
   - `spec verify` 自动合并同一次运行中完全相同的 `verify_cmd`（只跑 1 次并共享结果）。
   - `spec commit` 只需本波 `plan=active` 功能全绿且无未决问题即可存档；`later` 与 `cut` 留在树中备忘绝不阻塞当前波次。
3. **跨项目子树导出与 Fork 复用**：
   - `spec export [--module M1] -o xxx.spec-pack.json` 导出不含源码路径与历史验证记录的纯净契约包；
   - `spec import` / `spec fork` 支持 `--prefix` ID 前缀重映射防撞及冲突拦截，问题模板自动重开供新项目一轮重拍板。
4. **开局默认技术栈与 UI 选型参考（`references/` & `spec skill ref`）**：
   - 内置 `references/tech-stack-guide.md` 与 `references/ui-stack-guide.md`，随 `spec init --pi|--claude|--agents` 或 `spec skill install` 一并分发至本地技能目录，亦可通过 `spec skill ref [tech|ui|all]` 直接查阅。
   - 指引 Agent 在新项目立项时按场景自主匹配默认技术栈与 UI 底座（静态原型 `.spec/prototypes/*.html` 优先采用零构建 `Preline UI + Tailwind CSS`），一句话给出依据而不反问常规选择题。
5. **三核心视图伴随工作台**：
   - `🗺️ 产品蓝图`：产品总纲 + `Module/Screen → Feature` 两层产品树 + 依赖拓扑图 + 波次徽章与 `active / later / cut` 筛选。
   - `🖥️ 界面与状态`：`screen` 空间分栏说明与 `.spec/prototypes/*.html` 沙箱内嵌预览 + 业务状态流转图（含元约束闭环检查提示）。
   - `📦 看板与账本`：常驻 4 列推进进度表 + 右侧可折叠「已落地」竖栏 + Git 波次存档与拍板决策绑定账本。
