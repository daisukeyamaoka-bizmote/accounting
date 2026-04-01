-- freee OAuthトークン管理テーブル
CREATE TABLE IF NOT EXISTS oauth_tokens (
  id INTEGER PRIMARY KEY DEFAULT 1,
  access_token TEXT NOT NULL,
  refresh_token TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 初期レコード（wrangler secret put 後に手動で初回トークンを登録）
INSERT OR IGNORE INTO oauth_tokens (id, access_token, refresh_token, expires_at)
VALUES (1, '', '', 0);
