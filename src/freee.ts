import type {
  Env,
  FreeeInvoice,
  FreeeInvoiceCreateBody,
  FreeeDeal,
} from "./types";
import { getAccessToken } from "./oauth";

const IV_BASE = "https://api.freee.co.jp/iv";
const ACCOUNTING_BASE = "https://api.freee.co.jp";

async function freeeRequest(
  env: Env,
  url: string,
  options: RequestInit = {}
): Promise<Response> {
  const token = await getAccessToken(env);
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`freee API error: ${res.status} ${url} - ${body}`);
  }

  return res;
}

// ─── 請求書API (ivサービス) ───

/**
 * 請求書一覧を取得する（ページング対応）
 */
export async function fetchInvoices(
  env: Env,
  offset: number,
  limit: number = 20
): Promise<FreeeInvoice[]> {
  const url = `${IV_BASE}/invoices?company_id=${env.FREEE_COMPANY_ID}&limit=${limit}&offset=${offset}`;
  const res = await freeeRequest(env, url);
  const data = (await res.json()) as { invoices: FreeeInvoice[] };
  return data.invoices;
}

/**
 * 請求書詳細を取得する
 */
export async function fetchInvoiceDetail(
  env: Env,
  invoiceId: number
): Promise<FreeeInvoice> {
  const url = `${IV_BASE}/invoices/${invoiceId}?company_id=${env.FREEE_COMPANY_ID}`;
  const res = await freeeRequest(env, url);
  const data = (await res.json()) as { invoice: FreeeInvoice };
  return data.invoice;
}

/**
 * 先月分の請求書を取得する
 * billing_dateでフィルタ（日付範囲フィルタが信頼できないためoffsetベースでページング）
 */
export async function fetchLastMonthInvoices(
  env: Env
): Promise<FreeeInvoice[]> {
  const now = new Date();
  const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const lastMonthYear = lastMonth.getFullYear();
  const lastMonthMonth = lastMonth.getMonth(); // 0-indexed

  const results: FreeeInvoice[] = [];
  let offset = 0;
  const limit = 100;
  let foundLastMonth = false;
  let passedLastMonth = false;

  // 最新の請求書から遡って先月分を探す
  // まず総件数を把握するため、大きめのoffsetから開始して調整する
  // 効率的に: offset=0から最新順で取得し、先月分を見つける
  while (!passedLastMonth) {
    const invoices = await fetchInvoices(env, offset, limit);
    if (invoices.length === 0) break;

    for (const inv of invoices) {
      const billingDate = new Date(inv.billing_date);
      const invYear = billingDate.getFullYear();
      const invMonth = billingDate.getMonth();

      if (invYear === lastMonthYear && invMonth === lastMonthMonth) {
        results.push(inv);
        foundLastMonth = true;
      } else if (foundLastMonth) {
        // 先月分を超えたらループ終了
        passedLastMonth = true;
        break;
      }
    }

    offset += limit;

    // 安全のため最大10ページまで
    if (offset > 1000) break;
  }

  return results;
}

/**
 * 請求書を作成する
 */
export async function createInvoice(
  env: Env,
  body: FreeeInvoiceCreateBody
): Promise<FreeeInvoice> {
  const url = `${IV_BASE}/invoices?company_id=${env.FREEE_COMPANY_ID}`;
  const res = await freeeRequest(env, url, {
    method: "POST",
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as { invoice: FreeeInvoice };
  return data.invoice;
}

// ─── 会計API (取引/消し込み確認) ───

/**
 * freee会計の取引情報を取得する（入金確認用）
 */
export async function fetchDeal(
  env: Env,
  dealId: number
): Promise<FreeeDeal> {
  const url = `${ACCOUNTING_BASE}/api/1/deals/${dealId}?company_id=${env.FREEE_COMPANY_ID}`;
  const res = await freeeRequest(env, url);
  const data = (await res.json()) as { deal: FreeeDeal };
  return data.deal;
}
