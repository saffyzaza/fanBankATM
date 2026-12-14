import { connection } from "next/server";
import { addSession, attachSessionCookie, clearSessionCookie, getSession, hashPin, randomCode, safeContext, sameOrigin, sessionToken, tokenHash, updateStore, verifyPin, type CoupleRecord, type Store } from "@/lib/server/store";
import { cents, type Entry, type Member, type WalletData } from "@/lib/wallet";

class ApiError extends Error { constructor(message: string, public status = 400) { super(message); } }
const validPin = (value: unknown): value is string => typeof value === "string" && /^\d{6}$/.test(value);
const validName = (value: unknown): value is string => typeof value === "string" && value.trim().length >= 1 && value.trim().length <= 40;

function findCouple(store: Store, code: string) { return store.couples.find((couple) => couple.code === code); }
function authInStore(store: Store, request: Request) {
  const hash = tokenHash(sessionToken(request));
  const couple = store.couples.find((item) => (item.sessions[hash]?.expiresAt ?? 0) > Date.now());
  if (!couple) throw new ApiError("กรุณาเข้าสู่ระบบอีกครั้ง", 401);
  return { couple, hash, member: couple.sessions[hash].member };
}

function legacyData(value: unknown): WalletData {
  const wallets = [
    { id: "wallet_me", name: "กระเป๋าของผม", owner: "me" as const, openingCents: 0 },
    { id: "wallet_partner", name: "กระเป๋าของแฟน", owner: "partner" as const, openingCents: 0 },
    { id: "wallet_shared", name: "กองกลาง", owner: "shared" as const, openingCents: 0 },
  ];
  const entries: Entry[] = [];
  if (Array.isArray(value)) for (const item of value.slice(0, 10000)) {
    if (!item || typeof item !== "object") continue;
    const old = item as Record<string, unknown>;
    if ((old.type !== "income" && old.type !== "expense") || typeof old.amount !== "number" || !Number.isFinite(old.amount) || old.amount <= 0 || typeof old.title !== "string" || !old.title.trim()) continue;
    const owner = old.person === "partner" ? "partner" : old.person === "shared" ? "shared" : "me";
    const amountCents = cents(old.amount);
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0) continue;
    const timestamp = typeof old.timestamp === "string" && !Number.isNaN(Date.parse(old.timestamp)) ? new Date(old.timestamp).toISOString() : new Date().toISOString();
    const candidateId = typeof old.id === "string" && old.id.trim().length > 0 && old.id.length <= 100 ? old.id : `legacy_${entries.length}`;
    entries.push({
      id: entries.some((entry) => entry.id === candidateId) ? `legacy_${entries.length}_${randomCode(3)}` : candidateId,
      kind: old.type,
      title: old.title.trim().slice(0, 100),
      category: typeof old.category === "string" && old.category.trim() ? old.category.trim().slice(0, 60) : "อื่น ๆ",
      amountCents,
      walletId: `wallet_${owner}`,
      date: timestamp.slice(0, 10),
      shareMeCents: old.type === "expense" ? (owner === "partner" ? 0 : amountCents) : undefined,
      sharePartnerCents: old.type === "expense" ? (owner === "partner" ? amountCents : 0) : undefined,
      createdBy: "me",
      createdAt: timestamp,
    });
  }
  return { wallets, entries, bills: [], budgets: [], goals: [], revision: 0 };
}

export async function GET(request: Request) {
  await connection();
  try {
    const session = await getSession(request);
    if (!session) return Response.json({ authenticated: false });
    return Response.json({ authenticated: true, context: safeContext(session.couple, session.member) });
  } catch {
    return Response.json({ error: "อ่านข้อมูลบัญชีไม่สำเร็จ" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: "คำขอไม่ถูกต้อง" }, { status: 403 });
  try {
    const raw = await request.text();
    if (raw.length > 2_000_000) throw new ApiError("ข้อมูลมีขนาดใหญ่เกินไป", 413);
    const body = JSON.parse(raw) as Record<string, unknown>;
    const action = body.action;

    if (action === "setup") {
      if (!validName(body.name) || !validPin(body.pin)) throw new ApiError("กรอกชื่อและ PIN 6 หลักให้ครบ");
      const pin = await hashPin(body.pin as string);
      const name = (body.name as string).trim();
      const result = await updateStore((store) => {
        let code = randomCode(5);
        while (findCouple(store, code)) code = randomCode(5);
        const couple: CoupleRecord = {
          id: randomCode(12), code, inviteCode: randomCode(8),
          members: { me: { name, ...pin, failedAttempts: 0, lockedUntil: 0 } },
          data: legacyData(body.legacyTransactions), sessions: {},
        };
        store.couples.push(couple);
        const token = addSession(couple, "me");
        return { token, context: safeContext(couple, "me") };
      });
      return attachSessionCookie(Response.json({ authenticated: true, context: result.context }), result.token, request);
    }

    if (action === "join") {
      if (!validName(body.name) || !validPin(body.pin) || typeof body.inviteCode !== "string") throw new ApiError("กรอกข้อมูลเข้าร่วมให้ครบ");
      const pin = await hashPin(body.pin as string);
      const name = (body.name as string).trim();
      const inviteCode = (body.inviteCode as string).trim().toUpperCase();
      const result = await updateStore((store) => {
        const couple = store.couples.find((item) => item.inviteCode === inviteCode && item.inviteCode !== "");
        if (!couple || couple.members.partner) throw new ApiError("รหัสเชิญไม่ถูกต้องหรือถูกใช้แล้ว");
        couple.members.partner = { name, ...pin, failedAttempts: 0, lockedUntil: 0 };
        couple.inviteCode = "";
        const token = addSession(couple, "partner");
        return { token, context: safeContext(couple, "partner") };
      });
      return attachSessionCookie(Response.json({ authenticated: true, context: result.context }), result.token, request);
    }

    if (action === "login") {
      if (typeof body.coupleCode !== "string" || (body.member !== "me" && body.member !== "partner") || !validPin(body.pin)) throw new ApiError("รหัสคู่หรือ PIN ไม่ถูกต้อง");
      const code = body.coupleCode.trim().toUpperCase();
      const member = body.member as Member;
      const result = await updateStore(async (store) => {
        const couple = findCouple(store, code);
        const account = couple?.members[member];
        if (!couple || !account) throw new ApiError("รหัสคู่หรือ PIN ไม่ถูกต้อง", 401);
        if (account.lockedUntil > Date.now()) throw new ApiError("ลองใหม่อีกครั้งใน 5 นาที", 429);
        if (!(await verifyPin(body.pin as string, account))) {
          account.failedAttempts += 1;
          if (account.failedAttempts >= 5) { account.lockedUntil = Date.now() + 5 * 60_000; account.failedAttempts = 0; }
          return { error: "รหัสคู่หรือ PIN ไม่ถูกต้อง", status: 401 };
        }
        account.failedAttempts = 0;
        account.lockedUntil = 0;
        const token = addSession(couple, member);
        return { token, context: safeContext(couple, member) };
      });
      if ("error" in result) return Response.json({ error: result.error }, { status: result.status });
      return attachSessionCookie(Response.json({ authenticated: true, context: result.context }), result.token, request);
    }

    if (action === "logout" || action === "logoutAll") {
      await updateStore((store) => {
        const { couple, hash, member } = authInStore(store, request);
        if (action === "logoutAll") {
          for (const [key, session] of Object.entries(couple.sessions)) {
            if (session.member === member) delete couple.sessions[key];
          }
        } else {
          delete couple.sessions[hash];
        }
      });
      return clearSessionCookie(Response.json({ authenticated: false }));
    }

    if (action === "changePin") {
      if (!validPin(body.currentPin) || !validPin(body.newPin)) throw new ApiError("กรอก PIN 6 หลักให้ครบ");
      await updateStore(async (store) => {
        const { couple, member, hash } = authInStore(store, request);
        const account = couple.members[member]!;
        if (!(await verifyPin(body.currentPin as string, account))) throw new ApiError("PIN เดิมไม่ถูกต้อง", 401);
        const pin = await hashPin(body.newPin as string);
        account.salt = pin.salt;
        account.hash = pin.hash;
        account.failedAttempts = 0;
        account.lockedUntil = 0;
        for (const [key, session] of Object.entries(couple.sessions)) {
          if (key !== hash && session.member === member) delete couple.sessions[key];
        }
      });
      return Response.json({ ok: true });
    }

    throw new ApiError("คำสั่งไม่ถูกต้อง");
  } catch (error) {
    if (error instanceof ApiError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: "เซิร์ฟเวอร์บันทึกข้อมูลไม่สำเร็จ" }, { status: 500 });
  }
}
