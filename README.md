# 股得人生 Good Life

多人掛機經營＋虛擬股市。開公司、請人、蓋樓、上市，跟全伺服器的人合作或互相併吞，24 小時開盤，每週一結算。

規則與數值見 [遊戲設計](docs/遊戲設計.md)（經營、股價、新聞）與 [大亂鬥設計](docs/大亂鬥設計.md)（挖角、銀行、集團、併購、媒體、政府、結盟、鑽石）。遊戲幣與獎勵不能兌換現金或獎品。

## 開發

需要 Node.js 24。

```sh
npm ci
npm run dev        # http://127.0.0.1:5173 ，邀請碼 goodlife-dev，資料存在 data/pg（內嵌資料庫）
npm test           # 規則、API 與資料庫測試
npm run typecheck
node scripts/siege.ts 6   # 模擬一到四個人打一家公司，多久會下市、倒閉
npm run balance    # 模擬各種打法四週後的淨資產，改數值後一定要跑
node scripts/insider.ts # 內線情報是不是每次都準、一次能賺多少，改 server/insider.ts 後要跑
node scripts/ads.ts     # 連買新聞、聯手買、配合槓桿會不會穩賺，改新聞的價錢與效果後要跑
node scripts/amends.ts  # 朋友或小號故意收買，能搬走多少錢，改違約金、套現或補助金後要跑
node scripts/ring.ts    # 一個開槓桿、一個買新聞的人會不會被抓、一般玩家會不會被誤抓，改內線交易的門檻後要跑
node scripts/force.ts   # 找一群人互相對敲、推高再出場能不能從系統賺到錢，改多空力道、槓桿、做空或手續費後要跑
node scripts/pace.ts    # 模擬突發抉擇與公司狀況的次數、罰款與倒閉，改頻率或賭注後要跑
```

改規則後，另外用這兩個工具實際玩過：

- `scripts/play/world.ts` 開一個時間加速的多人試玩場，`scripts/play/play.ts` 用文字介面進場操作。
- `scripts/play/e2e.mjs` 用真的瀏覽器把主要功能點一遍（桌面與手機），用法寫在檔案開頭。

| 位置 | 內容 |
| --- | --- |
| `shared/economy.ts` | 全部數值與公式，前後端共用 |
| `shared/arena.ts` | 對抗玩法與鑽石的全部數值 |
| `shared/logos.ts` | 公司標誌的圖案、顏色與外框 |
| `server/content.ts`、`server/gambles.ts` | 公司名稱、新聞、梗、突發抉擇的文字 |
| `server/troubles.ts`、`shared/trouble.ts` | 公司狀況：會罰錢的事件、處理方式與罰款 |
| `server/game.ts` | 遊戲規則與股價引擎，所有金錢變動都在這裡 |
| `server/waves.ts` | 黑天鵝與牛市：全部股票一起跌、一起漲；頻率與幅度在 `WAVE`，改完跑 `node scripts/waves.ts` |
| `server/insider.ts` | 內線情報：突發抉擇花錢買，十分鐘內一定發生（很多人對做時漲不上去）；價格與幅度在 `INSIDER`，改完跑 `node scripts/insider.ts` |
| `server/force.ts` | 多空力道：做多推高、做空壓低電腦公司的股價；數值與防刷的原因在 `FORCE`，改完跑 `node scripts/force.ts` |
| `server/mega.ts` | 全服大事件：預告、倒數、揭曉；頻率在 `ODDS`，機率與幅度在 `shared/economy.ts` 的 `MEGA` |
| `server/push.ts` | 推播通知：訂閱、加密、發送；金鑰自動產生，存在資料庫 |
| `server/pros.ts`、`career.ts`、`money.ts`、`politics.ts`、`shop.ts` | 人才池、公司形象與工時、銀行與併購、媒體政府與結盟、鑽石 |
| `scripts/codes.ts` | 產生鑽石兌換碼 |
| `shared/sale.ts`、`server/pay.ts`、`server/ecpay.ts` | 買鑽石：包裝與價格、訂單與入帳、綠界介接 |
| `scripts/orders.ts`、`scripts/ecpay-setup.sh` | 買鑽石的訂單與退款、在正式主機放綠界密鑰 |
| `server/store.ts` | 狀態寫入與讀回資料庫 |
| `server/app.ts` | 登入、API、每秒推播 |
| `web/src/scene/` | Three.js 立體大樓與城市 |

## 運作方式

股價每秒在伺服器記憶體裡計算；每 10 秒與每次玩家操作後寫進 PostgreSQL。重新啟動時會補算停機期間的行情與掛機收入。

- **只能跑一個伺服器**。啟動時會取得資料庫鎖，第二個會等待。
- 寫入失敗或資料庫斷線時會主動結束，由 Kubernetes 重新啟動並從資料庫讀回。
- 必要環境變數：`INVITE_CODE`、`DATABASE_URL`、`APP_ORIGIN`（見 `.env.example`）。

## 部署

**每次上線都要在 `web/src/releases.ts` 最上面加一筆更新紀錄**：`date` 寫台北的上線日期，`list` 一行一件事，寫玩家看得懂的白話。玩家在齒輪「設定」看得到。第幾版＝總共上線過幾次，會自己算。好幾個 PR 一起上線算同一版，寫在同一筆；拿掉某一項就刪掉那一行；拖到隔天才上線要改日期。

`deploy/k3s/goodlife.yaml` 是 VPS Master 的設定。合併到 `main` 後，CI 會測試、建置映像、用正式機的資源上限實際啟動並重啟一次，再推到私有 GHCR。

### 綠界付款

- 程式在 `server/ecpay.ts`（檢查碼、表單、查詢）與 `server/pay.ts`（訂單、入帳、對帳、退款）。`npm run dev` 用綠界公開的測試商店，不會真的扣款。
- 部署工具只換映像，不會套用 yaml，所以密鑰要在正式主機上放。這個指令會一次問一個值，並重新啟動遊戲：
  `bash <(curl -fsSL https://raw.githubusercontent.com/andy04912/GoodLife/main/scripts/ecpay-setup.sh)`，最後加 `off` 就停止收款。
- 看訂單：`kubectl -n goodlife exec deploy/game -- node scripts/orders.ts 30`（最近 30 天）。
- **HashKey、HashIV 不能寫進這個 repo、紀錄或對話。**

PostgreSQL 的 Pod 標籤 `app.kubernetes.io/name=postgres` 不能改，主機的每日備份靠它找到資料庫。

## 公測與玩家資料

2026-12-29 起是公測，帳號、公司和進度都保留，不再清檔。

- `shared/beta.ts` 的 `season` **不要改**：加 1 再上線就會清檔，伺服器啟動時會把舊的資料表整批搬到資料庫的 `season_舊季數`，所有人重新開始。有測試擋住，改了就不能部署。
- 萬一誤清，要救回資料：先停伺服器，刪掉 `public` 裡的新資料表，再把 `season_N` 的資料表 `ALTER TABLE … SET SCHEMA public` 搬回來。

邀請連結：`https://網址/#invite=邀請碼`，點開就會帶入邀請碼。放在 `#` 後面，所以不會傳到伺服器。用 LINE 傳的話寫成 `https://網址/?openExternalBrowser=1#invite=邀請碼`，會直接用手機的瀏覽器打開，才能加入主畫面。邀請碼不要寫進這個 repo。

連結最後加 `&skin=note`，電腦打開就是記事本外觀（`web/src/note.css`、`Note.tsx`、`skin.ts`）；按 `Esc` 換成會議紀錄，深淺在「設定」或「檢視」選單切換（沒選過就跟著電腦的設定）。改畫面後跑 `scripts/play/note.mjs` 檢查，深色淺色都要跑。

## 標誌與安裝到主畫面

- 標誌是「一綠一紅兩根 K 棒，前面一條往上的走勢線」，原稿在 `design/logo/`。改了原稿後跑 `scripts/icons.mjs` 重新產生 `web/public/icons/`。分頁小圖示 `web/public/icon.svg` 是簡化加粗版（走勢線只剩三折），登入頁用沒有底色的 `web/public/logo.svg`。
- PWA 設定在 `web/public/manifest.webmanifest` 與 `web/public/sw.js`。背景服務只快取檔名帶指紋的程式與字型，頁面永遠先問伺服器，`/api/` 完全不經過它。每次建置會自動換編號，舊快取會清掉。
- 新增 iPhone 尺寸時，在 `web/index.html` 加一行 `apple-touch-startup-image`，再跑 `scripts/icons.mjs`。
