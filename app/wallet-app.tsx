"use client";

import { useMemo, useRef, useState } from "react";
import EntryEditor from "./entry-editor";
import { BillForm, BudgetForm, GoalForm, WalletForm } from "./manage-forms";
import type { WalletAppProps } from "./wallet-props";
import { calculate, cents, currentMonth, isWalletData, money, newId, OWNER_LABEL, today, type Bill, type Budget, type Entry, type EntryKind, type Goal, type Owner, type Wallet, type WalletOperation } from "@/lib/wallet";

type Tab = "home" | "entries" | "bills" | "plan" | "wallets" | "reports" | "settings";
type DeleteTarget = { type: "entry" | "bill" | "budget" | "goal" | "wallet"; id: string; title: string };
const NAV: { id: Tab; icon: string; label: string }[] = [
  { id: "home", icon: "⌂", label: "หน้าหลัก" }, { id: "entries", icon: "≡", label: "รายการ" },
  { id: "bills", icon: "◷", label: "บิล" }, { id: "plan", icon: "♡", label: "แผนเงิน" },
  { id: "wallets", icon: "▣", label: "กระเป๋า" }, { id: "reports", icon: "▥", label: "รายงาน" },
  { id: "settings", icon: "⚙", label: "ตั้งค่า" },
];

function dateLabel(date: string) { return new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", year: "numeric" }).format(new Date(`${date}T00:00:00`)); }
function daysUntil(date: string) { return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today()}T00:00:00Z`)) / 86_400_000); }
function percent(value: number, target: number) { return target > 0 ? Math.min(100, Math.round(value / target * 100)) : 0; }
function walletName(wallets: Wallet[], id: string) { return wallets.find((wallet) => wallet.id === id)?.name ?? "กระเป๋าที่ลบแล้ว"; }

export default function WalletApp({ context, data, mutate, authAction, notify, refresh }: WalletAppProps) {
  const [tab, setTab] = useState<Tab>("home");
  const [entryEditor, setEntryEditor] = useState<Entry | true | null>(null);
  const [newEntryKind, setNewEntryKind] = useState<EntryKind>("expense");
  const [walletEditor, setWalletEditor] = useState<Wallet | true | null>(null);
  const [billEditor, setBillEditor] = useState<Bill | true | null>(null);
  const [budgetEditor, setBudgetEditor] = useState<Budget | true | null>(null);
  const [goalEditor, setGoalEditor] = useState<Goal | true | null>(null);
  const [fundGoal, setFundGoal] = useState<Goal | null>(null);
  const [fundAmount, setFundAmount] = useState("");
  const [confirm, setConfirm] = useState<DeleteTarget | null>(null);
  const [restoreData, setRestoreData] = useState<null | typeof data>(null);
  const [search, setSearch] = useState("");
  const [entryMonth, setEntryMonth] = useState("");
  const [entryKind, setEntryKind] = useState<"all" | EntryKind>("all");
  const [entryOwner, setEntryOwner] = useState<"all" | Owner>("all");
  const [reportMonth, setReportMonth] = useState(currentMonth());
  const [planMonth, setPlanMonth] = useState(currentMonth());
  const [swipedId, setSwipedId] = useState<string | null>(null);
  const [oldPin, setOldPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [pinError, setPinError] = useState("");
  const [pinBusy, setPinBusy] = useState(false);
  const touchStart = useRef({ x: 0, y: 0 });
  const fileInput = useRef<HTMLInputElement>(null);
  const totals = useMemo(() => calculate(data), [data]);
  const sortedEntries = useMemo(() => [...data.entries].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)), [data.entries]);
  const filteredEntries = useMemo(() => sortedEntries.filter((entry) => {
    if (entryMonth && !entry.date.startsWith(entryMonth)) return false;
    if (entryKind !== "all" && entry.kind !== entryKind) return false;
    if (entryOwner !== "all" && data.wallets.find((wallet) => wallet.id === entry.walletId)?.owner !== entryOwner) return false;
    const query = search.trim().toLocaleLowerCase();
    return !query || `${entry.title} ${entry.category} ${walletName(data.wallets, entry.walletId)}`.toLocaleLowerCase().includes(query);
  }), [sortedEntries, entryMonth, entryKind, entryOwner, search, data.wallets]);
  const upcomingBills = useMemo(() => data.bills.filter((bill) => bill.active).sort((a, b) => a.nextDue.localeCompare(b.nextDue)), [data.bills]);
  const nearBills = upcomingBills.filter((bill) => daysUntil(bill.nextDue) <= 7);
  const monthlyEntries = useMemo(() => data.entries.filter((entry) => entry.date.startsWith(reportMonth)), [data.entries, reportMonth]);
  const monthlyIncome = monthlyEntries.filter((entry) => entry.kind === "income").reduce((sum, entry) => sum + entry.amountCents, 0);
  const monthlyExpense = monthlyEntries.filter((entry) => entry.kind === "expense").reduce((sum, entry) => sum + entry.amountCents, 0);
  const monthlyIncomeByOwner = (owner: Owner) => monthlyEntries.filter((entry) => entry.kind === "income" && data.wallets.find((wallet) => wallet.id === entry.walletId)?.owner === owner).reduce((sum, entry) => sum + entry.amountCents, 0);
  const expenseByCategory = Array.from(monthlyEntries.filter((entry) => entry.kind === "expense").reduce<Map<string, number>>((totals, entry) => { totals.set(entry.category, (totals.get(entry.category) ?? 0) + entry.amountCents); return totals; }, new Map()), ([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount);

  async function removeTarget() {
    if (!confirm) return;
    const target = confirm;
    const operation: WalletOperation = target.type === "entry" ? { type: "deleteEntry", id: target.id } : target.type === "bill" ? { type: "deleteBill", id: target.id } : target.type === "budget" ? { type: "deleteBudget", id: target.id } : target.type === "goal" ? { type: "deleteGoal", id: target.id } : { type: "deleteWallet", id: target.id };
    const oldEntry = target.type === "entry" ? data.entries.find((entry) => entry.id === target.id) : undefined;
    if (await mutate(operation)) {
      notify("ลบรายการแล้ว", oldEntry ? { type: "upsertEntry", value: oldEntry } : undefined);
      setConfirm(null);
      setSwipedId(null);
    }
  }

  async function payBill(bill: Bill) {
    const wallet = data.wallets.find((item) => item.id === bill.walletId);
    if (!wallet) return;
    const shareMeCents = Math.round(bill.amountCents * bill.shareMePercent / 100);
    const entry: Entry = { id: newId("tx"), kind: "expense", title: bill.title, category: bill.category, amountCents: bill.amountCents, walletId: bill.walletId, date: today(), shareMeCents, sharePartnerCents: bill.amountCents - shareMeCents, createdBy: context.member, createdAt: new Date().toISOString() };
    if (await mutate({ type: "payBill", billId: bill.id, expectedDue: bill.nextDue, entry })) notify("บันทึกการจ่ายบิลแล้ว");
  }

  async function savePin() {
    setPinError("");
    if (!/^\d{6}$/.test(oldPin) || !/^\d{6}$/.test(newPin)) { setPinError("PIN ต้องเป็นตัวเลข 6 หลัก"); return; }
    if (newPin !== confirmPin) { setPinError("PIN ยืนยันไม่ตรงกัน"); return; }
    setPinBusy(true);
    const ok = await authAction("changePin", { currentPin: oldPin, newPin });
    setPinBusy(false);
    if (ok) { setOldPin(""); setNewPin(""); setConfirmPin(""); notify("เปลี่ยน PIN เรียบร้อยแล้ว"); }
  }

  async function copyText(value: string, message: string) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard API unavailable");
      await navigator.clipboard.writeText(value);
      notify(message);
    } catch {
      const input = document.createElement("textarea");
      input.value = value;
      input.style.position = "fixed";
      input.style.opacity = "0";
      document.body.appendChild(input);
      input.select();
      const copied = document.execCommand("copy");
      input.remove();
      notify(copied ? message : "คัดลอกไม่สำเร็จ กรุณาลองใหม่");
    }
  }

  function download(name: string, content: string, type: string) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = document.createElement("a"); link.href = url; link.download = name; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportBackup() {
    download(`couple-wallet-${today()}.json`, JSON.stringify({ format: "couple-wallet-backup", version: 1, exportedAt: new Date().toISOString(), data }, null, 2), "application/json");
    notify("ดาวน์โหลดไฟล์สำรองข้อมูลแล้ว");
  }

  async function importBackup(file: File) {
    try {
      if (file.size > 8_000_000) throw new Error("ไฟล์สำรองใหญ่เกินไป");
      const parsed: unknown = JSON.parse(await file.text());
      if (!parsed || typeof parsed !== "object" || (parsed as Record<string, unknown>).format !== "couple-wallet-backup" || !isWalletData((parsed as Record<string, unknown>).data)) throw new Error("รูปแบบไฟล์สำรองไม่ถูกต้อง");
      setRestoreData((parsed as { data: typeof data }).data);
    } catch (error) { notify(error instanceof Error ? error.message : "อ่านไฟล์ไม่สำเร็จ"); }
    if (fileInput.current) fileInput.current.value = "";
  }

  function exportCsv() {
    const quote = (value: string) => `"${(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;
    const lines = [["วันที่", "ประเภท", "ชื่อรายการ", "หมวดหมู่", "จำนวนเงิน (บาท)", "จากกระเป๋า", "ไปยังกระเป๋า", "บันทึกโดย"].map(quote).join(",")];
    for (const entry of filteredEntries) lines.push([entry.date, entry.kind, entry.title, entry.category, String(entry.amountCents / 100), walletName(data.wallets, entry.walletId), entry.toWalletId ? walletName(data.wallets, entry.toWalletId) : "", entry.createdBy === "me" ? context.ownerName : context.partnerName].map(quote).join(","));
    download(`couple-wallet-entries-${today()}.csv`, `\uFEFF${lines.join("\r\n")}`, "text/csv;charset=utf-8");
    notify("ดาวน์โหลดรายการ CSV แล้ว");
  }

  function entryLabel(kind: EntryKind) { return kind === "income" ? "รายรับ" : kind === "expense" ? "รายจ่าย" : kind === "transfer" ? "โอนเงิน" : "คืนเงิน"; }

  function renderEntryList(entries: Entry[]) {
    if (entries.length === 0) return <div className="empty-state"><span>♡</span><h3>ยังไม่มีรายการ</h3><p>เพิ่มรายการแรกของเราได้เลย</p><button type="button" onClick={() => setEntryEditor(true)}>เพิ่มรายการ</button></div>;
    return <div className="transaction-list">{entries.map((entry) => <div className="transaction-swipe" key={entry.id} onTouchStart={(event) => { touchStart.current = { x: event.touches[0].clientX, y: event.touches[0].clientY }; }} onTouchEnd={(event) => { const dx = event.changedTouches[0].clientX - touchStart.current.x; const dy = event.changedTouches[0].clientY - touchStart.current.y; if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy)) setSwipedId(dx < 0 ? entry.id : null); }}><button className="swipe-delete" type="button" onClick={() => setConfirm({ type: "entry", id: entry.id, title: entry.title })}>ลบ</button><div className={`transaction-row${swipedId === entry.id ? " swiped" : ""}`}><span className={`transaction-icon ${entry.kind}`}>{entry.kind === "income" ? "↙" : entry.kind === "expense" ? "↗" : "⇄"}</span><div className="transaction-detail"><strong>{entry.title}</strong><small>{entryLabel(entry.kind)} · {entry.category} · {walletName(data.wallets, entry.walletId)} · {dateLabel(entry.date)} · {(entry.updatedBy ?? entry.createdBy) === "partner" ? context.partnerName : context.ownerName}</small></div><strong className={`transaction-amount ${entry.kind}`}>{entry.kind === "income" ? "+" : entry.kind === "expense" ? "−" : ""}฿{money(entry.amountCents)}</strong><button className="row-edit" type="button" onClick={() => setEntryEditor(entry)} aria-label={`แก้ไข ${entry.title}`}>✎</button><button className="desktop-delete" type="button" onClick={() => setConfirm({ type: "entry", id: entry.id, title: entry.title })} aria-label={`ลบ ${entry.title}`}>🗑</button></div></div>)}</div>;
  }

  return <main className="wallet-screen expanded-screen">
    <div className="wallet-shell expanded-shell">
      <header className="wallet-header"><div className="wallet-brand"><span className="brand-heart">♡</span><div><p>บัญชีคู่เรา</p><small>{context.ownerName} ♡ {context.partnerName || "รอแฟนเข้าร่วม"}</small></div></div><div className="header-actions"><span className="sync-indicator" title="ซิงก์กับเซิร์ฟเวอร์ทุก 5 วินาที">● ข้อมูลร่วมกัน</span><button className="icon-button settings-button" type="button" onClick={() => setTab("settings")} aria-label="เปิดการตั้งค่า">⚙</button></div></header>
      <nav className="wallet-nav" aria-label="เมนูหลัก">{NAV.map((item) => <button key={item.id} type="button" className={tab === item.id ? "active" : ""} onClick={() => setTab(item.id)}><span>{item.icon}</span>{item.label}</button>)}</nav>

      {tab === "home" && <div className="expanded-grid">
        <div><div className="balance-card"><span className="balance-decoration">♡</span><p>ยอดเงินคงเหลือรวม</p><h1>฿{money(totals.balance)}</h1><small>รวมยอดจากทุกกระเป๋าเงิน</small></div><div className="total-cards"><div className="total-card income-card"><span>↙</span><p>รายรับทั้งหมด</p><strong>฿{money(totals.income)}</strong></div><div className="total-card expense-card"><span>↗</span><p>รายจ่ายทั้งหมด</p><strong>฿{money(totals.expense)}</strong></div></div><div className="person-card"><h2>ค่าใช้จ่ายของเรา</h2><div><span>👨🏻 ของผม</span><strong>฿{money(totals.expenseMe)}</strong></div><div><span>👩🏻 ของแฟน</span><strong>฿{money(totals.expensePartner)}</strong></div><div><span>🏠 กองกลาง</span><strong>฿{money(totals.expenseShared)}</strong></div></div><div className="debt-card"><h2>ยอดที่ต้องคืนกัน</h2><strong>{totals.netDebt === 0 ? "เคลียร์กันแล้ว ♡" : totals.netDebt > 0 ? `ผมคืนแฟน ฿${money(totals.netDebt)}` : `แฟนคืนผม ฿${money(-totals.netDebt)}`}</strong>{totals.netDebt !== 0 && <button type="button" onClick={() => { setNewEntryKind("settlement"); setEntryEditor(true); }}>บันทึกการคืนเงิน →</button>}</div></div>
        <div><div className="section-heading"><div><p>เรื่องเงินวันนี้</p><h2>รายการล่าสุด</h2></div><button className="add-button" type="button" onClick={() => setEntryEditor(true)}>＋ เพิ่มรายการ</button></div>{renderEntryList(sortedEntries.slice(0, 5))}<div className="home-panels"><div className="mini-panel"><div className="mini-heading"><h3>บิลใกล้ถึงกำหนด</h3><button type="button" onClick={() => setTab("bills")}>ดูทั้งหมด →</button></div>{nearBills.length ? nearBills.slice(0, 3).map((bill) => <p key={bill.id}><span>{bill.title}</span><strong className={daysUntil(bill.nextDue) < 0 ? "overdue" : ""}>{daysUntil(bill.nextDue) < 0 ? "เลยกำหนด" : daysUntil(bill.nextDue) === 0 ? "วันนี้" : `อีก ${daysUntil(bill.nextDue)} วัน`}</strong></p>) : <small>ไม่มีบิลใกล้ถึงกำหนด</small>}</div><div className="mini-panel"><div className="mini-heading"><h3>เป้าหมายของเรา</h3><button type="button" onClick={() => setTab("plan")}>ดูทั้งหมด →</button></div>{data.goals.length ? data.goals.slice(0, 2).map((goal) => <div className="mini-goal" key={goal.id}><span>{goal.title}</span><strong>{percent(goal.savedCents, goal.targetCents)}%</strong><div className="progress-track"><i style={{ width: `${percent(goal.savedCents, goal.targetCents)}%` }} /></div></div>) : <small>ยังไม่มีเป้าหมายออมเงิน</small>}</div></div></div>
      </div>}

      {tab === "entries" && <section className="tab-panel"><div className="section-heading"><div><p>ค้นหาและจัดการ</p><h2>รายการทั้งหมด</h2></div><div className="section-actions"><button className="light-button" type="button" onClick={exportCsv}>↓ CSV</button><button className="add-button" type="button" onClick={() => setEntryEditor(true)}>＋ เพิ่มรายการ</button></div></div><div className="entry-filters"><label><span>ค้นหารายการ</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="ชื่อ หมวด หรือกระเป๋า" /></label><label><span>เดือน</span><input type="month" value={entryMonth} onChange={(event) => setEntryMonth(event.target.value)} /></label><label><span>ประเภท</span><select value={entryKind} onChange={(event) => setEntryKind(event.target.value as typeof entryKind)}><option value="all">ทุกประเภท</option><option value="income">รายรับ</option><option value="expense">รายจ่าย</option><option value="transfer">โอนเงิน</option><option value="settlement">คืนเงิน</option></select></label><label><span>กระเป๋าของ</span><select value={entryOwner} onChange={(event) => setEntryOwner(event.target.value as typeof entryOwner)}><option value="all">ทุกคน</option><option value="me">ผม</option><option value="partner">แฟน</option><option value="shared">กองกลาง</option></select></label></div><p className="result-count">พบ {filteredEntries.length} รายการ</p>{renderEntryList(filteredEntries)}</section>}

      {tab === "bills" && <section className="tab-panel"><div className="section-heading"><div><p>ไม่พลาดวันจ่าย</p><h2>บิลประจำ</h2></div><button className="add-button" type="button" onClick={() => setBillEditor(true)}>＋ เพิ่มบิล</button></div>{data.bills.length === 0 ? <div className="empty-state"><span>◷</span><h3>ยังไม่มีบิลประจำ</h3><p>เพิ่มค่าเช่า ค่าน้ำ ค่าไฟ หรือสมาชิกที่ต้องจ่ายซ้ำ</p></div> : <div className="card-grid">{[...data.bills].sort((a, b) => a.nextDue.localeCompare(b.nextDue)).map((bill) => <article className="feature-card" key={bill.id}><div className="card-top"><span className="feature-icon">◷</span><span className={`due-pill ${daysUntil(bill.nextDue) < 0 ? "late" : daysUntil(bill.nextDue) <= 7 ? "soon" : ""}`}>{!bill.active ? "พักไว้" : daysUntil(bill.nextDue) < 0 ? "เลยกำหนด" : daysUntil(bill.nextDue) === 0 ? "ครบกำหนดวันนี้" : `อีก ${daysUntil(bill.nextDue)} วัน`}</span></div><h3>{bill.title}</h3><strong className="card-money">฿{money(bill.amountCents)}</strong><p>{bill.frequency === "monthly" ? "ทุกเดือน" : "ทุกสัปดาห์"} · {dateLabel(bill.nextDue)} · {walletName(data.wallets, bill.walletId)}</p><div className="card-actions"><button type="button" disabled={!bill.active} onClick={() => void payBill(bill)}>จ่ายแล้ว</button><button type="button" onClick={() => setBillEditor(bill)}>แก้ไข</button><button type="button" onClick={() => setConfirm({ type: "bill", id: bill.id, title: bill.title })}>ลบ</button></div></article>)}</div>}</section>}

      {tab === "plan" && <section className="tab-panel"><div className="section-heading"><div><p>ช่วยกันไปถึงเป้าหมาย</p><h2>แผนการเงิน</h2></div></div><div className="plan-sections"><section><div className="subheading"><h3>งบรายเดือน</h3><button className="add-button" type="button" onClick={() => setBudgetEditor(true)}>＋ ตั้งงบ</button></div><label className="month-picker">ดูงบเดือน <input type="month" value={planMonth} onChange={(event) => setPlanMonth(event.target.value)} /></label><div className="stack-cards">{data.budgets.filter((budget) => budget.month === planMonth).length === 0 ? <div className="empty-state compact"><p>ยังไม่ได้ตั้งงบสำหรับเดือนนี้</p></div> : data.budgets.filter((budget) => budget.month === planMonth).map((budget) => { const spent = data.entries.filter((entry) => entry.kind === "expense" && entry.category === budget.category && entry.date.startsWith(planMonth)).reduce((sum, entry) => sum + entry.amountCents, 0); return <article className="feature-card" key={budget.id}><div className="budget-row"><strong>{budget.category}</strong><span>฿{money(spent)} / ฿{money(budget.limitCents)}</span></div><div className={`progress-track${spent > budget.limitCents ? " over" : ""}`}><i style={{ width: `${percent(spent, budget.limitCents)}%` }} /></div><small>{spent > budget.limitCents ? `เกินงบ ฿${money(spent - budget.limitCents)}` : `เหลือ ฿${money(budget.limitCents - spent)}`}</small><div className="card-actions"><button type="button" onClick={() => setBudgetEditor(budget)}>แก้ไข</button><button type="button" onClick={() => setConfirm({ type: "budget", id: budget.id, title: budget.category })}>ลบ</button></div></article>; })}</div></section><section><div className="subheading"><h3>เป้าหมายออมเงิน</h3><button className="add-button" type="button" onClick={() => setGoalEditor(true)}>＋ เพิ่มเป้าหมาย</button></div><div className="stack-cards">{data.goals.length === 0 ? <div className="empty-state compact"><p>ชวนกันตั้งเป้าหมายแรกได้เลย</p></div> : data.goals.map((goal) => <article className="feature-card" key={goal.id}><div className="budget-row"><strong>{goal.title}</strong><span>{percent(goal.savedCents, goal.targetCents)}%</span></div><strong className="card-money">฿{money(goal.savedCents)}</strong><p>เป้าหมาย ฿{money(goal.targetCents)}{goal.deadline ? ` · ${dateLabel(goal.deadline)}` : ""}</p><div className="progress-track"><i style={{ width: `${percent(goal.savedCents, goal.targetCents)}%` }} /></div><div className="card-actions"><button type="button" onClick={() => { setFundGoal(goal); setFundAmount(""); }}>เพิ่มยอดออม</button><button type="button" onClick={() => setGoalEditor(goal)}>แก้ไข</button><button type="button" onClick={() => setConfirm({ type: "goal", id: goal.id, title: goal.title })}>ลบ</button></div></article>)}</div></section></div></section>}

      {tab === "wallets" && <section className="tab-panel"><div className="section-heading"><div><p>เงินอยู่ที่ไหนบ้าง</p><h2>กระเป๋าเงิน</h2></div><button className="add-button" type="button" onClick={() => setWalletEditor(true)}>＋ เพิ่มกระเป๋า</button></div><div className="card-grid">{data.wallets.map((wallet) => <article className="feature-card wallet-feature" key={wallet.id}><div className="card-top"><span className="feature-icon">▣</span><span className="due-pill">{OWNER_LABEL[wallet.owner]}</span></div><h3>{wallet.name}</h3><strong className="card-money">฿{money(totals.walletBalances[wallet.id] ?? 0)}</strong><p>ยอดตั้งต้น ฿{money(wallet.openingCents)}</p><div className="card-actions"><button type="button" onClick={() => setWalletEditor(wallet)}>แก้ไข</button><button type="button" onClick={() => setConfirm({ type: "wallet", id: wallet.id, title: wallet.name })}>ลบ</button></div></article>)}</div><p className="section-note">การโอนระหว่างกระเป๋าไม่เพิ่มรายรับหรือรายจ่ายรวม ยอดทุกกระเป๋ารวมกันเท่ากับยอดคงเหลือ</p></section>}

      {tab === "reports" && <section className="tab-panel"><div className="section-heading"><div><p>มองย้อนกลับไปด้วยกัน</p><h2>รายงานรายเดือน</h2></div><label className="month-picker">เดือน <input type="month" value={reportMonth} onChange={(event) => setReportMonth(event.target.value)} /></label></div><div className="report-stats"><div className="total-card income-card"><span>↙</span><p>รายรับเดือนนี้</p><strong>฿{money(monthlyIncome)}</strong></div><div className="total-card expense-card"><span>↗</span><p>รายจ่ายเดือนนี้</p><strong>฿{money(monthlyExpense)}</strong></div><div className="total-card"><span>♡</span><p>เงินสุทธิเดือนนี้</p><strong>฿{money(monthlyIncome - monthlyExpense)}</strong></div></div><div className="feature-card report-breakdown"><h3>รายรับแยกกระเป๋า</h3><div className="report-category"><div><span>👨🏻 ของผม</span><strong>฿{money(monthlyIncomeByOwner("me"))}</strong></div></div><div className="report-category"><div><span>👩🏻 ของแฟน</span><strong>฿{money(monthlyIncomeByOwner("partner"))}</strong></div></div><div className="report-category"><div><span>🏠 กองกลาง</span><strong>฿{money(monthlyIncomeByOwner("shared"))}</strong></div></div></div><div className="feature-card report-breakdown"><h3>รายจ่ายตามหมวดหมู่</h3>{expenseByCategory.length ? expenseByCategory.map((item) => <div className="report-category" key={item.category}><div><span>{item.category}</span><strong>฿{money(item.amount)}</strong></div><div className="progress-track"><i style={{ width: `${percent(item.amount, monthlyExpense)}%` }} /></div></div>) : <p>ยังไม่มีรายจ่ายในเดือนนี้</p>}</div><div className="feature-card report-breakdown"><h3>รายการในเดือนนี้</h3>{renderEntryList([...monthlyEntries].sort((a, b) => b.date.localeCompare(a.date)))}</div></section>}

      {tab === "settings" && <section className="tab-panel"><div className="section-heading"><div><p>บัญชีคู่ของเรา</p><h2>ตั้งค่าและข้อมูล</h2></div></div><div className="settings-grid"><div className="feature-card settings-block"><h3>สมาชิกและการซิงก์</h3><p>คุณเข้าใช้ในชื่อ <strong>{context.name}</strong> · รหัสคู่ <strong>{context.coupleCode}</strong></p><p>แฟน: <strong>{context.partnerName || "ยังไม่เข้าร่วม"}</strong></p>{context.inviteCode && <div className="invite-box"><span>รหัสเชิญสำหรับแฟน</span><strong>{context.inviteCode}</strong><button type="button" onClick={() => void copyText(context.inviteCode, "คัดลอกรหัสเชิญแล้ว")}>คัดลอก</button></div>}<p className="field-hint">ให้แฟนเปิดแอปจากเครื่องของตัวเอง แล้วเลือก “รับคำเชิญ” ข้อมูลจะซิงก์ผ่านเซิร์ฟเวอร์เดียวกัน</p><button className="light-button" type="button" onClick={() => void refresh().then(() => notify("อัปเดตข้อมูลล่าสุดแล้ว")).catch(() => notify("ซิงก์ไม่สำเร็จ"))}>↻ ซิงก์ตอนนี้</button></div><div className="feature-card settings-block"><h3>เปลี่ยน PIN ของฉัน</h3><div className="field-grid"><label className="field"><span>PIN เดิม</span><input type="password" inputMode="numeric" maxLength={6} value={oldPin} onChange={(event) => setOldPin(event.target.value.replace(/\D/g, ""))} /></label><label className="field"><span>PIN ใหม่</span><input type="password" inputMode="numeric" maxLength={6} value={newPin} onChange={(event) => setNewPin(event.target.value.replace(/\D/g, ""))} /></label></div><label className="field"><span>ยืนยัน PIN ใหม่</span><input type="password" inputMode="numeric" maxLength={6} value={confirmPin} onChange={(event) => setConfirmPin(event.target.value.replace(/\D/g, ""))} /></label>{pinError && <p className="auth-error" role="alert">{pinError}</p>}<button className="add-button" type="button" onClick={() => void savePin()} disabled={pinBusy}>เปลี่ยน PIN</button></div><div className="feature-card settings-block"><h3>สำรองและแชร์ข้อมูล</h3><p>ไฟล์สำรอง JSON เก็บรายการ กระเป๋า บิล งบ และเป้าหมายทั้งหมด</p><div className="settings-actions"><button className="light-button" type="button" onClick={exportBackup}>↓ ดาวน์โหลดข้อมูลทั้งหมด</button><button className="light-button" type="button" onClick={() => fileInput.current?.click()} disabled={context.member !== "me"}>↑ กู้คืนจากไฟล์</button><input ref={fileInput} className="sr-only" type="file" accept="application/json,.json" onChange={(event) => { const file = event.target.files?.[0]; if (file) void importBackup(file); }} /></div><p className="field-hint">การกู้คืนจะแทนข้อมูลปัจจุบันทั้งคู่และทำได้โดยเจ้าของบัญชี</p><button className="light-button" type="button" onClick={() => void copyText(`💗 สรุปบัญชีคู่เรา\nยอดคงเหลือ ฿${money(totals.balance)}\nรายรับ ฿${money(totals.income)}\nรายจ่าย ฿${money(totals.expense)}\nผมใช้ ฿${money(totals.expenseMe)}\nแฟนใช้ ฿${money(totals.expensePartner)}`, "คัดลอกสรุปยอดแล้ว")}>คัดลอกสรุปยอดส่งให้แฟน</button></div><div className="feature-card settings-block"><h3>ความปลอดภัย</h3><p>PIN ของแต่ละคนแยกกัน เซิร์ฟเวอร์เก็บเฉพาะรหัสที่ผ่านการแฮช และการเข้าสู่ระบบหมดอายุใน 30 วัน</p><div className="settings-actions"><button className="light-button" type="button" onClick={() => void authAction("logout")}>ออกจากเครื่องนี้</button><button className="danger-button" type="button" onClick={() => void authAction("logoutAll")}>ออกจากทุกเครื่องของฉัน</button></div><p className="field-hint">ถ้าเครื่องหาย ให้เข้าใช้งานจากเครื่องอื่นแล้วกดออกจากทุกเครื่องของฉัน</p></div></div></section>}
    </div>

    {entryEditor && <EntryEditor entry={entryEditor === true ? undefined : entryEditor} initialKind={newEntryKind} initialSourceOwner={newEntryKind === "settlement" ? totals.netDebt > 0 ? "me" : "partner" : undefined} wallets={data.wallets} member={context.member} onSave={mutate} onClose={() => { setEntryEditor(null); setNewEntryKind("expense"); }} />}
    {walletEditor && <WalletForm wallet={walletEditor === true ? undefined : walletEditor} onSave={mutate} onClose={() => setWalletEditor(null)} />}
    {billEditor && <BillForm bill={billEditor === true ? undefined : billEditor} wallets={data.wallets} onSave={mutate} onClose={() => setBillEditor(null)} />}
    {budgetEditor && <BudgetForm budget={budgetEditor === true ? undefined : budgetEditor} onSave={mutate} onClose={() => setBudgetEditor(null)} />}
    {goalEditor && <GoalForm goal={goalEditor === true ? undefined : goalEditor} onSave={mutate} onClose={() => setGoalEditor(null)} />}
    {fundGoal && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setFundGoal(null); }}><section className="wallet-modal" role="dialog" aria-modal="true" aria-label="เพิ่มยอดออม"><div className="modal-heading"><div><p>{fundGoal.title}</p><h2>เพิ่มยอดออม</h2></div><button className="close-button" type="button" onClick={() => setFundGoal(null)} aria-label="ปิด">×</button></div><label className="field"><span>จำนวนเงินที่เก็บเพิ่ม (บาท)</span><input inputMode="decimal" value={fundAmount} onChange={(event) => setFundAmount(event.target.value)} placeholder="0.00" /></label><p className="field-hint">การเพิ่มยอดออมเป็นการกำหนดเงินไว้สำหรับเป้าหมาย ยอดคงเหลือในกระเป๋าไม่เปลี่ยน</p><button className="save-button" type="button" onClick={async () => { const amount = cents(Number(fundAmount)); if (!/^\d+(\.\d{1,2})?$/.test(fundAmount) || !Number.isSafeInteger(amount) || amount <= 0) { notify("กรอกจำนวนเงินที่ถูกต้อง"); return; } if (await mutate({ type: "setGoalSaved", id: fundGoal.id, savedCents: fundGoal.savedCents + amount })) { setFundGoal(null); notify("เพิ่มยอดออมแล้ว"); } }}>บันทึกยอดออม</button></section></div>}
    {confirm && <div className="modal-backdrop"><section className="wallet-modal confirm-modal" role="alertdialog" aria-modal="true" aria-label="ยืนยันการลบ"><div className="confirm-icon">🗑</div><h2>ลบ “{confirm.title}” ไหม?</h2><p>ข้อมูลรายการนี้จะถูกลบออกจากบัญชีคู่</p><div className="confirm-actions"><button type="button" onClick={() => setConfirm(null)}>ยกเลิก</button><button type="button" onClick={() => void removeTarget()}>ลบรายการ</button></div></section></div>}
    {restoreData && <div className="modal-backdrop"><section className="wallet-modal confirm-modal" role="alertdialog" aria-modal="true" aria-label="ยืนยันการกู้คืน"><div className="confirm-icon">↻</div><h2>กู้คืนข้อมูลทั้งหมด?</h2><p>ข้อมูลปัจจุบันของทั้งสองคนจะถูกแทนที่ด้วยไฟล์สำรอง ({restoreData.entries.length} รายการ) ดาวน์โหลดข้อมูลปัจจุบันก่อนหากต้องการเก็บไว้</p><div className="confirm-actions"><button type="button" onClick={() => setRestoreData(null)}>ยกเลิก</button><button type="button" onClick={async () => { if (await mutate({ type: "restore", value: restoreData })) { setRestoreData(null); notify("กู้คืนข้อมูลเรียบร้อยแล้ว"); } }}>ยืนยันกู้คืน</button></div></section></div>}
  </main>;
}
