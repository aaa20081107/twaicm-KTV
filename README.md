# twaicm KTV

本機式 KTV 點歌與遙控系統。房間資料保存在伺服器記憑體中，重啟容器後會清空。

## 本機架設

1. 安裝 Docker Desktop。
2. 複製 `.env.example` 為 `.env`：

```powershell
Copy-Item .env.example .env
```

3. 編輯 `.env`，設定架設時的管理員密碼：

```env
ADMIN_PASSWORD=你要設定的密碼
```

`ADMIN_PASSWORD` 不可留空。若 `.env` 未建立或密碼未設定，`docker compose` 會在啟動前報錯。
4. 執行：

```powershell
docker compose up -d --build
```

Compose 會透過 `${ADMIN_PASSWORD:?}` 讀取 `.env`，並將密碼注入容器。密碼不會寫入程式碼或公開儲存庫。

5. 開啟 `http://localhost:3001/index.html`。

`3000` 埠若已被其他服務佔用，可在 `docker-compose.yml` 修改主機埠，例如 `3001:3000`。
