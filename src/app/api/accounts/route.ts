import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { getCurrentUser } from '@/lib/auth';
import { accountProfile, createAccount, getAccount, getUserByTraderId, updateAccount, updateUserRecord } from '@/lib/db';
import type { JournalAccount } from '@/lib/types';

async function targetFor(user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>, traderId?: string) {
  if (!traderId || traderId === user.traderId) return user;
  if (user.role !== 'admin') return null;
  return getUserByTraderId(traderId);
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await req.json();
  const target = await targetFor(user, body.targetTraderId);
  if (!target) return NextResponse.json({ error: 'Desk not found or access denied' }, { status: 403 });
  const name = typeof body.accountName === 'string' ? body.accountName.trim() : '';
  const capital = Number(body.initialCapital);
  if (!name || name.length > 100 || !Number.isFinite(capital) || capital <= 0)
    return NextResponse.json({ error: 'Enter an account name and a positive starting balance.' }, { status: 400 });
  const account = await createAccount(target, name, capital, typeof body.accountNumber === 'string' ? body.accountNumber.trim() || null : null);
  return NextResponse.json({ account }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await req.json();
  const target = await targetFor(user, body.targetTraderId);
  if (!target) return NextResponse.json({ error: 'Desk not found or access denied' }, { status: 403 });
  const account = await getAccount(target.id, body.accountId);
  if (!account) return NextResponse.json({ error: 'Account not found' }, { status: 404 });
  const patch: Partial<JournalAccount> = {};
  if (body.regenerateToken) patch.apiToken = `tcm_${crypto.randomBytes(24).toString('hex')}`;
  if (body.accountName !== undefined) {
    if (typeof body.accountName !== 'string' || !body.accountName.trim() || body.accountName.trim().length > 100)
      return NextResponse.json({ error: 'Account name is required (maximum 100 characters).' }, { status: 400 });
    patch.accountName = body.accountName.trim();
  }
  if (body.accountNumber !== undefined) patch.accountNumber = typeof body.accountNumber === 'string' ? body.accountNumber.trim() || null : null;
  for (const key of ['initialCapital', 'defaultRiskPct', 'breakevenThreshold', 'dailyLossLimitPct', 'timezoneOffsetHours'] as const) {
    if (body[key] === undefined) continue;
    const value = Number(body[key]);
    if (!Number.isFinite(value) || (key !== 'timezoneOffsetHours' && (key === 'breakevenThreshold' ? value < 0 : value <= 0)))
      return NextResponse.json({ error: `Invalid ${key}` }, { status: 400 });
    patch[key] = value;
  }
  if (typeof body.currency === 'string' && body.currency.trim()) patch.currency = body.currency.trim();
  if (typeof body.name === 'string' && body.name.trim()) await updateUserRecord(target.id, { name: body.name });
  const updated = await updateAccount(target.id, account.id, patch);
  return NextResponse.json({ user: accountProfile(target, updated!) });
}
