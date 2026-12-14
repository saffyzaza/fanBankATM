import { connection } from "next/server";
import { getSession, safeContext, sameOrigin, tokenHash, sessionToken, updateStore } from "@/lib/server/store";
import { applyOperation, type WalletOperation } from "@/lib/wallet";

export async function GET(request: Request) {
  await connection();
  try {
    const session = await getSession(request);
    if (!session) return Response.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    return Response.json({ data: session.couple.data, context: safeContext(session.couple, session.member) }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "อ่านข้อมูลไม่สำเร็จ" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: "คำขอไม่ถูกต้อง" }, { status: 403 });
  try {
    const raw = await request.text();
    if (raw.length > 8_000_000) return Response.json({ error: "ข้อมูลมีขนาดใหญ่เกินไป" }, { status: 413 });
    const body = JSON.parse(raw) as { operation?: WalletOperation };
    if (!body.operation || typeof body.operation !== "object") return Response.json({ error: "คำสั่งไม่ถูกต้อง" }, { status: 400 });
    const result = await updateStore((store) => {
      const hash = tokenHash(sessionToken(request));
      const couple = store.couples.find((item) => (item.sessions[hash]?.expiresAt ?? 0) > Date.now());
      if (!couple) throw new Error("กรุณาเข้าสู่ระบบอีกครั้ง");
      const member = couple.sessions[hash].member;
      const operation = body.operation!;
      if (operation.type === "restore" && member !== "me") throw new Error("เจ้าของบัญชีเท่านั้นที่กู้คืนข้อมูลได้");
      if (operation.type === "upsertEntry") {
        const old = couple.data.entries.find((item) => item.id === operation.value.id);
        operation.value = { ...operation.value, createdBy: old?.createdBy ?? member, createdAt: old?.createdAt ?? new Date().toISOString(), updatedBy: member, updatedAt: new Date().toISOString() };
      }
      if (operation.type === "payBill") {
        operation.entry = { ...operation.entry, createdBy: member, createdAt: new Date().toISOString(), updatedBy: member, updatedAt: new Date().toISOString() };
      }
      couple.data = applyOperation(couple.data, operation);
      return { data: couple.data, context: safeContext(couple, member) };
    });
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "บันทึกไม่สำเร็จ";
    return Response.json({ error: message }, { status: message.includes("เข้าสู่ระบบ") ? 401 : 400 });
  }
}
