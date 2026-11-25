# UI 选型速查手册（AI 协作参考）

> 给 Agent：按场景挑一套主力底座，按需叠加增强件；不手搓基础控件，方案一句话说清组合与理由。

---

## 1. 按场景直接选

| 场景 | 推荐组合 | 说明 |
| :--- | :--- | :--- |
| **桌面端 / 运维台 / 效率工作台** | `Coss UI` 或 `shadcn/ui + Kibo UI` | 追求克制高密度选 `Coss UI`；需要复杂表格、拖拽、看板选 `shadcn + Kibo UI`。 |
| **AI 应用 / 数据型 Web SaaS** | `shadcn/ui + Kibo UI` | 直接覆盖 AI 输入框、文件拖拽区、高级表格等最容易手写翻车的组件。 |
| **产品官网 / 营销落地页** | `shadcn/ui` + `Magic UI` / `Aceternity UI` / `React Bits` | `shadcn` 搭骨架，动效库只放首屏 Hero 与 1~2 个展示区块。 |
| **非标重交互 / 跨框架 / AI 操控与交互测试** | `Vercel UI SDK` + Tailwind CSS | 适合成品库没有的自定义交互，或 Vue/Svelte/Web Components 项目；自带 `snapshot/act` 接口供 AI 操控与高速单测。React 项目里可与 `shadcn/Coss` 同页各管各的块，也可替换 `shadcn` 底层交互。 |
| **精致小工具 / 硬件感控制面板** | `Tactile UI` + `Bencho` | 旋钮/拨杆等硬件触感 + 物理弹簧微交互与按键音，外围用 Tailwind 排版。 |
| **静态 HTML 原型 / 非 React 模板页** | `Preline UI` + Tailwind CSS | 零 React、无构建步骤，适合 `.spec/prototypes/*.html` 等单页草图或 Go/Python/Rust 模板。 |

---

## 2. 11 个库各自做什么

### 主力底座（一个项目选一套）
- **[shadcn/ui](https://ui.shadcn.com)**：React + Tailwind 源码拷入，生态最全，通用首选。
- **[Coss UI](https://coss.com/ui)**：Cal.com 开源（React + Base UI + Tailwind），风格紧凑克制，适合效率与桌面软件。
- **[Preline UI](https://preline.co)**：200+ 纯 HTML + Tailwind 区块，不依赖 React。

### 场景增强（按需叠在底座上）
- **[Kibo UI](https://kibo-ui.com)**：专为 `shadcn/ui` 补齐复杂表格、文件拖拽、AI 输入框、看板等重型组件。
- **[Magic UI](https://magicui.design)** / **[Aceternity UI](https://ui.aceternity.com)** / **[React Bits](https://reactbits.dev)**：官网动画区块、3D/光效 Hero、动效文字与背景；**仅用于官网展示，不用于日常效率工具**。
- **[Bencho](https://bencho.dev)**：150+ 物理弹簧微交互与合成音效（支持 MCP），适合局部 1~3 处关键交互点睛。
- **[Tactile UI](https://tactileui.dev)**：真实硬件质感旋钮、拨杆、机械数字表，适合拟物小工具或局部点睛。

### 无样式底层行为（只管键盘、焦点、状态，不带样式）
- **[Vercel UI SDK](https://ui-sdk.dev)**（Beta）：跨框架交互原语，内置 `snapshot/act` 让 AI 直接读写和操作界面。适合新造非标组件或自带 AI 操控的新模块；**已有老项目不必为它全量重写旧组件**。
- **[Radix Primitives](https://radix-ui.com/primitives)**：成熟的 React 无样式底件；常规项目直接用 `shadcn/ui` 即可，仅从零打造独立设计系统时单独使用。

---

## 3. 协作原则

1. **一套底座打底**：按钮、表单、弹窗、表格一律复用选定的底座，不手写简陋原生控件。
2. **动效克制**：效率工具不堆炫酷特效；官网单页重动效不超过 2~3 处。
3. **简洁提案**：给人类拍板时，只给「场景 → 推荐组合 → 一句话理由」，不铺陈无关选项。
