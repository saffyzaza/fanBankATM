"use client";

import { useState } from "react";
import { cents, baht, EXPENSE_CATEGORIES, INCOME_CATEGORIES, newId, today, type Entry, type EntryKind, type Member, type Wallet, type WalletOperation } from "@/lib/wallet";

export default function EntryEditor({ entry, initialKind = "expense", initialSourceOwner, wallets, member, onSave, onClose }: { entry?: Entry; initialKind?: EntryKind; initialSourceOwner?: Member; wallets: Wallet[]; member: Member; onSave: (operation: WalletOperation) => Promise<boolean>; onClose: () => void }) {
  const [kind, setKind] = useState<EntryKind>(entry?.kind ?? initialKind);
  const [title, setTitle] = useState(entry?.title ?? "");
  const [amount, setAmount] = useState(entry ? String(baht(entry.amountCents)) : "");
  const [category, setCategory] = useState(entry?.category ?? "");
  const initialWalletId = entry?.walletId ?? (initialKind === "settlement" ? wallets.find((wallet) => wallet.owner === initialSourceOwner)?.id : undefined) ?? wallets[0]?.id ?? "";
  const [walletId, setWalletId] = useState(initialWalletId);
  const [toWalletId, setToWalletId] = useState(entry?.toWalletId ?? wallets.find((wallet) => wallet.id !== initialWalletId && (initialKind !== "settlement" || (wallet.owner !== "shared" && wallet.owner !== initialSourceOwner)))?.id ?? "");
  const [date, setDate] = useState(entry?.date ?? today());
  const [splitMode, setSplitMode] = useState<"mine" | "partner" | "half" | "custom">(() => {
    if (!entry || entry.kind !== "expense") return "mine";
    if (entry.shareMeCents === entry.amountCents) return "mine";
    if (entry.sharePartnerCents === entry.amountCents) return "partner";
    if (Math.abs((entry.shareMeCents ?? 0) - (entry.sharePartnerCents ?? 0)) <= 1) return "half";
    return "custom";
  });
  const [customMe, setCustomMe] = useState(entry ? String(baht(entry.shareMeCents ?? 0)) : "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const source = wallets.find((wallet) => wallet.id === walletId);
  const destinationOptions = wallets.filter((wallet) => wallet.id !== walletId && (kind !== "settlement" || (source && source.owner !== "shared" && wallet.owner !== "shared" && wallet.owner !== source.owner)));

  function selectKind(value: EntryKind) {
    if (value !== kind && (value === "income" || value === "expense")) setCategory("");
    setKind(value);
    setError("");
    if (value === "expense" && !entry) {
      setSplitMode(source?.owner === "partner" ? "partner" : source?.owner === "shared" ? "half" : "mine");
    }
    if (value === "settlement") {
      const personal = wallets.find((wallet) => wallet.owner === member);
      if (personal) setWalletId(personal.id);
    }
  }

  function selectWallet(id: string) {
    setWalletId(id);
    setToWalletId("");
    if (!entry && kind === "expense") {
      const owner = wallets.find((wallet) => wallet.id === id)?.owner;
      setSplitMode(owner === "partner" ? "partner" : owner === "shared" ? "half" : "mine");
    }
  }

  async function save() {
    if (saving) return;
    const amountCents = cents(Number(amount));
    if (!title.trim()) { setError("กรอกชื่อรายการ"); return; }
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || !/^\d+(\.\d{1,2})?$/.test(amount)) { setError("กรอกจำนวนเงินมากกว่า 0 และไม่เกิน 2 ตำแหน่งทศนิยม"); return; }
    if (!source) { setError("เลือกกระเป๋าเงิน"); return; }
    if ((kind === "transfer" || kind === "settlement") && !destinationOptions.some((wallet) => wallet.id === toWalletId)) { setError("เลือกกระเป๋าปลายทางที่ถูกต้อง"); return; }
    if ((kind === "income" || kind === "expense") && !category) { setError("เลือกหมวดหมู่"); return; }
    if (!date) { setError("เลือกวันที่"); return; }
    const shareMeCents = splitMode === "mine" ? amountCents : splitMode === "partner" ? 0 : splitMode === "half" ? Math.floor(amountCents / 2) : cents(Number(customMe));
    if (kind === "expense" && (!Number.isSafeInteger(shareMeCents) || shareMeCents < 0 || shareMeCents > amountCents)) { setError("ยอดส่วนของผมต้องอยู่ระหว่าง 0 ถึงยอดรายการ"); return; }
    const next: Entry = {
      id: entry?.id ?? newId("tx"), kind, title: title.trim(),
      category: kind === "transfer" ? "โอนเงิน" : kind === "settlement" ? "คืนเงิน" : category,
      amountCents, walletId, toWalletId: kind === "transfer" || kind === "settlement" ? toWalletId : undefined,
      date, shareMeCents: kind === "expense" ? shareMeCents : undefined,
      sharePartnerCents: kind === "expense" ? amountCents - shareMeCents : undefined,
      createdBy: entry?.createdBy ?? member, createdAt: entry?.createdAt ?? new Date().toISOString(),
    };
    setSaving(true);
    const ok = await onSave({ type: "upsertEntry", value: next });
    setSaving(false);
    if (ok) onClose();
  }

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
    <section className="wallet-modal entry-modal" role="dialog" aria-modal="true" aria-labelledby="entry-title">
      <div className="modal-heading"><div><p>สมุดบัญชีของเรา</p><h2 id="entry-title">{entry ? "แก้ไขรายการ" : "เพิ่มรายการใหม่"}</h2></div><button className="close-button" type="button" onClick={onClose} disabled={saving} aria-label="ปิด">×</button></div>
      <div className="type-toggle four-way" role="group" aria-label="ประเภทรายการ">{(["expense", "income", "transfer", "settlement"] as EntryKind[]).map((value) => <button key={value} type="button" className={kind === value ? "active" : ""} onClick={() => selectKind(value)}>{value === "expense" ? "รายจ่าย" : value === "income" ? "รายรับ" : value === "transfer" ? "โอนเงิน" : "คืนเงิน"}</button>)}</div>
      <div className="field-grid"><label className="field"><span>ชื่อรายการ</span><input maxLength={100} value={title} onChange={(event) => { setTitle(event.target.value); setError(""); }} placeholder="เช่น ซื้ออาหารเย็น" /></label><label className="field"><span>จำนวนเงิน (บาท)</span><input inputMode="decimal" value={amount} onChange={(event) => { setAmount(event.target.value); setError(""); }} placeholder="0.00" /></label></div>
      <div className="field-grid"><label className="field"><span>{kind === "transfer" || kind === "settlement" ? "จากกระเป๋า" : "กระเป๋าที่ใช้"}</span><select value={walletId} onChange={(event) => selectWallet(event.target.value)}>{wallets.map((wallet) => <option key={wallet.id} value={wallet.id}>{wallet.name}</option>)}</select></label><label className="field"><span>วันที่</span><input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label></div>
      {(kind === "transfer" || kind === "settlement") && <label className="field"><span>ไปยังกระเป๋า</span><select value={toWalletId} onChange={(event) => setToWalletId(event.target.value)}><option value="">เลือกกระเป๋าปลายทาง</option>{destinationOptions.map((wallet) => <option key={wallet.id} value={wallet.id}>{wallet.name}</option>)}</select></label>}
      {(kind === "income" || kind === "expense") && <label className="field"><span>หมวดหมู่</span><select value={category} onChange={(event) => setCategory(event.target.value)}><option value="">เลือกหมวดหมู่</option>{(kind === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).map((item) => <option key={item} value={item}>{item}</option>)}</select></label>}
      {kind === "expense" && <div className="field"><span>แบ่งค่าใช้จ่าย</span><div className="split-options">{(["mine", "partner", "half", "custom"] as const).map((value) => <button key={value} type="button" className={splitMode === value ? "selected" : ""} onClick={() => setSplitMode(value)}>{value === "mine" ? "ของผม" : value === "partner" ? "ของแฟน" : value === "half" ? "หารครึ่ง" : "กำหนดเอง"}</button>)}</div>{splitMode === "custom" && <label className="field"><span>ส่วนของผม (บาท) · ที่เหลือเป็นของแฟน</span><input inputMode="decimal" value={customMe} onChange={(event) => setCustomMe(event.target.value)} placeholder="0.00" /></label>}<small className="field-hint">ถ้าจ่ายจากกระเป๋าส่วนตัว ระบบจะคำนวณยอดที่ต้องคืนกันให้อัตโนมัติ</small></div>}
      {kind === "settlement" && <p className="field-hint">การคืนเงินจะโอนระหว่างกระเป๋าส่วนตัวของทั้งสองคน และปรับยอดค้างคืน</p>}
      {error && <p className="auth-error" role="alert">{error}</p>}
      <button className="save-button" type="button" onClick={save} disabled={saving}>{saving ? <><span className="spinner" />กำลังบันทึก...</> : entry ? "บันทึกการแก้ไข" : "บันทึกรายการ"}</button>
    </section>
  </div>;
}
