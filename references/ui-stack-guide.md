# UI 选型速查手册（AI 协作参考）

> 给 Agent：按产品形态与场景挑一套主力底座，遵循 **Mobbin 参考寻证 → Figma / `.spec/tokens.css` 令牌贯通 → 多变体原型预览 → 反 AI 塑料感禁令**，方案用一句话向人类说清「场景 → 推荐组合 → 理由」。

---

## 1. 按场景与终端形态选择底座

| 场景 / 终端形态 | 推荐底座与组合 | 适用边界与说明 |
| :--- | :--- | :--- |
| **桌面端 / 运维台 / 高密度效率工作台（React）** | `Coss UI` 或 `shadcn/ui + Kibo UI` | 追求克制紧凑、高信息密度选 `Coss UI`（React + `@base-ui/react` + Tailwind）；需要复杂数据表、文件拖拽区等重型复合控件选 `shadcn/ui + Kibo UI`。 |
| **AI 应用 / 数据型 Web SaaS（React）** | `shadcn/ui + Kibo UI` | 覆盖多模态输入框、流式消息区、高级筛选表等易手写翻车的业务控件。 |
| **产品官网 / 营销落地页（React）** | `shadcn/ui` + `Magic UI` / `Aceternity UI` / `React Bits` | `shadcn/ui` 搭整体骨架，动效库仅限首屏 Hero 与 1~2 个核心展示块，**严禁混入日常效率工作台**。 |
| **非 React Web / 轻量模板 / 静态原型草图** | `HTMX / Alpine.js / 原生 ES Module + .spec/tokens.css`（仅已本地构建打包时可配 `Preline UI + Tailwind CSS`） | 适合 Go / Python / Rust 服务端直出页面，以及 `.spec/prototypes/*.html` 与 `.spec/prototypes/<screen>/{a,b}.html` 零构建静态原型草图；**静态原型严禁引用任何 Preline/Tailwind 远程 CDN**。 |
| **原生桌面与移动端界面** | Apple：`SwiftUI`<br>Android：`Jetpack Compose`<br>跨平台桌面壳：`Tauri 2` / `Wails v3` | 原生端直接采用平台官方声明式组件与系统语义色；`Tauri 2` / `Wails v3` Web 视图复用 `.spec/tokens.css` 与上述 Web 底座。 |
| **TUI 终端界面样式** | Go：`Lipgloss`（配 `Bubble Tea`）<br>Python：`Rich` / `Textual`<br>Rust：`Ratatui` 语义色板 | 统一使用终端自适应语义色与清晰边框留白，避免刺眼纯色全屏背景块与窄终端折行错位。 |
| **非标重交互 / AI 操控测试原语** | `Vercel UI SDK`（**Beta / 实验期**）+ Tailwind CSS | 跨框架无样式行为原语（内置 `snapshot/act` 接口）；仅在新造非标自定义交互或跨框架组件时按需叠加，既有项目不强推全量重写。 |
| **拟物小工具 / 硬件质感控制面板** | `Tactile UI`（**商业套件 / 需确认授权**）+ `Bencho` | 提供旋钮、拨杆、机械数字表与物理弹簧微交互；选用 `Tactile UI` 前必须向人类说明商业授权要求并获确认，未确认时回退 `Coss UI` / `shadcn/ui`。 |

---

## 2. Mobbin + Figma + `.spec/tokens.css` 视觉连续性与反 AI 塑料感规范

1. **参考寻证（Mobbin MCP）**：
   - 若宿主环境已接入 `mobbin_mobbin`，在设计新界面或重构版式前，先调用 `search_screens` / `search_flows` 检索 2~3 个真实上线标杆产品界面（如 Linear、Plane、Productboard、GitLab、Raycast 等），锁定空间分栏比例、信息密度与主次操作层级，并在设计说明中附上对应的 `mobbin_url`。
2. **Figma 画布协同与配额自适应（Figma MCP）**：
   - **已有 Figma 设计稿时**：若用户提供 Figma URL（例如 `https://www.figma.com/design/AltEGKCjOODnSzFMt3YVaA`），调用 `get_design_context` / `get_variable_defs` 提取语义颜色、字号、圆角与间距写入本地 `.spec/tokens.css`，并通过 `spec screen set <S-ID> --figma https://www.figma.com/design/AltEGKCjOODnSzFMt3YVaA` 绑定至图谱，在工作台中一键联动查看。
   - **从零在 Figma 建稿时**：动工前必须先调用 `whoami` 核查账户套餐（注意 Figma Starter 免费版仅支持单模式变量，且存在月度 MCP 工具调用次数硬上限，写画布时务必合并为单次批处理脚本完成）；一旦遇到配额受限或处于无 Figma 的纯终端环境，立即无缝回退至本地 `.spec/tokens.css` + `.spec/prototypes/<screen>/{a,b}.html` 多变体静态草图，绝不阻塞交付。
3. **令牌贯通与离线零 CDN**：
   - 所有静态原型（`.spec/prototypes/*.html` 及 `.spec/prototypes/<screen>/{a,b}.html`）必须离线零外链运行，统一通过相对路径引用本地 `.spec/tokens.css`（`@import "../tokens.css"` 或 `../../tokens.css`），**严禁引用 `cdn.tailwindcss.com`、`preline`、`jsdelivr`、`unpkg`、`cdnjs` 或 Google Fonts 等任何远程 CDN 脚本/样式**；
   - 拍板通过后，正式前端组件直接复用同一份 `.spec/tokens.css` 语义变量（背景、卡片、边框、正文、弱化文本、状态色），并用 `spec ui-check` 在 `1280x800,720x800,390x844` 多视口下验证零横向溢出、零断链与文本对比度。
4. **反 AI 塑料感禁令（Anti-AI-Slop）**：
   - **严禁无意义紫蓝渐变**：禁止大面积紫粉/蓝紫霓虹渐变背景、发光描边与悬浮炫光球；
   - **严禁毛玻璃滥用**：除极少数顶栏/浮层外，禁止到处堆砌高模糊 `backdrop-blur` 破坏正文可读性；
   - **严禁 Emoji 充当功能图标**：禁止在按钮、导航栏、表格头或状态徽章中塞入 `🚀`、`✨`、`🔥` 等 Emoji（统一使用简洁 SVG 图标或克制的语义色圆点）；
   - **严禁假 KPI 万能仪表盘凑数**：非数据大屏类产品，禁止在页面顶部硬塞 4 张无真实业务意义的汇总数字大卡片挤占首屏主工作区；
   - **每屏唯一主视觉焦点**：明确首屏核心作业区（如推进看板、代码/文档工作区、分诊列表），把总纲说明与低频元数据收进可折叠右侧属性栏或抽屉。

---

## 3. 协作与拍板原则

1. **一套底座打底**：按钮、选择器、抽屉、表格一律复用选定底座与语义令牌，不混搭多套重样式库。
2. **多方案用 A/B 原型说话**：当布局存在实质分歧（如三栏分诊台 vs 列表加抽屉）时，可在 `.spec/prototypes/<screen>/a.html` 与 `b.html` 落地轻量对比草图供工作台同屏切换预览。
3. **简洁提案请人类拍板**：正式 UI 底座组合或布局变体存在取舍时，按「场景 → 推荐组合 → 一句话理由」汇总请人类一轮拍板后再进入正式编码。
