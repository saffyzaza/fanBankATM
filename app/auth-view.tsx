"use client";

import { useEffect, useState } from "react";
import type { AuthContext, Member } from "@/lib/wallet";

type Hint = { coupleCode: string; member: Member };
type Mode = "setup" | "join" | "login";
const KEYPAD = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "delete"];

function strength(pin: string) {
  if (!pin) return 0;
  const unique = new Set(pin).size;
  if (pin.length < 4 || unique <= 2 || "0123456789".includes(pin) || "9876543210".includes(pin)) return 1;
  return pin.length === 6 && unique >= 4 ? 3 : 2;
}

export default function AuthView({ hint, onAuthenticated }: { hint: Hint | null; onAuthenticated: (context: AuthContext) => Promise<void> }) {
  const [showHint, setShowHint] = useState(!!hint);
  const [mode, setMode] = useState<Mode>("setup");
  const [name, setName] = useState("");
  const [coupleCode, setCoupleCode] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [member, setMember] = useState<Member>("me");
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [shake, setShake] = useState(false);

  async function sendAuth(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify(body) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "เข้าสู่ระบบไม่สำเร็จ");
      await onAuthenticated(result.context as AuthContext);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ");
      setPin("");
      setShake(true);
      window.setTimeout(() => setShake(false), 500);
    } finally {
      setBusy(false);
    }
  }

  function submitForm() {
    if (busy) return;
    if (!/^\d{6}$/.test(pin)) { setError("PIN ต้องเป็นตัวเลข 6 หลัก"); return; }
    if (mode !== "login" && pin !== confirmPin) { setError("PIN ยืนยันไม่ตรงกัน"); return; }
    if (mode === "setup") {
      if (!name.trim()) { setError("กรอกชื่อของคุณ"); return; }
      let legacyTransactions: unknown = [];
      try { legacyTransactions = JSON.parse(localStorage.getItem("couple-wallet-transactions") || "[]"); } catch { /* เริ่มบัญชีใหม่เมื่อข้อมูลเดิมเสีย */ }
      void sendAuth({ action: "setup", name: name.trim(), pin, legacyTransactions });
    } else if (mode === "join") {
      if (!name.trim() || !inviteCode.trim()) { setError("กรอกชื่อและรหัสเชิญ"); return; }
      void sendAuth({ action: "join", name: name.trim(), inviteCode: inviteCode.trim().toUpperCase(), pin });
    } else {
      if (!coupleCode.trim()) { setError("กรอกรหัสคู่"); return; }
      void sendAuth({ action: "login", coupleCode: coupleCode.trim().toUpperCase(), member, pin });
    }
  }

  function pressKey(key: string) {
    if (busy) return;
    if (key === "delete") { setPin((current) => current.slice(0, -1)); return; }
    if (pin.length >= 6) return;
    const next = pin + key;
    setPin(next);
    if (next.length === 6 && hint) void sendAuth({ action: "login", coupleCode: hint.coupleCode, member: hint.member, pin: next });
  }

  useEffect(() => {
    if (!showHint || !hint) return;
    function onKeyDown(event: KeyboardEvent) {
      if (/^[0-9]$/.test(event.key)) pressKey(event.key);
      if (event.key === "Backspace") pressKey("delete");
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  if (showHint && hint) return (
    <main className="pin-screen">
      <section className="pin-content" aria-label="สมุดบัญชีของเรา">
        <div className={`pin-header${shake ? " shake" : ""}`}>
          <p className="book-name">สมุดบัญชีของเรา</p>
          <svg className="lock-icon" viewBox="0 0 40 48" fill="none" aria-hidden="true"><path d="M9 20v-6a11 11 0 0 1 22 0v6" stroke="currentColor" strokeWidth="4" strokeLinecap="round" /><rect x="3" y="19" width="34" height="27" rx="3" fill="currentColor" /></svg>
          <h1>ใส่รหัส PIN</h1>
          <p className="pin-subtitle">{hint.member === "me" ? "ของผม" : "ของแฟน"} · รหัสผ่าน 6 หลัก</p>
          <div className="pin-dots" role="status" aria-label={`กรอกรหัสแล้ว ${pin.length} จาก 6 หลัก`}>
            {Array.from({ length: 6 }, (_, index) => <span key={index} className={`pin-dot${index < pin.length ? " filled" : ""}`} />)}
          </div>
          <button className="pin-cancel" type="button" onClick={() => { setShowHint(false); setMode("login"); setCoupleCode(hint.coupleCode); setMember(hint.member); setPin(""); setError(""); }}>เข้าบัญชีอื่น</button>
        </div>
        <div className="keypad" aria-label="แป้นตัวเลข PIN">
          {KEYPAD.map((key, index) => key === "" ? <span key="empty" aria-hidden="true" /> : <button key={`${key}-${index}`} className={`key ${key === "delete" ? "delete-key" : "number-key"}`} type="button" onClick={() => pressKey(key)} disabled={busy || (key === "delete" ? pin.length === 0 : pin.length === 6)} aria-label={key === "delete" ? "ลบตัวเลขล่าสุด" : `เลข ${key}`}>{key === "delete" ? <svg viewBox="0 0 40 30" fill="none" aria-hidden="true"><path d="M14 3h20a3 3 0 0 1 3 3v18a3 3 0 0 1-3 3H14L3 15 14 3Z" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" /><path d="m20 10 9 10m0-10-9 10" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" /></svg> : key}</button>)}
        </div>
        {error && <div className="pin-message" role="alert">{error}</div>}
      </section>
    </main>
  );

  return (
    <main className="welcome-screen">
      <section className="welcome-art"><div><span>♡</span><h1>สมุดบัญชีของเรา</h1><p>ดูแลเงินและทุกเป้าหมายไปด้วยกัน</p></div></section>
      <section className="welcome-panel" aria-label="เริ่มใช้บัญชีคู่เรา">
        <div className="welcome-card">
          <div className="welcome-mark">♡</div>
          <h2>{mode === "setup" ? "สร้างบัญชีคู่ของเรา" : mode === "join" ? "เข้าร่วมบัญชีคู่" : "เข้าสู่บัญชีคู่"}</h2>
          <p className="welcome-help">{mode === "setup" ? "ตั้ง PIN ของคุณ แล้วส่งรหัสเชิญให้แฟน" : mode === "join" ? "ใช้รหัสเชิญที่แฟนส่งให้" : "ใช้รหัสคู่และ PIN ของคุณ"}</p>
          <div className="welcome-tabs" role="group" aria-label="วิธีเริ่มต้น">
            <button type="button" className={mode === "setup" ? "active" : ""} onClick={() => { setMode("setup"); setError(""); }}>สร้างใหม่</button>
            <button type="button" className={mode === "join" ? "active" : ""} onClick={() => { setMode("join"); setError(""); }}>รับคำเชิญ</button>
            <button type="button" className={mode === "login" ? "active" : ""} onClick={() => { setMode("login"); setError(""); }}>เข้าสู่ระบบ</button>
          </div>
          {mode !== "login" && <label className="field"><span>ชื่อของคุณ</span><input type="text" maxLength={40} placeholder="ชื่อที่แสดงในบัญชี" value={name} onChange={(event) => setName(event.target.value)} /></label>}
          {mode === "join" && <label className="field"><span>รหัสเชิญจากแฟน</span><input type="text" autoCapitalize="characters" placeholder="กรอกรหัสเชิญ" value={inviteCode} onChange={(event) => setInviteCode(event.target.value.toUpperCase())} /></label>}
          {mode === "login" && <><label className="field"><span>รหัสคู่</span><input type="text" autoCapitalize="characters" placeholder="กรอกรหัสคู่" value={coupleCode} onChange={(event) => setCoupleCode(event.target.value.toUpperCase())} /></label><div className="field"><span>เข้าใช้ในชื่อ</span><div className="person-options"><button type="button" className={member === "me" ? "selected" : ""} onClick={() => setMember("me")}>ของผม</button><button type="button" className={member === "partner" ? "selected" : ""} onClick={() => setMember("partner")}>ของแฟน</button></div></div></>}
          <label className="field"><span>PIN 6 หลัก</span><input type="password" inputMode="numeric" maxLength={6} autoComplete="new-password" placeholder="••••••" value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 6))} /></label>
          {mode !== "login" && <><div className="welcome-strength"><div className="strength-bars">{[1, 2, 3].map((step) => <span key={step} className={strength(pin) >= step ? `level-${strength(pin)}` : ""} />)}</div><small>ความปลอดภัยของ PIN: {["ยังไม่กรอก", "อ่อน", "ปานกลาง", "ดี"][strength(pin)]}</small></div><label className="field"><span>ยืนยัน PIN</span><input type="password" inputMode="numeric" maxLength={6} autoComplete="new-password" placeholder="••••••" value={confirmPin} onChange={(event) => setConfirmPin(event.target.value.replace(/\D/g, "").slice(0, 6))} /></label></>}
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button className="save-button" type="button" onClick={submitForm} disabled={busy}>{busy ? <><span className="spinner" />กำลังเชื่อมต่อ...</> : mode === "setup" ? "สร้างบัญชีคู่" : mode === "join" ? "เข้าร่วมบัญชี" : "เข้าสู่ระบบ"}</button>
          <p className="welcome-note">ข้อมูลบัญชีอยู่ที่เซิร์ฟเวอร์ของแอป สมาชิกทั้งสองคนจึงใช้ข้อมูลชุดเดียวกัน</p>
        </div>
      </section>
    </main>
  );
}
