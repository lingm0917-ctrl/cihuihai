# 词汇海 · LexiQuest

> 面向英语与雅思学习者的沉浸式互动微小说 + 实景图解词汇记忆应用（Web PWA + Capacitor Android App + FastAPI 云端全栈）。

## 核心特性

- **双书架独立隔离 + 全局联动**：
  - **雅思核心书架（22 主题章）**：互动话剧剧情阅读、`EN / 双语` 一键切换、两段式防剧透词卡、同义替换破局抉择与 FSRS 间隔重复复盘。
  - **DK 实景图解书架（14 生活主题）**：按生活场景浏览与服务端分页搜索，读剧点词时自动联动展示实景联想图与整页图解灯箱。
- **云端共享缓存引擎**：
  - **混合真人语音（Edge-TTS）**：4 组英音/美音神经语音，按词/句缓存 MP3 全服共享，支持 HTTP 206 Range 流式播放与离线浏览器回退。
  - **多级单词联想图**：原书裁切 WebP + 按需文生图水粉联想图 + 中文画面记忆文案，一次生成全服账号永久复用。
  - **AI 编剧工坊**：支持任意章节一键续写 3 分钟微小说剧集，内置严格 JSON 结构与双语混排自动校验修复。
- **Apple Liquid Glass 极简视觉**：Daylight Paper 浅色主调 + Quiet Charcoal 暗色模式，原生适配 Android 15/16 状态栏安全区与物理返回键。

## 技术栈

- **前端 / App**：React 19 + TypeScript + Tailwind CSS v4 + Zustand + Framer Motion + IndexedDB (`idb`) + Capacitor 7 (Android)
- **后端**：Python FastAPI + SQLAlchemy (Async) + SQLite WAL + JWT 轮换认证 + Edge-TTS

## 本地开发

### 1. 启动后端
```bash
cd backend
cp .env.example .env
# 在 .env 中填入你的 LLM_API_KEY、JWT_SECRET、ADMIN_PASSWORD 等配置
python -m venv .venv
.venv/Scripts/activate   # Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
python seeds/seed_db.py
uvicorn app.main:app --host 127.0.0.1 --port 8100 --reload
```

### 2. 启动前端（Web 开发模式）
```bash
npm install
npm run dev
```

### 3. 打包 Android APK（Capacitor）
```bash
cp .env.capacitor.example .env.capacitor
# 编辑 .env.capacitor，填写你的线上 HTTPS 域名
cp android/keystore.properties.example android/keystore.properties
# 将签名证书 .jks 放入 android/keystore/ 并配置 keystore.properties

npm run build:app
npx cap sync android
cd android && ./gradlew assembleRelease
```

## 测试
```bash
npm test              # 前端 Vitest 单元测试
cd backend && pytest  # 后端 FastAPI 集成测试
```
