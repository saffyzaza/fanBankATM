export type Member = "me" | "partner";
export type Owner = Member | "shared";
export type EntryKind = "income" | "expense" | "transfer" | "settlement";

export type Wallet = { id: string; name: string; owner: Owner; openingCents: number };
export type Entry = {
  id: string;
  kind: EntryKind;
  title: string;
  category: string;
  amountCents: number;
  walletId: string;
  toWalletId?: string;
  date: string;
  shareMeCents?: number;
  sharePartnerCents?: number;
  createdBy: Member;
  createdAt: string;
  updatedBy?: Member;
  updatedAt?: string;
};
export type Bill = { id: string; title: string; category: string; amountCents: number; walletId: string; nextDue: string; dueDay: number; shareMePercent: number; frequency: "monthly" | "weekly"; active: boolean };
export type Budget = { id: string; category: string; month: string; limitCents: number };
export type Goal = { id: string; title: string; targetCents: number; savedCents: number; deadline: string };
export type WalletData = { wallets: Wallet[]; entries: Entry[]; bills: Bill[]; budgets: Budget[]; goals: Goal[]; revision: number };
export type AuthContext = { member: Member; name: string; coupleCode: string; inviteCode: string; partnerName: string; ownerName: string };

export type WalletOperation =
  | { type: "upsertWallet"; value: Wallet }
  | { type: "deleteWallet"; id: string }
  | { type: "upsertEntry"; value: Entry }
  | { type: "deleteEntry"; id: string }
  | { type: "upsertBill"; value: Bill }
  | { type: "deleteBill"; id: string }
  | { type: "payBill"; billId: string; expectedDue: string; entry: Entry }
  | { type: "upsertBudget"; value: Budget }
  | { type: "deleteBudget"; id: string }
  | { type: "upsertGoal"; value: Goal }
  | { type: "deleteGoal"; id: string }
  | { type: "setGoalSaved"; id: string; savedCents: number }
  | { type: "restore"; value: WalletData };

export const EXPENSE_CATEGORIES = ["อาหาร/เครื่องดื่ม", "เดินทาง", "ของใช้", "ที่พัก", "บิล/ค่าใช้จ่าย", "สุขภาพ", "ท่องเที่ยว", "อื่น ๆ"];
export const INCOME_CATEGORIES = ["เงินเดือน", "โบนัส", "ของขวัญ", "รายรับอื่น ๆ"];
export const CATEGORIES = [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES];
export const OWNER_LABEL: Record<Owner, string> = { me: "ของผม", partner: "ของแฟน", shared: "กองกลาง" };
export const EMPTY_DATA: WalletData = { wallets: [], entries: [], bills: [], budgets: [], goals: [], revision: 0 };

export const cents = (baht: number) => Math.round(baht * 100);
export const baht = (value: number) => value / 100;
export const money = (value: number) => new Intl.NumberFormat("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(baht(value));
export const today = () => {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
};
export const currentMonth = () => today().slice(0, 7);
export const newId = (prefix: string) => `${prefix}_${typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}_${Math.random().toString(36).slice(2)}`}`;

const positiveInt = (value: unknown) => Number.isSafeInteger(value) && Number(value) > 0;
const nonnegativeInt = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0;
const validDate = (value: unknown) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10) === value;
};
const validId = (value: unknown) => typeof value === "string" && value.length > 0 && value.length <= 100;
const validText = (value: unknown, max = 100) => typeof value === "string" && value.trim().length > 0 && value.length <= max;
const validOwner = (value: unknown): value is Owner => value === "me" || value === "partner" || value === "shared";

export function isWallet(value: unknown): value is Wallet {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<Wallet>;
  return validId(item.id) && validText(item.name, 60) && validOwner(item.owner) && nonnegativeInt(item.openingCents);
}

export function isEntry(value: unknown): value is Entry {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<Entry>;
  if (!validId(item.id) || !["income", "expense", "transfer", "settlement"].includes(item.kind ?? "") || !validText(item.title) || !validText(item.category, 60) || !positiveInt(item.amountCents) || !validId(item.walletId) || !validDate(item.date) || (item.createdBy !== "me" && item.createdBy !== "partner") || typeof item.createdAt !== "string") return false;
  if (item.kind === "expense" && (!nonnegativeInt(item.shareMeCents) || !nonnegativeInt(item.sharePartnerCents) || item.shareMeCents! + item.sharePartnerCents! !== item.amountCents)) return false;
  if ((item.kind === "transfer" || item.kind === "settlement") && !validId(item.toWalletId)) return false;
  return true;
}

export function isBill(value: unknown): value is Bill {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<Bill>;
  return validId(item.id) && validText(item.title) && validText(item.category, 60) && positiveInt(item.amountCents) && validId(item.walletId) && validDate(item.nextDue) && Number.isInteger(item.dueDay) && item.dueDay! >= 1 && item.dueDay! <= 31 && Number.isInteger(item.shareMePercent) && item.shareMePercent! >= 0 && item.shareMePercent! <= 100 && (item.frequency === "monthly" || item.frequency === "weekly") && typeof item.active === "boolean";
}

export function isBudget(value: unknown): value is Budget {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<Budget>;
  return validId(item.id) && validText(item.category, 60) && typeof item.month === "string" && /^\d{4}-\d{2}$/.test(item.month) && positiveInt(item.limitCents);
}

export function isGoal(value: unknown): value is Goal {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<Goal>;
  return validId(item.id) && validText(item.title) && positiveInt(item.targetCents) && nonnegativeInt(item.savedCents) && (item.deadline === "" || validDate(item.deadline));
}

function uniqueIds(items: { id: string }[]) { return new Set(items.map((item) => item.id)).size === items.length; }

export function isWalletData(value: unknown): value is WalletData {
  if (!value || typeof value !== "object") return false;
  const data = value as Partial<WalletData>;
  if (!Array.isArray(data.wallets) || !Array.isArray(data.entries) || !Array.isArray(data.bills) || !Array.isArray(data.budgets) || !Array.isArray(data.goals) || !nonnegativeInt(data.revision)) return false;
  if (data.wallets.length > 100 || data.entries.length > 100000 || data.bills.length > 1000 || data.budgets.length > 1000 || data.goals.length > 1000) return false;
  if (!data.wallets.every(isWallet) || !data.entries.every(isEntry) || !data.bills.every(isBill) || !data.budgets.every(isBudget) || !data.goals.every(isGoal)) return false;
  if (![data.wallets, data.entries, data.bills, data.budgets, data.goals].every(uniqueIds)) return false;
  const wallets = new Set(data.wallets.map((wallet) => wallet.id));
  if (data.entries.some((entry) => !wallets.has(entry.walletId) || ((entry.kind === "transfer" || entry.kind === "settlement") && (!wallets.has(entry.toWalletId!) || entry.toWalletId === entry.walletId)))) return false;
  if (data.bills.some((bill) => !wallets.has(bill.walletId))) return false;
  return true;
}

export function nextDueDate(date: string, frequency: Bill["frequency"], dueDay: number) {
  const [year, month, day] = date.split("-").map(Number);
  if (frequency === "weekly") {
    const next = new Date(Date.UTC(year, month - 1, day + 7));
    return next.toISOString().slice(0, 10);
  }
  const targetMonth = new Date(Date.UTC(year, month, 1));
  const lastDay = new Date(Date.UTC(targetMonth.getUTCFullYear(), targetMonth.getUTCMonth() + 1, 0)).getUTCDate();
  return `${targetMonth.getUTCFullYear()}-${String(targetMonth.getUTCMonth() + 1).padStart(2, "0")}-${String(Math.min(dueDay, lastDay)).padStart(2, "0")}`;
}

export function applyOperation(data: WalletData, operation: WalletOperation): WalletData {
  const next: WalletData = { wallets: [...data.wallets], entries: [...data.entries], bills: [...data.bills], budgets: [...data.budgets], goals: [...data.goals], revision: data.revision + 1 };
  const upsert = <T extends { id: string }>(items: T[], item: T) => { const index = items.findIndex((old) => old.id === item.id); if (index < 0) items.unshift(item); else items[index] = item; };
  switch (operation.type) {
    case "upsertWallet":
      if (!isWallet(operation.value)) throw new Error("ข้อมูลกระเป๋าเงินไม่ถูกต้อง");
      if (next.wallets.some((wallet) => wallet.id === operation.value.id && wallet.owner !== operation.value.owner) && next.entries.some((entry) => entry.walletId === operation.value.id || entry.toWalletId === operation.value.id)) throw new Error("กระเป๋าที่มีรายการแล้วเปลี่ยนเจ้าของไม่ได้");
      upsert(next.wallets, operation.value);
      break;
    case "deleteWallet":
      if (next.entries.some((entry) => entry.walletId === operation.id || entry.toWalletId === operation.id) || next.bills.some((bill) => bill.walletId === operation.id)) throw new Error("กระเป๋านี้มีรายการหรือบิลอยู่");
      next.wallets = next.wallets.filter((item) => item.id !== operation.id);
      break;
    case "upsertEntry":
      if (!isEntry(operation.value) || !next.wallets.some((wallet) => wallet.id === operation.value.walletId)) throw new Error("ข้อมูลรายการไม่ถูกต้อง");
      if ((operation.value.kind === "transfer" || operation.value.kind === "settlement") && (!next.wallets.some((wallet) => wallet.id === operation.value.toWalletId) || operation.value.toWalletId === operation.value.walletId)) throw new Error("เลือกกระเป๋าปลายทางใหม่");
      if (operation.value.kind === "settlement") {
        const from = next.wallets.find((wallet) => wallet.id === operation.value.walletId)!;
        const to = next.wallets.find((wallet) => wallet.id === operation.value.toWalletId)!;
        if (from.owner === "shared" || to.owner === "shared" || from.owner === to.owner) throw new Error("การคืนเงินต้องโอนระหว่างกระเป๋าของสองคน");
        const debtBefore = calculate({ ...data, entries: data.entries.filter((entry) => entry.id !== operation.value.id) }).netDebt;
        if (from.owner === "me" && (debtBefore <= 0 || operation.value.amountCents > debtBefore)) throw new Error("ยอดคืนเงินมากกว่ายอดที่ผมค้างแฟน");
        if (from.owner === "partner" && (debtBefore >= 0 || operation.value.amountCents > -debtBefore)) throw new Error("ยอดคืนเงินมากกว่ายอดที่แฟนค้างผม");
      }
      upsert(next.entries, operation.value);
      break;
    case "deleteEntry": next.entries = next.entries.filter((item) => item.id !== operation.id); break;
    case "upsertBill":
      if (!isBill(operation.value) || !next.wallets.some((wallet) => wallet.id === operation.value.walletId)) throw new Error("ข้อมูลบิลไม่ถูกต้อง");
      upsert(next.bills, operation.value);
      break;
    case "deleteBill": next.bills = next.bills.filter((item) => item.id !== operation.id); break;
    case "payBill": {
      const bill = next.bills.find((item) => item.id === operation.billId);
      if (!bill || !bill.active || bill.nextDue !== operation.expectedDue || !isEntry(operation.entry) || operation.entry.kind !== "expense" || operation.entry.walletId !== bill.walletId || operation.entry.amountCents !== bill.amountCents) throw new Error("บิลนี้ถูกอัปเดตแล้ว กรุณาซิงก์ก่อนจ่ายอีกครั้ง");
      next.entries.unshift(operation.entry);
      upsert(next.bills, { ...bill, nextDue: nextDueDate(bill.nextDue, bill.frequency, bill.dueDay) });
      break;
    }
    case "upsertBudget":
      if (!isBudget(operation.value)) throw new Error("ข้อมูลงบไม่ถูกต้อง");
      if (next.budgets.some((budget) => budget.id !== operation.value.id && budget.month === operation.value.month && budget.category === operation.value.category)) throw new Error("มีงบหมวดนี้ในเดือนนี้แล้ว");
      upsert(next.budgets, operation.value);
      break;
    case "deleteBudget": next.budgets = next.budgets.filter((item) => item.id !== operation.id); break;
    case "upsertGoal": if (!isGoal(operation.value)) throw new Error("ข้อมูลเป้าหมายไม่ถูกต้อง"); upsert(next.goals, operation.value); break;
    case "deleteGoal": next.goals = next.goals.filter((item) => item.id !== operation.id); break;
    case "setGoalSaved": {
      if (!nonnegativeInt(operation.savedCents)) throw new Error("ยอดเงินเก็บไม่ถูกต้อง");
      const goal = next.goals.find((item) => item.id === operation.id);
      if (!goal) throw new Error("ไม่พบเป้าหมาย");
      upsert(next.goals, { ...goal, savedCents: operation.savedCents });
      break;
    }
    case "restore":
      if (!isWalletData(operation.value)) throw new Error("ไฟล์สำรองไม่ถูกต้อง");
      return { ...operation.value, revision: data.revision + 1 };
    default: throw new Error("คำสั่งไม่ถูกต้อง");
  }
  return next;
}

export function calculate(data: WalletData) {
  const walletBalances = Object.fromEntries(data.wallets.map((wallet) => [wallet.id, wallet.openingCents])) as Record<string, number>;
  let income = 0, expense = 0, netDebt = 0;
  let incomeMe = 0, incomePartner = 0, incomeShared = 0;
  let expenseMe = 0, expensePartner = 0, expenseShared = 0;
  for (const entry of data.entries) {
    const source = data.wallets.find((wallet) => wallet.id === entry.walletId);
    if (!source) continue;
    if (entry.kind === "income") {
      income += entry.amountCents;
      walletBalances[source.id] += entry.amountCents;
      if (source.owner === "me") incomeMe += entry.amountCents;
      if (source.owner === "partner") incomePartner += entry.amountCents;
      if (source.owner === "shared") incomeShared += entry.amountCents;
    }
    if (entry.kind === "expense") {
      expense += entry.amountCents;
      walletBalances[source.id] -= entry.amountCents;
      if (source.owner === "me") { expenseMe += entry.amountCents; netDebt -= entry.sharePartnerCents ?? 0; }
      if (source.owner === "partner") { expensePartner += entry.amountCents; netDebt += entry.shareMeCents ?? 0; }
      if (source.owner === "shared") expenseShared += entry.amountCents;
    }
    if (entry.kind === "transfer" || entry.kind === "settlement") {
      walletBalances[source.id] -= entry.amountCents;
      walletBalances[entry.toWalletId!] += entry.amountCents;
      if (entry.kind === "settlement") netDebt += source.owner === "partner" ? entry.amountCents : -entry.amountCents;
    }
  }
  return { walletBalances, income, expense, balance: Object.values(walletBalances).reduce((sum, value) => sum + value, 0), netDebt, incomeMe, incomePartner, incomeShared, expenseMe, expensePartner, expenseShared };
}
