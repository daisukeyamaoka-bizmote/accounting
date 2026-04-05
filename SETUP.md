# bizmote 月次請求自動化 セットアップ手順

## 1. 前提条件

- Node.js 18+
- [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/install-and-update/) インストール済み
- Cloudflare アカウント（`wrangler login` で認証済み）
- freee アプリ作成済み（Client ID: `659280508374526`）

## 2. D1 データベース作成

```bash
# D1データベースを作成
wrangler d1 create accounting-db

# 出力される database_id を wrangler.toml に記入
# [[d1_databases]] の database_id = "ここに貼り付け"
```

`wrangler.toml` の `database_id` を実際の値に更新してください。

## 3. D1 スキーマ適用

```bash
# ローカルテスト用
wrangler d1 execute accounting-db --local --file=./schema.sql

# 本番用
wrangler d1 execute accounting-db --remote --file=./schema.sql
```

## 4. シークレット登録

```bash
# freee Client Secret
wrangler secret put FREEE_CLIENT_SECRET
# → freeeアプリ管理画面の Client Secret を入力

# Notion API Key
wrangler secret put NOTION_API_KEY
# → Notion Integrations で作成した Internal Integration Token (ntn_...) を入力

# Slack Webhook URL
wrangler secret put SLACK_WEBHOOK_URL
# → Slack Incoming Webhook の URL を入力
```

## 5. デプロイ

```bash
npm install
wrangler deploy
```

デプロイ後、Workers の URL が表示されます（例: `https://bizmote-accounting.xxx.workers.dev`）。

## 6. freee OAuth 初回認可

### 6-1. freee アプリのリダイレクト URI を設定

1. [freee アプリ管理画面](https://app.secure.freee.co.jp/developers) を開く
2. 対象アプリの設定を開く
3. 「コールバックURL」に以下を追加:
   ```
   https://bizmote-accounting.xxx.workers.dev/auth/callback
   ```
   ※ `xxx` はあなたの Cloudflare サブドメイン

### 6-2. ブラウザで認可

1. ブラウザで以下にアクセス:
   ```
   https://bizmote-accounting.xxx.workers.dev/auth
   ```
2. freee のログイン画面が表示されるので、bizmote の freee アカウントでログイン
3. 「許可する」をクリック
4. 「freee OAuth setup complete!」と表示されれば成功
5. アクセストークン・リフレッシュトークンが D1 に保存されます

### 6-3. （推奨）認可完了後の対応

OAuth 認可完了後、セキュリティのため `/auth` エンドポイントを無効化することを推奨します。
`src/index.ts` の `/auth` と `/auth/callback` のブロックをコメントアウトして再デプロイしてください。

## 7. Notion Integration の接続

1. [Notion Integrations](https://www.notion.so/my-integrations) でInternal Integrationを作成
2. 請求管理DBのページで「...」→「コネクト」→ 作成したIntegrationを追加
3. Integration Token を `NOTION_API_KEY` として登録済みであることを確認

## 8. 動作確認

### Cron Trigger のテスト（ローカル）

```bash
# ローカルで起動
wrangler dev

# 別ターミナルでCronを手動トリガー
curl "http://localhost:8787/__scheduled?cron=*/10+*+*+*+*"
```

### 本番でのログ確認

```bash
wrangler tail
```

## Cron スケジュール

| Cron 式 | タイミング | 処理 |
|---|---|---|
| `0 0 1-3 * *` | 毎月1〜3日 0:00 UTC (9:00 JST) | Job 1: 入金消し込み + ドラフト作成 |
| `*/10 * * * *` | 10分おき | Job 2: 承認検知 → freee請求書作成 |

※ Job 1 は第1営業日のみ実行（土日祝はスキップ）
