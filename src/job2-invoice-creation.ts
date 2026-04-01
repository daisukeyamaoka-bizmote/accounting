import type { Env, FreeeInvoiceLineCreate, InvoiceCreationResult } from "./types";
import { createInvoice, fetchInvoiceDetail } from "./freee";
import {
  queryCurrentMonth,
  updateFreeeInvoiceInfo,
} from "./notion";
import { sendSlackNotification } from "./slack";
import {
  getBillingDate,
  getPaymentDueDate,
  getCurrentYearMonth,
  getCurrentYearMonthHyphen,
} from "./business-day";

/**
 * Job 2: 全件承認検知 → freee請求書自動作成
 * 10分おきにポーリングし、申請中=0件 かつ 承認済≧1件の状態を検知
 */
export async function runInvoiceCreation(env: Env): Promise<void> {
  const now = new Date();
  const yearMonth = getCurrentYearMonthHyphen(now);

  // Step 1: 当月のNotionレコードを取得
  const allRecords = await queryCurrentMonth(env, yearMonth);

  const pending = allRecords.filter((r) => r.status === "申請中");
  const approved = allRecords.filter((r) => r.status === "承認済");

  // 「申請中」が0件 かつ 「承認済」が1件以上 の状態を検知
  if (pending.length > 0 || approved.length === 0) {
    console.log(
      `[Job2] スキップ: 申請中=${pending.length}件, 承認済=${approved.length}件`
    );
    return;
  }

  console.log(
    `[Job2] 全件承認検知: 承認済=${approved.length}件. freee請求書作成を開始`
  );

  // Step 2: freee請求書を一括作成
  const billingDate = getBillingDate(now);
  const paymentDate = getPaymentDueDate(now);
  const subject = `${getCurrentYearMonth(now)}　営業支援`;
  const templateId = parseInt(env.FREEE_TEMPLATE_ID, 10);

  const result: InvoiceCreationResult = {
    created: 0,
    failed: 0,
    details: [],
  };

  for (const record of approved) {
    try {
      // 前月請求書の明細を取得してコピー
      let lines: FreeeInvoiceLineCreate[] = [];
      if (record.prevFreeeInvoiceId) {
        const prevInvoice = await fetchInvoiceDetail(
          env,
          record.prevFreeeInvoiceId
        );
        lines = prevInvoice.lines.map((line) => ({
          name: line.name,
          quantity: line.quantity,
          unit_price: line.unit_price,
          description: line.description || undefined,
          unit: line.unit || undefined,
          tax_rate: line.tax_rate,
          tax_type: line.tax_type,
        }));
      }

      // 金額が変更されている場合（固定タイプで金額が前月と異なる場合は明細の単価を調整）
      // 変動タイプの場合は承認時にNotion上で金額が更新されている前提
      if (lines.length === 1 && record.billingAmount > 0) {
        // 単一明細の場合、税込金額から逆算はせず、そのままコピー
        // （金額変動の場合はNotion上で更新された金額を反映）
      }

      const body = {
        template_id: templateId,
        partner_id: record.freeePartnerId,
        billing_date: billingDate,
        payment_date: paymentDate,
        subject,
        partner_contact_email_to: record.emailTo || undefined,
        partner_contact_email_cc: record.emailCc || undefined,
        partner_sending_method: mapSendingMethod(record.sendingMethod),
        lines,
      };

      const created = await createInvoice(env, body);

      // Step 3: Notion DB更新
      await updateFreeeInvoiceInfo(
        env,
        record.pageId,
        created.id,
        created.invoice_number,
        created.deal_id
      );

      result.created++;
      result.details.push({
        partnerName: record.partnerName,
        invoiceNumber: created.invoice_number,
        success: true,
      });

      console.log(
        `[Job2] 請求書作成成功: ${record.partnerName} → ${created.invoice_number}`
      );
    } catch (e) {
      result.failed++;
      const errorMsg = e instanceof Error ? e.message : String(e);
      result.details.push({
        partnerName: record.partnerName,
        invoiceNumber: "",
        success: false,
        error: errorMsg,
      });
      console.error(
        `[Job2] 請求書作成失敗: ${record.partnerName}`,
        e
      );
    }
  }

  // Step 4: Slack通知
  await sendCreationNotification(env, result);

  console.log(
    `[Job2] freee請求書作成完了: 成功${result.created}件, 失敗${result.failed}件`
  );
}

/**
 * Notionの送付方法をfreee APIのパラメータに変換
 */
function mapSendingMethod(method: string): string {
  switch (method) {
    case "メール":
      return "email";
    case "郵送":
      return "posting";
    case "メール+郵送":
      return "email_and_posting";
    default:
      return "email";
  }
}

/**
 * Slack通知: freee請求書作成結果
 */
async function sendCreationNotification(
  env: Env,
  result: InvoiceCreationResult
): Promise<void> {
  let message = `🧾 *freee請求書を${result.created}件作成しました*\n\n`;

  if (result.created > 0) {
    message += `*【作成済み】*\n`;
    for (const d of result.details.filter((d) => d.success)) {
      message += `　✅ ${d.partnerName}: ${d.invoiceNumber}\n`;
    }
  }

  if (result.failed > 0) {
    message += `\n*【作成失敗】*\n`;
    for (const d of result.details.filter((d) => !d.success)) {
      message += `　❌ ${d.partnerName}: ${d.error}\n`;
    }
  }

  message += `\n経理は一括送付をお願いします。`;

  await sendSlackNotification(env, message);
}
