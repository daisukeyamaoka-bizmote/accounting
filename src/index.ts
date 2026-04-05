import type { Env } from "./types";
import { isFirstBusinessDay } from "./business-day";
import { runMonthlyDraft } from "./job1-monthly-draft";
import { runInvoiceCreation } from "./job2-invoice-creation";

const FREEE_AUTH_URL = "https://accounts.secure.freee.co.jp/public_api/authorize";
const FREEE_TOKEN_URL = "https://accounts.secure.freee.co.jp/public_api/token";

export default {
  /**
   * fetchハンドラ:
   * - /auth: freee OAuth初回認可（トークン取得用、初回セットアップ時のみ使用）
   * - /auth/callback: freee OAuthコールバック
   * - それ以外: 404を返す（セキュリティルール3）
   */
  async fetch(
    request: Request,
    env: Env
  ): Promise<Response> {
    const url = new URL(request.url);

    // freee OAuth 認可開始
    if (url.pathname === "/auth") {
      const redirectUri = `${url.origin}/auth/callback`;
      const authUrl = new URL(FREEE_AUTH_URL);
      authUrl.searchParams.set("client_id", env.FREEE_CLIENT_ID);
      authUrl.searchParams.set("redirect_uri", redirectUri);
      authUrl.searchParams.set("response_type", "code");
      return Response.redirect(authUrl.toString(), 302);
    }

    // freee OAuth コールバック（認可コード → トークン交換）
    if (url.pathname === "/auth/callback") {
      const code = url.searchParams.get("code");
      if (!code) {
        return new Response("Missing authorization code", { status: 400 });
      }

      const redirectUri = `${url.origin}/auth/callback`;

      const tokenRes = await fetch(FREEE_TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grant_type: "authorization_code",
          client_id: env.FREEE_CLIENT_ID,
          client_secret: env.FREEE_CLIENT_SECRET,
          code,
          redirect_uri: redirectUri,
        }),
      });

      if (!tokenRes.ok) {
        const body = await tokenRes.text();
        return new Response(`Token exchange failed: ${body}`, { status: 500 });
      }

      const data = (await tokenRes.json()) as {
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

      return new Response(
        "freee OAuth setup complete! Tokens saved to D1. You can now disable the /auth endpoint.",
        { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8" } }
      );
    }

    // それ以外は404
    return new Response("Not Found", { status: 404 });
  },

  /**
   * Cron Triggerハンドラ
   * - "0 0 1-3 * *": 月初1〜3日の0:00 UTC (= 9:00 JST) → Job 1
   * - 10分おき → Job 2
   */
  async scheduled(
    event: ScheduledEvent,
    env: Env,
    ctx: ExecutionContext
  ): Promise<void> {
    const cron = event.cron;
    console.log(`[Cron] Triggered: ${cron} at ${new Date(event.scheduledTime).toISOString()}`);

    try {
      if (cron === "0 0 1-3 * *") {
        // Job 1: 月初ドラフト自動作成
        // JSTで判定するため、UTC+9時間のDateを使う
        const jstNow = new Date(event.scheduledTime + 9 * 60 * 60 * 1000);

        if (isFirstBusinessDay(jstNow)) {
          console.log("[Cron] 第1営業日を検知。Job 1を実行します。");
          await runMonthlyDraft(env);
        } else {
          console.log("[Cron] 第1営業日ではないためスキップ。");
        }
      } else if (cron === "*/10 * * * *") {
        // Job 2: 承認検知 → freee請求書自動作成
        await runInvoiceCreation(env);
      }
    } catch (e) {
      console.error(`[Cron] Error in ${cron}:`, e);

      // エラー時もSlack通知
      try {
        const { sendSlackNotification } = await import("./slack");
        const errorMsg = e instanceof Error ? e.message : String(e);
        await sendSlackNotification(
          env,
          `🚨 *請求自動化エラー*\nCron: \`${cron}\`\nError: ${errorMsg}`
        );
      } catch {
        console.error("[Cron] Slack通知にも失敗");
      }
    }
  },
};
