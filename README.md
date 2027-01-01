# twaicm KTV

![twaicm KTV Logo](./twaicm%20ktv.png)

twaicm KTV 是一套本機式 KTV 點歌、遙控與管理系統，使用 Node.js、Express、Socket.IO、YouTube IFrame API 與 Docker。

## 主要功能

- 大螢幕 KTV 播放頁面
- 手機遙控器點歌、暫停、重播、下一首、倒退／前進
- 歌名搜尋與 YouTube 網址／影片 ID 直接加入待播清單
- 當期歌曲與待播清單顯示
- 管理員後台控制所有包廂
- 包廂剩餘時間設定、時間到等待當曲播完
- 管理員暫停會暫停包廂時間倒數
- 管理員暫停後，手機遙控器不能解鎖
- 預設影片播放、最高畫質、字幕／播放器介面控制
- 首頁左下角版本通知，GitHub CHANGELOG.md 版本比較
- 管理後台內嵌同房號 host 畫面，無聲音、16:9 比例
- 一鍵進入包廂手機遙控控制

## 系統需求

- Windows 10/11 或其他支援 Docker 的作業系統
- Docker Desktop
- GitHub 儲存庫（可選，用於更新日誌）
- 網路連線（YouTube 搜尋、YouTube 播放、GitHub CHANGELOG）

## 本機 Docker 架設

1. 安裝 Docker Desktop 並確認 Docker 已啟動。
2. 下載或複製本專案。
3. 在專案資料夾建立 `.env`：

```powershell
cd "C:\path\to\twaicm-KTV"
Copy-Item .env.example .env
notepad .env
```

4. 在 `.env` 設定管理員密碼：

```env
PORT=3000
ADMIN_PASSWORD=請設定你的管理員密碼
GITHUB_REPO=aaa20081107/twaicm-KTV
GITHUB_TOKEN=
```

`ADMIN_PASSWORD` 不可留空。公開 GitHub 儲存庫不需要 `GITHUB_TOKEN`；私有儲存庫才需要 token。

5. 建置並啟動：

```powershell
docker compose up -d --build
```

6. 開啟：

```text
http://localhost:3001/index.html
```

如果 `3000` 埠被其他服務佔用，本專案 Compose 已映射：

```text
3001:3000
```

## 常用指令

```powershell
# 啟動
docker compose up -d

# 重建並啟動
docker compose up -d --build

# 強制重建容器
docker compose up -d --build --force-recreate

# 查看容器
docker compose ps

# 查看日誌
docker compose logs -f

# 停止
docker compose down
```

## 使用流程

### 建立包廂

1. 開啟首頁。
2. 點「建立專屬包廂」。
3. 輸入 `.env` 的 `ADMIN_PASSWORD`。
4. 系統建立 5 碼房號並開啟大螢幕 host。

### 手機遙控器

1. 掃描大螢幕右下角 QR Code。
2. 或在首頁輸入 5 碼房號後進入包廂。
3. 手機端可：
   - 搜尋歌名
   - 貼 YouTube 網址／影片 ID
   - 加入待播清單
   - 暫停／播放
   - 重播
   - 下一首
   - 倒退／前進

### 管理員後台

1. 首頁點右下角「系統管理後台」。
2. 輸入 `.env` 的 `ADMIN_PASSWORD`。
3. 可：
   - 查看所有包廂
   - 暫停／播放
   - 重播當曲
   - 下一首
   - 設定包廂剩餘時間
   - 強制關閉包廂
   - 一鍵開啟手機遙控控制
   - 卡片內查看同房號 host 畫面

## 時間規則

- 管理員設定剩餘時間後開始倒數。
- 管理員暫停時，時間倒數暫停。
- 管理員繼續播放後，暫停期間加回剩餘時間。
- 時間到後：
  - 正常歌曲等待當曲播完，再切到預設影片等待加時。
  - 預設播放時間到後，直接進入預設影片等待加時。
- 時間到後，非管理員控制鎖定。
- 管理員可加時、控制或強制關閉。

## 更新日誌與版本

首頁左下角版本按鈕會：

- 顯示目前 `package.json` 版本。
- 從 GitHub 公開儲存庫 `CHANGELOG.md` 取得最新版本。
- GitHub 最新版本高於目前版本時顯示「有新版本」。
- 點擊後開啟本站更新日誌 Modal。
- Modal 顯示完整 CHANGELOG.md。
- Modal 提供「前往 GitHub 儲存庫」按鈕。

GitHub 儲存庫：

```text
https://github.com/aaa20081107/twaicm-KTV
```

更新版本時：

1. 修改 package.json 的 `version`。
2. 更新 GitHub CHANGELOG.md 最新標題，例如 `## v1.3.0`。
3. 推送 GitHub。
4. 首頁自動比較目前版本與 GitHub CHANGELOG.md 最新版本。

## 資料保存

目前房間資料保存在伺服器記憑體中：

- 容器重啟後房間資料清空。
- 不使用 Firebase / Firestore。
- 不使用永久資料庫。
- 房間閒置 2 小時後自動回收。

## 安全注意

- `.env` 已被 `.gitignore` 排除。
- 不要把 `ADMIN_PASSWORD` 或 `GITHUB_TOKEN` 提交到 GitHub。
- 公開儲存庫不需要 `GITHUB_TOKEN`。
- 私有儲存庫若使用 API 讀取 CHANGELOG.md，需要 `GITHUB_TOKEN`。
- 目前公開 GitHub 儲存庫可以直接讀取 CHANGELOG.md，不需要 token。

## GitHub

```text
https://github.com/aaa20081107/twaicm-KTV
```

## License

目前未設定 License。若要公開發佈，請先選擇並加入 LICENSE。
