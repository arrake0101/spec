# `spec` (v0.3) — SQLite 需求状态图谱与六视图实时工作台

面向 `pi`、Claude Code、Cursor 等任意 Agent 框架的项目状态与需求演进工具。

## 六大工作台视图（`ui/viewRegistry.tsx` 插件架构）

1. **推进看板（Kanban）**：5 阶段自动推导生命周期（`🟡 待拍板 → 🔒 等待前置 → 🎯 就绪可开工 → ⚡ 建造/重验中 → ✅ 已落地` + 可选 `✂️ 延后不做` + 模块泳道切换）
2. **故事地图（Story Map）**：横轴业务阶段步骤（`--step`） × 纵轴版本切刀（`--tier mvp|v1|v2|cut`），自动预警切刀倒挂
3. **依赖拓扑（DAG）**：Dagre 自动分层有向图（`LR / TB` 切换，点击高亮上下游牵连链）
4. **耦合矩阵（Matrix）**：需求 × 源码文件/模块映射，自动标出多需求共用热点文件
5. **业务状态图（Statechart）**：核心业务对象的状态流转图及每条迁移边挂载的需求卡片（`spec flow set`）
6. **账本与底表（Ledger & DB）**：一页切换「💬 对话拍板决策账本（`Q1..Qn`）」与「🗄️ SQLite 5 张底表实时透视」

右侧详情抽屉默认按需展开，支持一键收起归零释放画布宽度，测试通过日志默认折叠为单行摘要。

## SQLite 5 张透明底表

- `reqs`：`id, title, module, step, tier, rule, files_json, test_cmd, req_hash, created_at, updated_at`
- `req_deps`：`req_id -> dep_id`（外键 `ON DELETE RESTRICT` + DAG 环检测）
- `questions`：`id, ask, blocks_json, status, answer, created_at, resolved_at`
- `verifications`：`req_id, req_hash, file_hashes_json, command, exit_code, passed, duration_ms, output_excerpt, verified_at`
- `flows`：`id, entity, from_state, to_state, trigger_event, reqs_json, created_at, updated_at`

## 常用命令

```powershell
# 初始化项目并安装 pi 技能 + AGENTS.md 引导
spec init --pi

# 维护需求节点与版本切刀
spec req set R1 --module core --step "1.基础模型" --tier mvp --title "棋盘与方块" --rule "..." --files src/core/board.ts --test "npx vitest run tests/board.test.ts"
spec req set R8 --tier cut

# 维护核心业务状态流转与挂载需求
spec flow set F1 --entity "游戏局" --from "下落操控中" --to "锁定与消行" --when "方块触底锁定" --reqs R3,R5

# 登记与拍板问题
spec q add Q1 --ask "旋转采用标准 SRS 踢墙表吗？" --blocks R2
spec q resolve Q1 --answer "采用标准 SRS 踢墙表"

# 验证与后台 Git 存档
spec verify
spec commit -m "完成核心闭环"

# 启动实时六视图工作台
spec ui --port 4310
```
