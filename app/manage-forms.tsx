"use client";

import { useState, type ReactNode } from "react";
import { baht, cents, EXPENSE_CATEGORIES, currentMonth, newId, today, type Bill, type Budget, type Goal, type Wallet, type WalletOperation } from "@/lib/wallet";

type FormBase = { onSave: (operation: WalletOperation) => Promise<boolean>; onClose: () => void };

function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="wallet-modal" role="dialog" aria-modal="true" aria-label={title}><div className="modal-heading"><div><p>บัญชีคู่เรา</p><h2>{title}</h2></div><button className="close-button" type="button" onClick={onClose} aria-label="ปิด">×</button></div>{children}</section></div>;
}

function parseMoney(input: string) {
  const value = cents(Number(input));
  return /^\d+(\.\d{1,2})?$/.test(input) && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export function WalletForm({ wallet, onSave, onClose }: FormBase & { wallet?: Wallet }) {
  const [name, setName] = useState(wallet?.name ?? "");
  const [owner, setOwner] = useState<Wallet["owner"]>(wallet?.owner ?? "shared");
  const [opening, setOpening] = useState(wallet ? String(baht(wallet.openingCents)) : "0");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    const openingCents = parseMoney(opening);
    if (!name.trim()) { setError("กรอกชื่อกระเป๋า"); return; }
    if (openingCents === null) { setError("ยอดตั้งต้นต้องเป็นจำนวนเงินตั้งแต่ 0 บาท และไม่เกิน 2 ตำแหน่งทศนิยม"); return; }
    setBusy(true);
    if (await onSave({ type: "upsertWallet", value: { id: wallet?.id ?? newId("wallet"), name: name.trim(), owner, openingCents } })) onClose();
    setBusy(false);
  }
  return <Modal title={wallet ? "แก้ไขกระเป๋าเงิน" : "เพิ่มกระเป๋าเงิน"} onClose={onClose}><label className="field"><span>ชื่อกระเป๋า</span><input maxLength={60} value={name} onChange={(event) => setName(event.target.value)} placeholder="เช่น บัญชีธนาคารของเรา" /></label><label className="field"><span>เจ้าของกระเป๋า</span><select value={owner} onChange={(event) => setOwner(event.target.value as Wallet["owner"])}><option value="me">ของผม</option><option value="partner">ของแฟน</option><option value="shared">กองกลาง</option></select></label><label className="field"><span>ยอดเงินตั้งต้น (บาท)</span><input inputMode="decimal" value={opening} onChange={(event) => setOpening(event.target.value)} /></label>{error && <p className="auth-error" role="alert">{error}</p>}<button className="save-button" type="button" onClick={save} disabled={busy}>{busy ? "กำลังบันทึก..." : "บันทึกกระเป๋า"}</button></Modal>;
}

export function BillForm({ bill, wallets, onSave, onClose }: FormBase & { bill?: Bill; wallets: Wallet[] }) {
  const [title, setTitle] = useState(bill?.title ?? "");
  const [amount, setAmount] = useState(bill ? String(baht(bill.amountCents)) : "");
  const [category, setCategory] = useState(bill?.category ?? "บิล/ค่าใช้จ่าย");
  const [walletId, setWalletId] = useState(bill?.walletId ?? wallets[0]?.id ?? "");
  const [shareMePercent, setShareMePercent] = useState(String(bill?.shareMePercent ?? (wallets.find((wallet) => wallet.id === (bill?.walletId ?? wallets[0]?.id))?.owner === "me" ? 100 : wallets.find((wallet) => wallet.id === (bill?.walletId ?? wallets[0]?.id))?.owner === "partner" ? 0 : 50)));
  const [nextDue, setNextDue] = useState(bill?.nextDue ?? today());
  const [frequency, setFrequency] = useState<Bill["frequency"]>(bill?.frequency ?? "monthly");
  const [active, setActive] = useState(bill?.active ?? true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  function selectBillWallet(id: string) {
    setWalletId(id);
    if (!bill) {
      const owner = wallets.find((wallet) => wallet.id === id)?.owner;
      setShareMePercent(owner === "me" ? "100" : owner === "partner" ? "0" : "50");
    }
  }
  async function save() {
    const amountCents = parseMoney(amount);
    if (!title.trim() || amountCents === null || amountCents === 0 || !walletId || !nextDue) { setError("กรอกชื่อ จำนวนเงิน กระเป๋า และวันครบกำหนดให้ครบ"); return; }
    if (!/^\d{1,3}$/.test(shareMePercent) || Number(shareMePercent) > 100) { setError("สัดส่วนของผมต้องอยู่ระหว่าง 0–100%"); return; }
    setBusy(true);
    if (await onSave({ type: "upsertBill", value: { id: bill?.id ?? newId("bill"), title: title.trim(), category, amountCents, walletId, nextDue, dueDay: bill && nextDue === bill.nextDue ? bill.dueDay : Number(nextDue.slice(-2)), shareMePercent: Number(shareMePercent), frequency, active } })) onClose();
    setBusy(false);
  }
  return <Modal title={bill ? "แก้ไขบิลประจำ" : "เพิ่มบิลประจำ"} onClose={onClose}><label className="field"><span>ชื่อบิล</span><input maxLength={100} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="เช่น ค่าอินเทอร์เน็ต" /></label><div className="field-grid"><label className="field"><span>จำนวนเงิน (บาท)</span><input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} /></label><label className="field"><span>ครบกำหนดครั้งถัดไป</span><input type="date" value={nextDue} onChange={(event) => setNextDue(event.target.value)} /></label></div><div className="field-grid"><label className="field"><span>ความถี่</span><select value={frequency} onChange={(event) => setFrequency(event.target.value as Bill["frequency"])}><option value="monthly">ทุกเดือน</option><option value="weekly">ทุกสัปดาห์</option></select></label><label className="field"><span>จ่ายจากกระเป๋า</span><select value={walletId} onChange={(event) => selectBillWallet(event.target.value)}>{wallets.map((wallet) => <option key={wallet.id} value={wallet.id}>{wallet.name}</option>)}</select></label></div><label className="field"><span>หมวดหมู่</span><select value={category} onChange={(event) => setCategory(event.target.value)}>{EXPENSE_CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}</select></label><label className="field"><span>ส่วนของผม (%) · ที่เหลือเป็นของแฟน</span><input type="number" min="0" max="100" step="1" inputMode="numeric" value={shareMePercent} onChange={(event) => setShareMePercent(event.target.value)} /></label><label className="check-field"><input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} />เปิดการเตือนบนหน้าหลัก</label><p className="field-hint">เมื่อกด “จ่ายแล้ว” ระบบจะบันทึกรายจ่ายและเลื่อนวันครบกำหนดครั้งถัดไป</p>{error && <p className="auth-error" role="alert">{error}</p>}<button className="save-button" type="button" onClick={save} disabled={busy}>{busy ? "กำลังบันทึก..." : "บันทึกบิล"}</button></Modal>;
}

export function BudgetForm({ budget, onSave, onClose }: FormBase & { budget?: Budget }) {
  const [category, setCategory] = useState(budget?.category ?? EXPENSE_CATEGORIES[0]);
  const [month, setMonth] = useState(budget?.month ?? currentMonth());
  const [limit, setLimit] = useState(budget ? String(baht(budget.limitCents)) : "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    const limitCents = parseMoney(limit);
    if (!category || !month || limitCents === null || limitCents === 0) { setError("กรอกหมวด เดือน และวงเงินให้ครบ"); return; }
    setBusy(true);
    if (await onSave({ type: "upsertBudget", value: { id: budget?.id ?? newId("budget"), category, month, limitCents } })) onClose();
    setBusy(false);
  }
  return <Modal title={budget ? "แก้ไขงบรายเดือน" : "ตั้งงบรายเดือน"} onClose={onClose}><label className="field"><span>หมวดหมู่</span><select value={category} onChange={(event) => setCategory(event.target.value)}>{EXPENSE_CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}</select></label><div className="field-grid"><label className="field"><span>เดือน</span><input type="month" value={month} onChange={(event) => setMonth(event.target.value)} /></label><label className="field"><span>วงเงิน (บาท)</span><input inputMode="decimal" value={limit} onChange={(event) => setLimit(event.target.value)} /></label></div>{error && <p className="auth-error" role="alert">{error}</p>}<button className="save-button" type="button" onClick={save} disabled={busy}>{busy ? "กำลังบันทึก..." : "บันทึกงบ"}</button></Modal>;
}

export function GoalForm({ goal, onSave, onClose }: FormBase & { goal?: Goal }) {
  const [title, setTitle] = useState(goal?.title ?? "");
  const [target, setTarget] = useState(goal ? String(baht(goal.targetCents)) : "");
  const [saved, setSaved] = useState(goal ? String(baht(goal.savedCents)) : "0");
  const [deadline, setDeadline] = useState(goal?.deadline ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    const targetCents = parseMoney(target), savedCents = parseMoney(saved);
    if (!title.trim() || targetCents === null || targetCents === 0 || savedCents === null) { setError("กรอกชื่อเป้าหมายและจำนวนเงินให้ถูกต้อง"); return; }
    setBusy(true);
    if (await onSave({ type: "upsertGoal", value: { id: goal?.id ?? newId("goal"), title: title.trim(), targetCents, savedCents, deadline } })) onClose();
    setBusy(false);
  }
  return <Modal title={goal ? "แก้ไขเป้าหมาย" : "เพิ่มเป้าหมายออมเงิน"} onClose={onClose}><label className="field"><span>ชื่อเป้าหมาย</span><input maxLength={100} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="เช่น เที่ยวด้วยกัน" /></label><div className="field-grid"><label className="field"><span>ยอดเป้าหมาย (บาท)</span><input inputMode="decimal" value={target} onChange={(event) => setTarget(event.target.value)} /></label><label className="field"><span>เก็บไว้แล้ว (บาท)</span><input inputMode="decimal" value={saved} onChange={(event) => setSaved(event.target.value)} /></label></div><label className="field"><span>วันที่ตั้งใจเก็บครบ (ไม่บังคับ)</span><input type="date" value={deadline} onChange={(event) => setDeadline(event.target.value)} /></label><p className="field-hint">ยอดออมเป็นการแบ่งเป้าหมายจากเงินที่มีอยู่ ไม่ถูกนับเป็นรายจ่ายอีกครั้ง</p>{error && <p className="auth-error" role="alert">{error}</p>}<button className="save-button" type="button" onClick={save} disabled={busy}>{busy ? "กำลังบันทึก..." : "บันทึกเป้าหมาย"}</button></Modal>;
}
