import type { Env } from "./types";

/**
 * Slack Incoming Webhookにメッセージを送信する
 */
export async function sendSlackNotification(
  env: Env,
  text: string
): Promise<void> {
  const res = await fetch(env.SLACK_WEBHOOK_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });

  if (!res.ok) {
    const body = await res.text();
    console.error(`Slack notification failed: ${res.status} ${body}`);
  }
}
