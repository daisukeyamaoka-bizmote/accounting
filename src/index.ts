import type { Env } from "./types";
import { isFirstBusinessDay } from "./business-day";
import { runMonthlyDraft } from "./job1-monthly-draft";
import { runInvoiceCreation } from "./job2-invoice-creation";

export default {
  /**
   * fetchハンドラ: 外部からのHTTPアクセスを拒否（セキュリティルール3）
   */
  async fetch(): Promise<Response> {
    return new Response("Not Found", { status: 404 });
  },

  /**
   * Cron Triggerハンドラ
   * - "0 0 1-3 * *": 月初1〜3日の0:00 UTC (= 9:00 JST) → Job 1
   * - "* /10 * * * *": 10分おき → Job 2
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
