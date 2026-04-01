import type { Env, OAuthTokenRow } from "./types";

const TOKEN_URL = "https://accounts.secure.freee.co.jp/public_api/token";

/**
 * freee OAuthトークンを取得する。
 * 期限切れの場合はリフレッシュトークンで更新し、D1に保存する。
 */
export async function getAccessToken(env: Env): Promise<string> {
  const row = await env.DB.prepare(
    "SELECT * FROM oauth_tokens WHERE id = 1"
  ).first<OAuthTokenRow>();

  if (!row) {
    throw new Error("OAuth token not found in D1. Please run initial setup.");
  }

  const now = Math.floor(Date.now() / 1000);

  // 有効期限の5分前にリフレッシュ
  if (row.expires_at > now + 300 && row.access_token) {
    return row.access_token;
  }

  if (!row.refresh_token) {
    throw new Error(
      "Refresh token is empty. Please re-authorize the freee app."
    );
  }

  return await refreshToken(env, row.refresh_token);
}

async function refreshToken(
  env: Env,
  refreshToken: string
): Promise<string> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      grant_type: "refresh_token",
      client_id: env.FREEE_CLIENT_ID,
      client_secret: env.FREEE_CLIENT_SECRET,
      refresh_token: refreshToken,
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Failed to refresh token: ${res.status} ${body}`);
  }

  const data = (await res.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
  };

  const expiresAt = Math.floor(Date.now() / 1000) + data.expires_in;

  await env.DB.prepare(
    `UPDATE oauth_tokens
     SET access_token = ?, refresh_token = ?, expires_at = ?, updated_at = datetime('now')
     WHERE id = 1`
  )
    .bind(data.access_token, data.refresh_token, expiresAt)
    .run();

  return data.access_token;
}
