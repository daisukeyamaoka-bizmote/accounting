// Cloudflare Workers Env bindings
export interface Env {
  DB: D1Database;
  FREEE_COMPANY_ID: string;
  FREEE_CLIENT_ID: string;
  FREEE_CLIENT_SECRET: string;
  FREEE_TEMPLATE_ID: string;
  NOTION_DB_ID: string;
  NOTION_DATA_SOURCE_ID: string;
  NOTION_API_KEY: string;
  SLACK_WEBHOOK_URL: string;
}

// ─── freee OAuth ───
export interface OAuthTokenRow {
  id: number;
  access_token: string;
  refresh_token: string;
  expires_at: number;
  updated_at: string;
}

// ─── freee Invoice API ───
export interface FreeeInvoice {
  id: number;
  invoice_number: string;
  partner_id: number;
  partner_name: string;
  billing_date: string;
  payment_date: string;
  total_amount: number;
  sending_status: string;
  payment_status: string;
  deal_status: string;
  deal_id: number | null;
  partner_contact_email_to: string;
  partner_contact_email_cc: string;
  partner_sending_method: string;
  lines: FreeeInvoiceLine[];
}

export interface FreeeInvoiceLine {
  id?: number;
  name: string;
  quantity: number;
  unit_price: number;
  amount: number;
  vat: number;
  description: string;
  unit: string;
  tax_rate: number;
  tax_type: string;
}

export interface FreeeInvoiceCreateBody {
  template_id: number;
  partner_id: number;
  billing_date: string;
  payment_date: string;
  subject: string;
  partner_contact_email_to?: string;
  partner_contact_email_cc?: string;
  partner_sending_method?: string;
  lines: FreeeInvoiceLineCreate[];
}

export interface FreeeInvoiceLineCreate {
  name: string;
  quantity: number;
  unit_price: number;
  description?: string;
  unit?: string;
  tax_rate?: number;
  tax_type?: string;
}

// ─── freee Accounting API (Deal) ───
export interface FreeeDeal {
  id: number;
  status: "settled" | "unsettled";
  due_date: string;
  amount: number;
  payments: FreeeDealPayment[];
}

export interface FreeeDealPayment {
  date: string;
  amount: number;
}

// ─── Notion DB Record ───
export type InvoiceStatus =
  | "下書き"
  | "申請中"
  | "承認済"
  | "freee作成済"
  | "送付済"
  | "入金済";

export type VariationType = "固定" | "金額変動" | "明細変動";

export interface NotionInvoiceRecord {
  pageId: string;
  partnerName: string;
  businessField: string;
  billingMonth: string;
  billingAmount: number;
  status: InvoiceStatus;
  variationType: VariationType;
  emailTo: string;
  emailCc: string;
  contactPerson: string;
  freeePartnerId: number;
  freeeInvoiceId: number | null;
  freeeInvoiceNumber: string;
  freeeDealId: number | null;
  freeePartnerName: string;
  prevFreeeInvoiceId: number | null;
  sendingMethod: string;
  approvalDate: string | null;
  sendDate: string | null;
  paymentDate: string | null;
  paymentAmount: number | null;
  notes: string;
}

// ─── Job Results ───
export interface ReconciliationResult {
  settled: number;
  overdue: number;
  overdueDetails: Array<{
    partnerName: string;
    amount: number;
    dueDate: string;
  }>;
}

export interface DraftCreationResult {
  totalCreated: number;
  variablePartners: string[];
}

export interface InvoiceCreationResult {
  created: number;
  failed: number;
  details: Array<{
    partnerName: string;
    invoiceNumber: string;
    success: boolean;
    error?: string;
  }>;
}
