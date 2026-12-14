"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import AuthView from "./auth-view";
import WalletApp from "./wallet-app";
import { applyOperation, type AuthContext, type Member, type WalletData, type WalletOperation } from "@/lib/wallet";

type Hint = { coupleCode: string; member: Member };
type Toast = { message: string; undo?: WalletOperation };

function rememberedHint(): Hint | null {
  if (typeof window === "undefined") return null;
  try {
    const saved = JSON.parse(localStorage.getItem("cw_hint") || "null") as Hint | null;
    return saved && typeof saved.coupleCode === "string" && (saved.member === "me" || saved.member === "partner") ? saved : null;
  } catch {
    return null;
  }
}

export default function Home() {
  const [loading, setLoading] = useState(true);
  const [hint, setHint] = useState<Hint | null>(rememberedHint);
  const [context, setContext] = useState<AuthContext | null>(null);
  const [data, setData] = useState<WalletData | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const dataRef = useRef<WalletData | null>(null);
  const mutating = useRef(false);

  function notify(message: string, undo?: WalletOperation) { setToast({ message, undo }); }

  const refresh = useCallback(async () => {
    const response = await fetch("/api/state", { cache: "no-store", credentials: "same-origin" });
    if (response.status === 401) { setContext(null); setData(null); dataRef.current = null; return; }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "อ่านข้อมูลไม่สำเร็จ");
    if (mutating.current || (dataRef.current && result.data.revision < dataRef.current.revision)) return;
    dataRef.current = result.data as WalletData;
    setData(result.data as WalletData);
    setContext(result.context as AuthContext);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const response = await fetch("/api/auth", { cache: "no-store", credentials: "same-origin" });
        const result = await response.json();
        if (active && result.authenticated) {
          await fetch("/api/auth", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ action: "logout" }) });
        }
      } catch {
        if (active) notify("เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองใหม่");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [refresh]);

  useEffect(() => {
    if (!context) return;
    const timer = window.setInterval(() => {
      if (!mutating.current) refresh().catch(() => notify("ซิงก์ข้อมูลไม่สำเร็จ"));
    }, 5000);
    return () => window.clearInterval(timer);
  }, [context, refresh]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), toast.undo ? 6000 : 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  async function onAuthenticated(nextContext: AuthContext) {
    const nextHint = { coupleCode: nextContext.coupleCode, member: nextContext.member };
    try { localStorage.setItem("cw_hint", JSON.stringify(nextHint)); } catch { /* ใช้ session cookie ได้ต่อ */ }
    setHint(nextHint);
    await refresh();
  }

  async function mutate(operation: WalletOperation) {
    if (!dataRef.current || mutating.current) { notify("กำลังบันทึกรายการก่อนหน้า กรุณารอสักครู่"); return false; }
    const before = dataRef.current;
    let optimistic: WalletData;
    try { optimistic = applyOperation(before, operation); } catch (error) { notify(error instanceof Error ? error.message : "ข้อมูลไม่ถูกต้อง"); return false; }
    mutating.current = true;
    dataRef.current = optimistic;
    setData(optimistic);
    let failed = false;
    try {
      const response = await fetch("/api/state", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ operation }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "บันทึกไม่สำเร็จ");
      dataRef.current = result.data as WalletData;
      setData(result.data as WalletData);
      setContext(result.context as AuthContext);
      return true;
    } catch (error) {
      failed = true;
      dataRef.current = before;
      setData(before);
      notify(error instanceof Error ? error.message : "เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ");
      return false;
    } finally {
      mutating.current = false;
      if (failed) void refresh().catch(() => {});
    }
  }

  async function authAction(action: "logout" | "logoutAll" | "changePin", details: Record<string, unknown> = {}) {
    try {
      const response = await fetch("/api/auth", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ action, ...details }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "ทำรายการไม่สำเร็จ");
      if (action !== "changePin") { setContext(null); setData(null); dataRef.current = null; }
      return true;
    } catch (error) {
      notify(error instanceof Error ? error.message : "เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ");
      return false;
    }
  }

  if (loading) return <main className="app-loading" aria-label="กำลังเปิดบัญชีคู่เรา" />;

  return <>
    {context && data ? <WalletApp context={context} data={data} mutate={mutate} authAction={authAction} notify={notify} refresh={refresh} /> : <AuthView hint={hint} onAuthenticated={onAuthenticated} />}
    {toast && context && <div className="wallet-toast" role="status"><span>{toast.message}</span>{toast.undo && <button type="button" onClick={async () => { if (toast.undo && await mutate(toast.undo)) setToast({ message: "คืนรายการแล้ว" }); }}>เลิกทำ</button>}</div>}
  </>;
}
