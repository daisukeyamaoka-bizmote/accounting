import type {
  Env,
  NotionInvoiceRecord,
  InvoiceStatus,
} from "./types";

const NOTION_BASE = "https://api.notion.com/v1";
const NOTION_VERSION = "2022-06-28";

async function notionRequest(
  env: Env,
  path: string,
  options: RequestInit = {}
): Promise<Response> {
  const res = await fetch(`${NOTION_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${env.NOTION_API_KEY}`,
      "Notion-Version": NOTION_VERSION,
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Notion API error: ${res.status} ${path} - ${body}`);
  }

  return res;
}

// ─── Notionレスポンスのパース ───

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function parseRecord(page: any): NotionInvoiceRecord {
  const p = page.properties;
  return {
    pageId: page.id,
    partnerName: p["取引先名"]?.title?.[0]?.plain_text ?? "",
    businessField: p["事業分野"]?.select?.name ?? "",
    billingMonth: p["請求月"]?.date?.start ?? "",
    billingAmount: p["請求金額（税込）"]?.number ?? 0,
    status: (p["ステータス"]?.select?.name ?? "下書き") as InvoiceStatus,
    variationType: p["変動タイプ"]?.select?.name ?? "固定",
    emailTo: p["送付先メール（To）"]?.email ?? "",
    emailCc: p["送付先メール（CC）"]?.rich_text?.[0]?.plain_text ?? "",
    contactPerson: p["担当者"]?.rich_text?.[0]?.plain_text ?? "",
    freeePartnerId: p["freee取引先ID"]?.number ?? 0,
    freeeInvoiceId: p["freee請求書ID"]?.number ?? null,
    freeeInvoiceNumber: p["freee請求番号"]?.rich_text?.[0]?.plain_text ?? "",
    freeeDealId: p["freee取引ID"]?.number ?? null,
    freeePartnerName: p["freee取引先名"]?.rich_text?.[0]?.plain_text ?? "",
    prevFreeeInvoiceId: p["前月freee請求書ID"]?.number ?? null,
    sendingMethod: p["送付方法"]?.select?.name ?? "メール",
    approvalDate: p["承認日"]?.date?.start ?? null,
    sendDate: p["送付日"]?.date?.start ?? null,
    paymentDate: p["入金日"]?.date?.start ?? null,
    paymentAmount: p["入金額"]?.number ?? null,
    notes: p["備考"]?.rich_text?.[0]?.plain_text ?? "",
  };
}

// ─── クエリ ───

/**
 * 指定ステータスの請求レコードを取得
 */
export async function queryByStatus(
  env: Env,
  status: InvoiceStatus
): Promise<NotionInvoiceRecord[]> {
  const body = {
    filter: {
      property: "ステータス",
      select: { equals: status },
    },
  };

  const res = await notionRequest(
    env,
    `/databases/${env.NOTION_DB_ID}/query`,
    { method: "POST", body: JSON.stringify(body) }
  );

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data = (await res.json()) as any;
  return (data.results ?? []).map(parseRecord);
}

/**
 * 当月の請求レコードをステータス別に取得
 */
export async function queryCurrentMonth(
  env: Env,
  yearMonth: string // "YYYY-MM"
): Promise<NotionInvoiceRecord[]> {
  const startDate = `${yearMonth}-01`;
  // 月末日を計算
  const [y, m] = yearMonth.split("-").map(Number);
  const endDate = new Date(y, m, 0); // 月の最終日
  const endDateStr = `${y}-${String(m).padStart(2, "0")}-${String(endDate.getDate()).padStart(2, "0")}`;

  const body = {
    filter: {
      property: "請求月",
      date: {
        on_or_after: startDate,
        on_or_before: endDateStr,
      },
    },
  };

  const res = await notionRequest(
    env,
    `/databases/${env.NOTION_DB_ID}/query`,
    { method: "POST", body: JSON.stringify(body) }
  );

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data = (await res.json()) as any;
  return (data.results ?? []).map(parseRecord);
}

// ─── ページ更新 ───

/**
 * Notionページのプロパティを更新
 */
export async function updatePage(
  env: Env,
  pageId: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  properties: Record<string, any>
): Promise<void> {
  await notionRequest(env, `/pages/${pageId}`, {
    method: "PATCH",
    body: JSON.stringify({ properties }),
  });
}

/**
 * ステータスを更新
 */
export async function updateStatus(
  env: Env,
  pageId: string,
  status: InvoiceStatus
): Promise<void> {
  await updatePage(env, pageId, {
    ステータス: { select: { name: status } },
  });
}

/**
 * 入金情報を更新（ステータス + 入金日 + 入金額）
 */
export async function updatePaymentInfo(
  env: Env,
  pageId: string,
  paymentDate: string,
  paymentAmount: number
): Promise<void> {
  await updatePage(env, pageId, {
    ステータス: { select: { name: "入金済" } },
    入金日: { date: { start: paymentDate } },
    入金額: { number: paymentAmount },
  });
}

/**
 * freee請求書作成後の情報を記録
 */
export async function updateFreeeInvoiceInfo(
  env: Env,
  pageId: string,
  invoiceId: number,
  invoiceNumber: string,
  dealId: number | null
): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const properties: Record<string, any> = {
    ステータス: { select: { name: "freee作成済" } },
    "freee請求書ID": { number: invoiceId },
    "freee請求番号": {
      rich_text: [{ text: { content: invoiceNumber } }],
    },
  };
  if (dealId !== null) {
    properties["freee取引ID"] = { number: dealId };
  }
  await updatePage(env, pageId, properties);
}

// ─── ページ作成 ───

interface CreateInvoicePageParams {
  partnerName: string;
  businessField: string;
  billingMonth: string; // "YYYY-MM-DD"
  billingAmount: number;
  status: InvoiceStatus;
  variationType: string;
  emailTo: string;
  emailCc: string;
  contactPerson: string;
  freeePartnerId: number;
  freeePartnerName: string;
  prevFreeeInvoiceId: number;
  sendingMethod: string;
  notes: string;
}

/**
 * 請求レコードを新規作成
 */
export async function createInvoicePage(
  env: Env,
  params: CreateInvoicePageParams
): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const properties: Record<string, any> = {
    取引先名: { title: [{ text: { content: params.partnerName } }] },
    請求月: { date: { start: params.billingMonth } },
    "請求金額（税込）": { number: params.billingAmount },
    ステータス: { select: { name: params.status } },
    "freee取引先ID": { number: params.freeePartnerId },
    "freee取引先名": {
      rich_text: [{ text: { content: params.freeePartnerName } }],
    },
    "前月freee請求書ID": { number: params.prevFreeeInvoiceId },
  };

  if (params.businessField) {
    properties["事業分野"] = { select: { name: params.businessField } };
  }
  if (params.variationType) {
    properties["変動タイプ"] = { select: { name: params.variationType } };
  }
  if (params.emailTo) {
    properties["送付先メール（To）"] = { email: params.emailTo };
  }
  if (params.emailCc) {
    properties["送付先メール（CC）"] = {
      rich_text: [{ text: { content: params.emailCc } }],
    };
  }
  if (params.contactPerson) {
    properties["担当者"] = {
      rich_text: [{ text: { content: params.contactPerson } }],
    };
  }
  if (params.sendingMethod) {
    properties["送付方法"] = { select: { name: params.sendingMethod } };
  }
  if (params.notes) {
    properties["備考"] = {
      rich_text: [{ text: { content: params.notes } }],
    };
  }

  const body = {
    parent: {
      type: "database_id" as const,
      database_id: env.NOTION_DB_ID,
    },
    properties,
  };

  const res = await notionRequest(env, "/pages", {
    method: "POST",
    body: JSON.stringify(body),
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data = (await res.json()) as any;
  return data.id;
}
