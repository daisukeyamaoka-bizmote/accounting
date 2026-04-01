import type { Env, ReconciliationResult, DraftCreationResult } from "./types";
import { fetchDeal, fetchLastMonthInvoices, fetchInvoiceDetail } from "./freee";
import {
  queryByStatus,
  updatePaymentInfo,
  createInvoicePage,
} from "./notion";
import { sendSlackNotification } from "./slack";
import {
  getBillingDate,
  getCurrentYearMonth,
  getCurrentYearMonthHyphen,
} from "./business-day";

/**
 * Job 1: 月初ドラフト自動作成
 * Step 1: 入金消し込み確認
 * Step 2: 先月freee請求書を取得
 * Step 3: Notion DBに下書き登録
 * Step 4: Slack通知
 */
export async function runMonthlyDraft(env: Env): Promise<void> {
  console.log("[Job1] 月初ドラフト自動作成を開始");

  // Step 1: 入金消し込み確認
  const reconciliation = await reconcilePayments(env);
  console.log(
    `[Job1] 入金消し込み完了: 入金確認${reconciliation.settled}件, 期日超過${reconciliation.overdue}件`
  );

  // Step 2: 先月freee請求書を取得
  const lastMonthInvoices = await fetchLastMonthInvoices(env);
  console.log(`[Job1] 先月請求書取得完了: ${lastMonthInvoices.length}件`);

  // Step 3: Notion DBに下書き登録
  const now = new Date();
  const draftResult = await createDrafts(env, lastMonthInvoices, now);
  console.log(`[Job1] ドラフト登録完了: ${draftResult.totalCreated}件`);

  // Step 4: Slack通知
  await sendJobCompletionNotification(
    env,
    reconciliation,
    draftResult,
    now
  );

  console.log("[Job1] 月初ドラフト自動作成を完了");
}

/**
 * Step 1: 入金消し込み確認
 * 「送付済」ステータスのレコードをfreee会計APIで確認し、入金済みを更新
 */
async function reconcilePayments(env: Env): Promise<ReconciliationResult> {
  const sentRecords = await queryByStatus(env, "送付済");
  const result: ReconciliationResult = {
    settled: 0,
    overdue: 0,
    overdueDetails: [],
  };

  const today = new Date().toISOString().split("T")[0];

  for (const record of sentRecords) {
    if (!record.freeeDealId) continue;

    try {
      const deal = await fetchDeal(env, record.freeeDealId);

      if (deal.status === "settled") {
        // 入金済み → Notion更新
        const paymentDate =
          deal.payments?.[0]?.date ?? today;
        const paymentAmount =
          deal.payments?.[0]?.amount ?? deal.amount;

        await updatePaymentInfo(
          env,
          record.pageId,
          paymentDate,
          paymentAmount
        );
        result.settled++;
      } else if (deal.due_date && deal.due_date < today) {
        // 支払期日超過
        result.overdue++;
        result.overdueDetails.push({
          partnerName: record.partnerName,
          amount: record.billingAmount,
          dueDate: deal.due_date,
        });
      }
    } catch (e) {
      console.error(
        `[Job1] 入金確認エラー: ${record.partnerName} (deal_id=${record.freeeDealId})`,
        e
      );
    }
  }

  return result;
}

// 変動タイプの取引先マップ
const VARIATION_TYPE_MAP: Record<string, string> = {
  エピックベース: "金額変動",
  "Zen Intelligence": "金額変動",
  美濃屋: "金額変動",
  アシオット: "明細変動",
  mocomoco: "明細変動",
};

/**
 * Step 3: 先月の請求書データから今月分のNotion DBレコードを作成
 */
async function createDrafts(
  env: Env,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  lastMonthInvoices: any[],
  now: Date
): Promise<DraftCreationResult> {
  const billingMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
  const yearMonth = getCurrentYearMonthHyphen(now);

  // 既に今月分が登録されていないか確認
  const { queryCurrentMonth } = await import("./notion");
  const existing = await queryCurrentMonth(env, yearMonth);
  if (existing.length > 0) {
    console.log(`[Job1] 今月分は既に${existing.length}件登録済み。スキップ。`);
    return { totalCreated: 0, variablePartners: [] };
  }

  const variablePartners: string[] = [];
  let created = 0;

  for (const invoice of lastMonthInvoices) {
    // 請求書詳細を取得（明細情報が必要）
    const detail = await fetchInvoiceDetail(env, invoice.id);

    const variationType =
      VARIATION_TYPE_MAP[detail.partner_name] ?? "固定";
    const isVariable = variationType !== "固定";

    if (isVariable) {
      variablePartners.push(detail.partner_name);
    }

    const notes = isVariable ? "【要確認】金額・明細の確認が必要です" : "";

    await createInvoicePage(env, {
      partnerName: detail.partner_name,
      businessField: "", // 前月レコードから引き継ぐ場合は別途対応
      billingMonth,
      billingAmount: detail.total_amount,
      status: "申請中",
      variationType,
      emailTo: detail.partner_contact_email_to ?? "",
      emailCc: detail.partner_contact_email_cc ?? "",
      contactPerson: "",
      freeePartnerId: detail.partner_id,
      freeePartnerName: detail.partner_name,
      prevFreeeInvoiceId: detail.id,
      sendingMethod: detail.partner_sending_method ?? "メール",
      notes,
    });

    created++;
  }

  return { totalCreated: created, variablePartners };
}

/**
 * Step 4: Slack通知
 */
async function sendJobCompletionNotification(
  env: Env,
  reconciliation: ReconciliationResult,
  draftResult: DraftCreationResult,
  now: Date
): Promise<void> {
  const yearMonth = getCurrentYearMonth(now);

  let message = `📋 *${yearMonth} 月次請求 - 自動処理完了*\n\n`;

  // 入金消し込み結果
  message += `*【入金消し込み】*\n`;
  message += `✅ 入金確認: ${reconciliation.settled}件\n`;
  if (reconciliation.overdue > 0) {
    message += `⚠️ 期日超過: ${reconciliation.overdue}件\n`;
    for (const d of reconciliation.overdueDetails) {
      message += `　・${d.partnerName}: ¥${d.amount.toLocaleString()} (期日: ${d.dueDate})\n`;
    }
  }

  // ドラフト登録結果
  message += `\n*【請求ドラフト登録】*\n`;
  message += `📝 登録完了: ${draftResult.totalCreated}社分\n`;

  if (draftResult.variablePartners.length > 0) {
    message += `\n*【要確認（変動タイプ）】*\n`;
    for (const name of draftResult.variablePartners) {
      message += `　・${name}\n`;
    }
    message += `PJオーナーは金額・明細を確認し、Notion DBで承認してください。\n`;
  }

  await sendSlackNotification(env, message);
}
