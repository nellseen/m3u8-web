import { Api, TelegramClient } from 'telegram';
import { StringSession } from 'telegram/sessions/index.js';
import { config, isConfigured } from '../config.ts';
import { logger, registerSensitiveValue } from '../logger.ts';

export interface PublicTelegramUser {
  id: string;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
  phoneMasked: string | null;
  premium: boolean;
}

let clientInstance: TelegramClient | null = null;
let currentMe: any = null;

export function maskPhoneNumber(raw?: string | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/[^\d+]/g, '');
  if (digits.length <= 4) return '••••';
  const normalized = digits.startsWith('+') ? digits : `+${digits}`;
  const prefix = normalized.slice(0, Math.min(4, normalized.length - 3));
  const suffix = normalized.slice(-3);
  return `${prefix} •••• ${suffix}`;
}

export function serializeTelegramUser(me: any): PublicTelegramUser | null {
  if (!me) return null;
  return {
    id: String(me.id ?? ''),
    username: me.username ? String(me.username) : null,
    firstName: me.firstName ? String(me.firstName) : null,
    lastName: me.lastName ? String(me.lastName) : null,
    phoneMasked: maskPhoneNumber(me.phone ? String(me.phone) : null),
    premium: Boolean(me.premium),
  };
}

export async function initTelegramClient(): Promise<TelegramClient | null> {
  if (clientInstance && currentMe) {
    return clientInstance;
  }

  if (!isConfigured()) {
    logger.warn('TELEGRAM_API_ID or TELEGRAM_API_HASH is not set in environment! Userbot cannot connect to Telegram.');
    return null;
  }

  if (!config.session) {
    logger.info('No TELEGRAM_SESSION found yet. Waiting for operator sign-in at /login.');
    return null;
  }

  const stringSession = new StringSession(config.session);
  const candidate = new TelegramClient(stringSession, config.apiId, config.apiHash, {
    connectionRetries: 5,
    autoReconnect: true,
  });

  try {
    logger.info('Connecting to Telegram network...');
    await candidate.connect();

    const isAuthorized = await candidate.isUserAuthorized();
    if (!isAuthorized) {
      logger.warn('================================================================');
      logger.warn(' Telegram Userbot is NOT authenticated yet!');
      logger.warn(' Please sign in via /login or run "npm run login" in terminal.');
      logger.warn('================================================================');
      await candidate.disconnect().catch(() => {});
      return null;
    }

    const me = await candidate.getMe();
    return attachAuthenticatedClient(candidate, me);
  } catch (err: any) {
    logger.error('Failed to connect Telegram Userbot:', err?.message || err);
    await candidate.disconnect().catch(() => {});
    return null;
  }
}

export async function attachAuthenticatedClient(
  newClient: TelegramClient,
  me?: any
): Promise<TelegramClient> {
  if (clientInstance && clientInstance !== newClient) {
    try {
      await clientInstance.disconnect();
    } catch {
      // Ignore cleanup errors on superseded client
    }
  }

  const resolvedMe = me || (await newClient.getMe());
  clientInstance = newClient;
  currentMe = resolvedMe;

  const sessionStr = newClient.session.save() as unknown as string;
  if (sessionStr) {
    registerSensitiveValue(sessionStr);
    config.session = sessionStr;
  }

  const displayName = [resolvedMe.firstName, resolvedMe.lastName].filter(Boolean).join(' ') || 'User';
  const username = resolvedMe.username ? `@${resolvedMe.username}` : `ID:${resolvedMe.id}`;
  logger.info(`✅ Successfully authenticated as Telegram User: ${displayName} (${username})`);

  return clientInstance;
}

export async function disconnectTelegramClient(performTelegramLogout = false): Promise<void> {
  const existing = clientInstance;
  clientInstance = null;
  currentMe = null;
  config.session = '';

  if (!existing) return;

  try {
    if (performTelegramLogout && existing.connected) {
      await existing.invoke(new Api.auth.LogOut()).catch(() => {});
    }
  } finally {
    await existing.disconnect().catch(() => {});
  }
}

export function getClient(): TelegramClient | null {
  return clientInstance;
}

export function getCurrentUser(): any {
  return currentMe;
}

export function getPublicCurrentUser(): PublicTelegramUser | null {
  return serializeTelegramUser(currentMe);
}
