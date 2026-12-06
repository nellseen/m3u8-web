import crypto from 'crypto';
import { Api, TelegramClient } from 'telegram';
import { StringSession } from 'telegram/sessions/index.js';
import { computeCheck } from 'telegram/Password.js';
import { config, isConfigured } from '../config.ts';
import { logger } from '../logger.ts';
import {
  attachAuthenticatedClient,
  disconnectTelegramClient,
  getPublicCurrentUser,
  maskPhoneNumber,
  PublicTelegramUser,
  serializeTelegramUser,
} from './client.ts';

export type LoginFlowStep =
  | 'idle'
  | 'awaiting_code'
  | 'awaiting_qr'
  | 'awaiting_password'
  | 'authenticated'
  | 'expired'
  | 'error';

interface PendingPhoneFlow {
  kind: 'phone';
  flowId: string;
  client: TelegramClient;
  phoneNumber: string;
  phoneMasked: string;
  phoneCodeHash: string;
  isCodeViaApp: boolean;
  step: 'awaiting_code' | 'awaiting_password';
  passwordHint?: string;
  createdAt: number;
  expiresAt: number;
}

interface PendingQrFlow {
  kind: 'qr';
  flowId: string;
  client: TelegramClient;
  step: 'awaiting_qr' | 'awaiting_password' | 'authenticated' | 'expired' | 'error';
  qrUrl?: string;
  qrExpiresAt?: number;
  passwordHint?: string;
  pendingPasswordResolve?: (pw: string) => void;
  pendingPasswordReject?: (err: Error) => void;
  errorMessage?: string;
  user?: PublicTelegramUser | null;
  pendingOperatorToken?: string;
  cancelled?: boolean;
  createdAt: number;
  expiresAt: number;
}

interface OperatorSession {
  token: string;
  createdAt: number;
  expiresAt: number;
  authSource: 'telegram_login' | 'passcode_unlock';
}

interface PasscodeHashRecord {
  salt: string;
  hash: string;
}

type OnAuthenticatedHook = (client: TelegramClient) => void;

const PHONE_FLOW_TTL_MS = 5 * 60 * 1000;
const QR_FLOW_TTL_MS = 3 * 60 * 1000;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

const pendingFlows = new Map<string, PendingPhoneFlow | PendingQrFlow>();
const operatorSessions = new Map<string, OperatorSession>();
const rateLimitBuckets = new Map<string, number[]>();

let claimedPasscodeRecord: PasscodeHashRecord | null = null;
let onAuthenticatedHook: OnAuthenticatedHook | null = null;

// Periodic background cleanup for expired pending MTProto clients and sessions
const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [id, flow] of pendingFlows.entries()) {
    if (now > flow.expiresAt) {
      pendingFlows.delete(id);
      if (flow.kind === 'qr') {
        flow.cancelled = true;
        flow.pendingPasswordReject?.(new Error('AUTH_USER_CANCEL'));
      }
      if (flow.kind === 'phone' || flow.step !== 'authenticated') {
        flow.client.disconnect().catch(() => {});
      }
    }
  }
  for (const [token, sess] of operatorSessions.entries()) {
    if (now > sess.expiresAt) {
      operatorSessions.delete(token);
    }
  }
  for (const [key, timestamps] of rateLimitBuckets.entries()) {
    const recent = timestamps.filter(ts => now - ts < 15 * 60 * 1000);
    if (recent.length === 0) {
      rateLimitBuckets.delete(key);
    } else {
      rateLimitBuckets.set(key, recent);
    }
  }
}, 30_000);
cleanupTimer.unref();

export function setOnAuthenticatedHook(hook: OnAuthenticatedHook): void {
  onAuthenticatedHook = hook;
}

export function checkRateLimit(bucketKey: string, maxRequests: number, windowMs: number): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const existing = rateLimitBuckets.get(bucketKey) || [];
  const withinWindow = existing.filter(ts => now - ts < windowMs);
  if (withinWindow.length >= maxRequests) {
    const oldest = withinWindow[0];
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    rateLimitBuckets.set(bucketKey, withinWindow);
    return { allowed: false, retryAfterSec };
  }
  withinWindow.push(now);
  rateLimitBuckets.set(bucketKey, withinWindow);
  return { allowed: true, retryAfterSec: 0 };
}

function createOperatorSession(authSource: OperatorSession['authSource']): string {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  operatorSessions.set(token, {
    token,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
    authSource,
  });
  return token;
}

export function verifyOperatorToken(authHeader?: string): OperatorSession | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token || token.length < 24 || token.length > 128) return null;
  const session = operatorSessions.get(token);
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    operatorSessions.delete(token);
    return null;
  }
  return session;
}

export function revokeOperatorToken(authHeader?: string): void {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return;
  const token = authHeader.slice(7).trim();
  if (token) operatorSessions.delete(token);
}

function hashPasscode(passcode: string, saltHex?: string): PasscodeHashRecord {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return { salt, hash: derived };
}

function constantTimeCompareHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function isEnvPasscodeConfigured(): boolean {
  return Boolean((process.env.DASHBOARD_PASSCODE || '').trim());
}

export function isPasscodeClaimed(): boolean {
  return claimedPasscodeRecord !== null;
}

export function unlockWithPasscode(passcode: string): { ok: true; operatorToken: string; mode: 'env' | 'claimed' | 'verified' } | { ok: false; error: string; status: number } {
  const trimmed = passcode.trim();
  const envPasscode = (process.env.DASHBOARD_PASSCODE || '').trim();

  if (envPasscode) {
    const salt = crypto.randomBytes(16).toString('hex');
    const a = hashPasscode(trimmed, salt).hash;
    const b = hashPasscode(envPasscode, salt).hash;
    if (!constantTimeCompareHex(a, b)) {
      return { ok: false, error: 'Passcode operator tidak valid.', status: 401 };
    }
    return { ok: true, operatorToken: createOperatorSession('passcode_unlock'), mode: 'env' };
  }

  // First-run atomic passcode claim when DASHBOARD_PASSCODE is unset
  if (!claimedPasscodeRecord) {
    if (trimmed.length < 8) {
      return { ok: false, error: 'Passcode awal wajib minimal 8 karakter.', status: 400 };
    }
    claimedPasscodeRecord = hashPasscode(trimmed);
    return { ok: true, operatorToken: createOperatorSession('passcode_unlock'), mode: 'claimed' };
  }

  const candidate = hashPasscode(trimmed, claimedPasscodeRecord.salt).hash;
  if (!constantTimeCompareHex(candidate, claimedPasscodeRecord.hash)) {
    return { ok: false, error: 'Passcode operator tidak sesuai.', status: 401 };
  }
  return { ok: true, operatorToken: createOperatorSession('passcode_unlock'), mode: 'verified' };
}

export function mapTelegramError(err: any): { code: string; message: string; status: number } {
  const raw = String(err?.errorMessage || err?.message || err || 'UNKNOWN_ERROR');

  if (raw.includes('SESSION_PASSWORD_NEEDED')) {
    return { code: 'SESSION_PASSWORD_NEEDED', message: 'Akun ini mengaktifkan verifikasi 2 langkah (2FA). Masukkan kata sandi cloud Anda.', status: 200 };
  }
  if (raw.includes('PHONE_NUMBER_INVALID')) {
    return { code: 'PHONE_NUMBER_INVALID', message: 'Format nomor telepon Telegram tidak valid. Gunakan kode negara (cth: +62812...).', status: 400 };
  }
  if (raw.includes('PHONE_NUMBER_BANNED')) {
    return { code: 'PHONE_NUMBER_BANNED', message: 'Nomor Telegram ini sedang dibatasi oleh sistem Telegram.', status: 403 };
  }
  if (raw.includes('PHONE_NUMBER_UNOCCUPIED')) {
    return { code: 'PHONE_NUMBER_UNOCCUPIED', message: 'Nomor ini belum terdaftar di Telegram. Daftarkan akun melalui aplikasi Telegram terlebih dahulu.', status: 400 };
  }
  if (raw.includes('PHONE_CODE_INVALID')) {
    return { code: 'PHONE_CODE_INVALID', message: 'Kode verifikasi salah. Periksa kembali pesan resmi dari Telegram.', status: 400 };
  }
  if (raw.includes('PHONE_CODE_EXPIRED')) {
    return { code: 'PHONE_CODE_EXPIRED', message: 'Kode verifikasi sudah kedaluwarsa. Klik kirim ulang kode.', status: 400 };
  }
  if (raw.includes('PHONE_CODE_EMPTY')) {
    return { code: 'PHONE_CODE_EMPTY', message: 'Kode verifikasi tidak boleh kosong.', status: 400 };
  }
  if (raw.includes('PASSWORD_HASH_INVALID')) {
    return { code: 'PASSWORD_HASH_INVALID', message: 'Kata sandi 2FA tidak cocok. Silakan coba lagi.', status: 401 };
  }
  if (raw.includes('API_ID_INVALID') || raw.includes('API_ID_PUBLISHED_FLOOD')) {
    return { code: 'API_ID_INVALID', message: 'Konfigurasi TELEGRAM_API_ID / TELEGRAM_API_HASH pada server tidak valid.', status: 500 };
  }
  const floodMatch = raw.match(/FLOOD_WAIT_(\d+)/);
  if (floodMatch) {
    const seconds = parseInt(floodMatch[1], 10);
    return {
      code: 'FLOOD_WAIT',
      message: `Telegram membatasi permintaan sementara. Tunggu ${seconds} detik sebelum mencoba lagi.`,
      status: 429,
    };
  }
  if (raw.includes('AUTH_TOKEN_EXPIRED')) {
    return { code: 'AUTH_TOKEN_EXPIRED', message: 'Token QR sudah kedaluwarsa. Muat ulang kode QR baru.', status: 400 };
  }
  if (raw.includes('TIMEOUT') || raw.includes('ECONNREFUSED') || raw.includes('ENOTFOUND')) {
    return { code: 'NETWORK_ERROR', message: 'Gagal terhubung ke server MTProto Telegram. Periksa koneksi jaringan server.', status: 502 };
  }

  return {
    code: 'TELEGRAM_AUTH_ERROR',
    message: `Autentikasi Telegram gagal (${raw.replace(/[^A-Z0-9_ :.-]/gi, '').slice(0, 80)}).`,
    status: 400,
  };
}

export function getMaskedApiId(): string | null {
  if (!config.apiId || config.apiId <= 0) return null;
  const s = String(config.apiId);
  if (s.length <= 4) return '••••';
  return `${s.slice(0, 2)}••••${s.slice(-2)}`;
}

export function getAuthStateSnapshot(authHeader?: string) {
  const configured = isConfigured();
  const user = getPublicCurrentUser();
  const operatorSession = verifyOperatorToken(authHeader);
  const missingEnvKeys: string[] = [];
  if (!config.apiId || config.apiId <= 0) missingEnvKeys.push('TELEGRAM_API_ID');
  if (!config.apiHash) missingEnvKeys.push('TELEGRAM_API_HASH');

  return {
    apiConfigured: configured,
    missingEnvKeys,
    apiIdHint: getMaskedApiId(),
    authenticated: Boolean(user),
    user,
    targetChannelId: config.targetChannelId || '',
    targetChannelConfigured: Boolean(config.targetChannelId),
    operatorAuthorized: Boolean(operatorSession),
    passcodeConfigured: isEnvPasscodeConfigured(),
    passcodeClaimed: isPasscodeClaimed(),
    runtime: {
      commandPrefix: config.commandPrefix,
      maxConcurrentJobs: config.maxConcurrentJobs,
      downloadTimeoutSeconds: config.downloadTimeoutSeconds,
      autoDownloadSavedMessages: config.autoDownloadSavedMessages,
      autoDownloadPrivate: config.autoDownloadPrivate,
      autoDownloadGroups: config.autoDownloadGroups,
    },
  };
}

export async function startPhoneLogin(phoneNumber: string, forceSMS = false) {
  if (!isConfigured()) {
    const missing: string[] = [];
    if (!config.apiId || config.apiId <= 0) missing.push('TELEGRAM_API_ID');
    if (!config.apiHash) missing.push('TELEGRAM_API_HASH');
    throw Object.assign(new Error('API_NOT_CONFIGURED'), {
      httpStatus: 503,
      code: 'API_NOT_CONFIGURED',
      userMessage: `Format nomor ${maskPhoneNumber(phoneNumber)} sudah valid, tetapi server belum memiliki ${missing.join(' dan ')}. Tambahkan keduanya di Settings → Secrets lalu klik Periksa Ulang.`,
    });
  }

  const client = new TelegramClient(new StringSession(''), config.apiId, config.apiHash, {
    connectionRetries: 3,
    autoReconnect: true,
  });

  try {
    await client.connect();
    const sent = await client.sendCode(
      { apiId: config.apiId, apiHash: config.apiHash },
      phoneNumber,
      forceSMS
    );

    const flowId = crypto.randomBytes(24).toString('base64url');
    const now = Date.now();
    const expiresAt = now + PHONE_FLOW_TTL_MS;
    const phoneMasked = maskPhoneNumber(phoneNumber) || '••••';

    pendingFlows.set(flowId, {
      kind: 'phone',
      flowId,
      client,
      phoneNumber,
      phoneMasked,
      phoneCodeHash: sent.phoneCodeHash,
      isCodeViaApp: Boolean(sent.isCodeViaApp),
      step: 'awaiting_code',
      createdAt: now,
      expiresAt,
    });

    logger.info(`[Auth] Verification code dispatched to ${phoneMasked} (viaApp=${sent.isCodeViaApp})`);

    return {
      flowId,
      step: 'awaiting_code' as const,
      isCodeViaApp: Boolean(sent.isCodeViaApp),
      phoneMasked,
      expiresAt,
    };
  } catch (err: any) {
    await client.disconnect().catch(() => {});
    const mapped = mapTelegramError(err);
    throw Object.assign(new Error(mapped.code), {
      httpStatus: mapped.status,
      code: mapped.code,
      userMessage: mapped.message,
    });
  }
}

export async function resendPhoneCode(flowId: string, forceSMS = false) {
  const flow = pendingFlows.get(flowId);
  if (!flow || flow.kind !== 'phone' || Date.now() > flow.expiresAt) {
    throw Object.assign(new Error('FLOW_EXPIRED'), {
      httpStatus: 404,
      code: 'FLOW_EXPIRED',
      userMessage: 'Sesi login telah kedaluwarsa. Mulai ulang dengan memasukkan nomor telepon.',
    });
  }

  try {
    let nextHash = flow.phoneCodeHash;
    let viaApp = flow.isCodeViaApp;

    if (forceSMS) {
      const resent: any = await flow.client.invoke(
        new Api.auth.ResendCode({
          phoneNumber: flow.phoneNumber,
          phoneCodeHash: flow.phoneCodeHash,
        })
      );
      if (resent?.phoneCodeHash) nextHash = resent.phoneCodeHash;
      viaApp = resent?.type?.className === 'auth.SentCodeTypeApp';
    } else {
      const sent = await flow.client.sendCode(
        { apiId: config.apiId, apiHash: config.apiHash },
        flow.phoneNumber,
        false
      );
      nextHash = sent.phoneCodeHash;
      viaApp = Boolean(sent.isCodeViaApp);
    }

    flow.phoneCodeHash = nextHash;
    flow.isCodeViaApp = viaApp;
    flow.step = 'awaiting_code';
    flow.expiresAt = Date.now() + PHONE_FLOW_TTL_MS;

    return {
      flowId: flow.flowId,
      step: 'awaiting_code' as const,
      isCodeViaApp: flow.isCodeViaApp,
      phoneMasked: flow.phoneMasked,
      expiresAt: flow.expiresAt,
    };
  } catch (err: any) {
    const mapped = mapTelegramError(err);
    throw Object.assign(new Error(mapped.code), {
      httpStatus: mapped.status,
      code: mapped.code,
      userMessage: mapped.message,
    });
  }
}

export async function verifyPhoneCode(flowId: string, code: string) {
  const flow = pendingFlows.get(flowId);
  if (!flow || flow.kind !== 'phone' || Date.now() > flow.expiresAt) {
    throw Object.assign(new Error('FLOW_EXPIRED'), {
      httpStatus: 404,
      code: 'FLOW_EXPIRED',
      userMessage: 'Sesi login sudah kedaluwarsa. Mulai ulang dari langkah nomor HP.',
    });
  }

  if (flow.step !== 'awaiting_code') {
    return {
      flowId: flow.flowId,
      step: 'awaiting_password' as const,
      passwordHint: flow.passwordHint || '',
      phoneMasked: flow.phoneMasked,
    };
  }

  try {
    await flow.client.invoke(
      new Api.auth.SignIn({
        phoneNumber: flow.phoneNumber,
        phoneCodeHash: flow.phoneCodeHash,
        phoneCode: code.replace(/\s+/g, ''),
      })
    );

    const me = await flow.client.getMe();
    await attachAuthenticatedClient(flow.client, me);
    onAuthenticatedHook?.(flow.client);
    pendingFlows.delete(flowId);

    const operatorToken = createOperatorSession('telegram_login');
    return {
      step: 'authenticated' as const,
      operatorToken,
      user: serializeTelegramUser(me),
      targetChannelId: config.targetChannelId || '',
    };
  } catch (err: any) {
    const raw = String(err?.errorMessage || err?.message || '');
    if (raw.includes('SESSION_PASSWORD_NEEDED')) {
      let passwordHint = '';
      try {
        const pwdInfo = await flow.client.invoke(new Api.account.GetPassword());
        passwordHint = pwdInfo.hint || '';
      } catch {
        // Optional hint retrieval
      }
      flow.step = 'awaiting_password';
      flow.passwordHint = passwordHint;
      flow.expiresAt = Date.now() + PHONE_FLOW_TTL_MS;

      return {
        flowId: flow.flowId,
        step: 'awaiting_password' as const,
        passwordHint,
        phoneMasked: flow.phoneMasked,
      };
    }

    const mapped = mapTelegramError(err);
    throw Object.assign(new Error(mapped.code), {
      httpStatus: mapped.status,
      code: mapped.code,
      userMessage: mapped.message,
    });
  }
}

export async function verifyTwoFactorPassword(flowId: string, password: string) {
  const flow = pendingFlows.get(flowId);
  if (!flow || Date.now() > flow.expiresAt) {
    throw Object.assign(new Error('FLOW_EXPIRED'), {
      httpStatus: 404,
      code: 'FLOW_EXPIRED',
      userMessage: 'Sesi verifikasi 2FA telah kedaluwarsa. Mulai ulang proses login.',
    });
  }

  if (flow.step !== 'awaiting_password') {
    throw Object.assign(new Error('INVALID_STEP'), {
      httpStatus: 400,
      code: 'INVALID_STEP',
      userMessage: 'Sesi ini tidak sedang menunggu kata sandi 2FA.',
    });
  }

  if (flow.kind === 'qr') {
    if (!flow.pendingPasswordResolve) {
      throw Object.assign(new Error('INVALID_STEP'), {
        httpStatus: 400,
        code: 'INVALID_STEP',
        userMessage: 'Handler 2FA untuk sesi QR sudah tidak aktif.',
      });
    }
    const resolve = flow.pendingPasswordResolve;
    flow.pendingPasswordResolve = undefined;
    flow.pendingPasswordReject = undefined;
    resolve(password);

    // Wait briefly for GramJS QR background flow to resolve or fail 2FA
    const waitUntil = Date.now() + 8000;
    const getStep = (): PendingQrFlow['step'] => flow.step;
    while (Date.now() < waitUntil) {
      const currentStep = getStep();
      if (currentStep === 'authenticated') {
        const token = flow.pendingOperatorToken;
        flow.pendingOperatorToken = undefined;
        pendingFlows.delete(flowId);
        return {
          step: 'authenticated' as const,
          operatorToken: token!,
          user: flow.user ?? getPublicCurrentUser(),
          targetChannelId: config.targetChannelId || '',
        };
      }
      if (currentStep === 'error') {
        const msg = flow.errorMessage || 'Kata sandi 2FA tidak cocok.';
        throw Object.assign(new Error('PASSWORD_HASH_INVALID'), {
          httpStatus: 401,
          code: 'PASSWORD_HASH_INVALID',
          userMessage: msg,
        });
      }
      if (flow.pendingPasswordResolve) {
        throw Object.assign(new Error('PASSWORD_HASH_INVALID'), {
          httpStatus: 401,
          code: 'PASSWORD_HASH_INVALID',
          userMessage: flow.errorMessage || 'Kata sandi 2FA tidak cocok. Silakan coba lagi.',
        });
      }
      await new Promise(r => setTimeout(r, 150));
    }

    throw Object.assign(new Error('TIMEOUT'), {
      httpStatus: 504,
      code: 'TIMEOUT',
      userMessage: 'Verifikasi 2FA membutuhkan waktu terlalu lama. Coba periksa status kembali.',
    });
  }

  // Direct phone flow 2FA check using official GramJS SRP computeCheck
  try {
    const passwordSrp = await flow.client.invoke(new Api.account.GetPassword());
    const passwordCheck = await computeCheck(passwordSrp, password);
    await flow.client.invoke(
      new Api.auth.CheckPassword({
        password: passwordCheck,
      })
    );

    const me = await flow.client.getMe();
    await attachAuthenticatedClient(flow.client, me);
    onAuthenticatedHook?.(flow.client);
    pendingFlows.delete(flowId);

    const operatorToken = createOperatorSession('telegram_login');
    return {
      step: 'authenticated' as const,
      operatorToken,
      user: serializeTelegramUser(me),
      targetChannelId: config.targetChannelId || '',
    };
  } catch (err: any) {
    const mapped = mapTelegramError(err);
    throw Object.assign(new Error(mapped.code), {
      httpStatus: mapped.status,
      code: mapped.code,
      userMessage: mapped.message,
    });
  }
}

export async function startQrLogin() {
  if (!isConfigured()) {
    throw Object.assign(new Error('API_NOT_CONFIGURED'), {
      httpStatus: 503,
      code: 'API_NOT_CONFIGURED',
      userMessage: 'TELEGRAM_API_ID dan TELEGRAM_API_HASH belum disetel di environment server (.env / Settings → Secrets).',
    });
  }

  const client = new TelegramClient(new StringSession(''), config.apiId, config.apiHash, {
    connectionRetries: 3,
    autoReconnect: true,
  });

  await client.connect();

  const flowId = crypto.randomBytes(24).toString('base64url');
  const now = Date.now();
  const flow: PendingQrFlow = {
    kind: 'qr',
    flowId,
    client,
    step: 'awaiting_qr',
    createdAt: now,
    expiresAt: now + QR_FLOW_TTL_MS,
  };
  pendingFlows.set(flowId, flow);

  let resolveFirstQr: (() => void) | null = null;
  let rejectFirstQr: ((err: any) => void) | null = null;
  const firstQrReady = new Promise<void>((res, rej) => {
    resolveFirstQr = res;
    rejectFirstQr = rej;
  });

  // Launch GramJS QR auth loop in background
  client
    .signInUserWithQrCode(
      { apiId: config.apiId, apiHash: config.apiHash },
      {
        qrCode: async ({ token, expires }) => {
          if (flow.cancelled) {
            throw new Error('AUTH_USER_CANCEL');
          }
          flow.qrUrl = `tg://login?token=${token.toString('base64url')}`;
          flow.qrExpiresAt = expires * 1000;
          flow.step = 'awaiting_qr';
          if (resolveFirstQr) {
            resolveFirstQr();
            resolveFirstQr = null;
            rejectFirstQr = null;
          }
        },
        password: async (hint?: string) => {
          if (flow.cancelled) {
            throw new Error('AUTH_USER_CANCEL');
          }
          flow.step = 'awaiting_password';
          flow.passwordHint = hint || '';
          return new Promise<string>((resolve, reject) => {
            flow.pendingPasswordResolve = resolve;
            flow.pendingPasswordReject = reject;
          });
        },
        onError: async (err: Error) => {
          if (flow.cancelled || err?.message === 'AUTH_USER_CANCEL') {
            return true;
          }
          const mapped = mapTelegramError(err);
          flow.errorMessage = mapped.message;
          if (rejectFirstQr) {
            rejectFirstQr(err);
            rejectFirstQr = null;
            resolveFirstQr = null;
            return true;
          }
          // Allow retry on wrong 2FA password
          if (mapped.code === 'PASSWORD_HASH_INVALID') {
            return false;
          }
          flow.step = 'error';
          return true;
        },
      }
    )
    .then(async (userObj) => {
      if (flow.cancelled) {
        await client.disconnect().catch(() => {});
        return;
      }
      const me = userObj || (await client.getMe());
      await attachAuthenticatedClient(client, me);
      onAuthenticatedHook?.(client);
      flow.user = serializeTelegramUser(me);
      flow.pendingOperatorToken = createOperatorSession('telegram_login');
      flow.step = 'authenticated';
      flow.expiresAt = Date.now() + 60_000; // Keep briefly so poll picks up token once
    })
    .catch(async (err) => {
      if (rejectFirstQr) {
        rejectFirstQr(err);
        rejectFirstQr = null;
        resolveFirstQr = null;
      }
      if (!flow.cancelled && flow.step !== 'authenticated') {
        const mapped = mapTelegramError(err);
        flow.step = 'error';
        flow.errorMessage = mapped.message;
      }
      if (flow.step !== 'authenticated') {
        await client.disconnect().catch(() => {});
      }
    });

  try {
    await Promise.race([
      firstQrReady,
      new Promise<never>((_, rej) =>
        setTimeout(() => rej(new Error('TIMEOUT')), 12_000)
      ),
    ]);

    return {
      flowId: flow.flowId,
      step: 'awaiting_qr' as const,
      qrUrl: flow.qrUrl!,
      qrExpiresAt: flow.qrExpiresAt || Date.now() + 30_000,
      expiresAt: flow.expiresAt,
    };
  } catch (err: any) {
    flow.cancelled = true;
    pendingFlows.delete(flowId);
    await client.disconnect().catch(() => {});
    const mapped = mapTelegramError(err);
    throw Object.assign(new Error(mapped.code), {
      httpStatus: mapped.status,
      code: mapped.code,
      userMessage: mapped.message,
    });
  }
}

export function getQrLoginStatus(flowId: string) {
  const flow = pendingFlows.get(flowId);
  if (!flow || flow.kind !== 'qr') {
    return { step: 'expired' as const, message: 'Sesi QR sudah kedaluwarsa.' };
  }
  if (Date.now() > flow.expiresAt && flow.step !== 'authenticated') {
    flow.cancelled = true;
    pendingFlows.delete(flowId);
    flow.client.disconnect().catch(() => {});
    return { step: 'expired' as const, message: 'Sesi QR sudah kedaluwarsa.' };
  }
  if (flow.step === 'authenticated') {
    const token = flow.pendingOperatorToken;
    flow.pendingOperatorToken = undefined;
    pendingFlows.delete(flowId);
    return {
      step: 'authenticated' as const,
      operatorToken: token,
      user: flow.user ?? getPublicCurrentUser(),
      targetChannelId: config.targetChannelId || '',
    };
  }
  if (flow.step === 'awaiting_password') {
    return {
      step: 'awaiting_password' as const,
      passwordHint: flow.passwordHint || '',
    };
  }
  if (flow.step === 'error') {
    const message = flow.errorMessage || 'Gagal memverifikasi QR Telegram.';
    pendingFlows.delete(flowId);
    return { step: 'error' as const, message };
  }
  return {
    step: 'awaiting_qr' as const,
    qrUrl: flow.qrUrl,
    qrExpiresAt: flow.qrExpiresAt,
    expiresAt: flow.expiresAt,
  };
}

export async function cancelLoginFlow(flowId: string): Promise<void> {
  const flow = pendingFlows.get(flowId);
  if (!flow) return;
  pendingFlows.delete(flowId);
  if (flow.kind === 'qr') {
    flow.cancelled = true;
    flow.pendingPasswordReject?.(new Error('AUTH_USER_CANCEL'));
  }
  await flow.client.disconnect().catch(() => {});
}

export function updateTargetChannelInMemory(channelId: string): string {
  const clean = channelId.trim();
  config.targetChannelId = clean;
  process.env.TARGET_CHANNEL_ID = clean;
  logger.info(`[Auth] Updated active TARGET_CHANNEL_ID to ${clean}`);
  return clean;
}

export async function logoutTelegramSession(authHeader?: string, revokeOnTelegram = true): Promise<void> {
  await disconnectTelegramClient(revokeOnTelegram);
  revokeOperatorToken(authHeader);
  operatorSessions.clear();
  logger.info('[Auth] Telegram userbot session disconnected.');
}
