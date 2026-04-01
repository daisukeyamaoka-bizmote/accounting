/**
 * 第1営業日の判定ロジック
 * 土日・祝日を除いた月初最初の平日
 */

// 日本の祝日（固定日 + 振替休日は考慮）
// 年ごとに更新が必要な祝日もあるが、主要なものをハードコード
function getJapaneseHolidays(year: number): Set<string> {
  const holidays = new Set<string>();

  const add = (m: number, d: number) => {
    holidays.add(`${year}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  };

  // 固定祝日
  add(1, 1);   // 元日
  add(2, 11);  // 建国記念の日
  add(2, 23);  // 天皇誕生日
  add(4, 29);  // 昭和の日
  add(5, 3);   // 憲法記念日
  add(5, 4);   // みどりの日
  add(5, 5);   // こどもの日
  add(8, 11);  // 山の日
  add(11, 3);  // 文化の日
  add(11, 23); // 勤労感謝の日

  // ハッピーマンデー
  add(1, happyMonday(year, 1, 2));  // 成人の日（1月第2月曜）
  add(7, happyMonday(year, 7, 3));  // 海の日（7月第3月曜）
  add(9, happyMonday(year, 9, 3));  // 敬老の日（9月第3月曜）
  add(10, happyMonday(year, 10, 2)); // スポーツの日（10月第2月曜）

  // 春分の日・秋分の日（近似計算）
  const springEquinox = Math.floor(20.8431 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
  add(3, springEquinox);

  const autumnEquinox = Math.floor(23.2488 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
  add(9, autumnEquinox);

  // 振替休日: 祝日が日曜の場合、翌月曜が振替休日
  const holidayList = Array.from(holidays).sort();
  for (const h of holidayList) {
    const d = new Date(h + "T00:00:00+09:00");
    if (d.getUTCDay() === 0) { // 日曜（UTC+9で日曜）
      // 翌日を振替休日に
      const next = new Date(d.getTime() + 86400000);
      const nextStr = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-${String(next.getUTCDate()).padStart(2, "0")}`;
      holidays.add(nextStr);
    }
  }

  return holidays;
}

/**
 * 第n月曜日を求める
 */
function happyMonday(year: number, month: number, nth: number): number {
  const firstDay = new Date(year, month - 1, 1);
  const dayOfWeek = firstDay.getDay();
  // 最初の月曜日
  const firstMonday = dayOfWeek <= 1 ? 1 + (1 - dayOfWeek) : 1 + (8 - dayOfWeek);
  return firstMonday + (nth - 1) * 7;
}

/**
 * 指定月の第1営業日かどうかを判定
 */
export function isFirstBusinessDay(date: Date): boolean {
  const year = date.getFullYear();
  const month = date.getMonth(); // 0-indexed
  const holidays = getJapaneseHolidays(year);

  // 月初1日から順に営業日を探す
  for (let day = 1; day <= 7; day++) {
    const d = new Date(year, month, day);
    const dateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const dow = d.getDay();

    // 土日でも祝日でもなければ第1営業日
    if (dow !== 0 && dow !== 6 && !holidays.has(dateStr)) {
      // この日が第1営業日
      return d.getDate() === date.getDate();
    }
  }

  return false;
}

/**
 * 今月の請求日（末日）を返す "YYYY-MM-DD"
 */
export function getBillingDate(now: Date): string {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const lastDay = new Date(year, month, 0).getDate();
  return `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
}

/**
 * 翌月末日を返す "YYYY-MM-DD"（支払期日）
 */
export function getPaymentDueDate(now: Date): string {
  const year = now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear();
  const month = now.getMonth() === 11 ? 1 : now.getMonth() + 2;
  const lastDay = new Date(year, month, 0).getDate();
  return `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
}

/**
 * 今月のYYYY/MM形式を返す（請求書件名用）
 */
export function getCurrentYearMonth(now: Date): string {
  return `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}`;
}

/**
 * 今月のYYYY-MM形式を返す（Notionフィルタ用）
 */
export function getCurrentYearMonthHyphen(now: Date): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}
