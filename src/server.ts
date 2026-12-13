import fs from 'fs';
import path from 'path';
import express, { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { config, isConfigured } from './config.ts';
import { logger, initLogger } from './logger.ts';
import {
  initTelegramClient,
  getPublicCurrentUser,
} from './bot/client.ts';
import {
  cancelLoginFlow,
  checkRateLimit,
  getAuthStateSnapshot,
  getQrLoginStatus,
  logoutTelegramSession,
  resendPhoneCode,
  setOnAuthenticatedHook,
  startPhoneLogin,
  startQrLogin,
  unlockWithPasscode,
  updateTargetChannelInMemory,
  verifyOperatorToken,
  verifyPhoneCode,
  verifyTwoFactorPassword,
} from './bot/auth-manager.ts';
import { BotHandler } from './bot/handler.ts';
import { DownloadQueue } from './queue/download-queue.ts';
import { FallbackOrchestrator } from './engines/orchestrator.ts';
import { analyzeUrl, isValidHttpUrl } from './utils/url-extractor.ts';

const app = express();
const queue = new DownloadQueue();
const orchestrator = new FallbackOrchestrator();
const attachedClients = new WeakSet<object>();

initLogger(config.logDir);

app.disable('x-powered-by');
app.set('trust proxy', 1);

// Security headers (preserve iframe embeddability — do not set X-Frame-Options)
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

app.use(express.json({ limit: '16kb' }));

function attachBotHandlerOnce(client: any): void {
  if (!client || attachedClients.has(client)) return;
  attachedClients.add(client);
  const handler = new BotHandler(client, queue);
  handler.registerEvents();
  logger.info('Userbot event loop is active and listening for incoming messages.');
}

setOnAuthenticatedHook((client) => {
  attachBotHandlerOnce(client);
});

function getClientIpKey(req: Request, scope: string): string {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  return `${scope}:${ip}`;
}

function requireOperatorAuth(req: Request, res: Response, next: NextFunction): void {
  const session = verifyOperatorToken(req.headers.authorization);
  if (!session) {
    res.status(401).json({
      error: 'Sesi operator diperlukan. Masuk melalui akun Telegram atau verifikasi passcode operator.',
      code: 'UNAUTHORIZED',
    });
    return;
  }
  next();
}

// Validation schemas
const phoneStartSchema = z.object({
  phoneNumber: z
    .string()
    .trim()
    .transform(v => v.replace(/[\s()-]/g, ''))
    .refine(v => /^\+[1-9]\d{6,15}$/.test(v), {
      message: 'Gunakan format nomor internasional E.164 (contoh: +6281234567890).',
    }),
  forceSMS: z.boolean().optional().default(false),
});

const flowIdSchema = z.object({
  flowId: z.string().trim().min(12).max(128).regex(/^[A-Za-z0-9_-]+$/),
});

const resendSchema = flowIdSchema.extend({
  forceSMS: z.boolean().optional().default(false),
});

const verifyCodeSchema = flowIdSchema.extend({
  code: z
    .string()
    .trim()
    .transform(v => v.replace(/\s+/g, ''))
    .refine(v => /^\d{4,8}$/.test(v), {
      message: 'Kode verifikasi harus terdiri dari 4 hingga 8 digit angka.',
    }),
});

const verifyPasswordSchema = flowIdSchema.extend({
  password: z.string().min(1, 'Kata sandi 2FA wajib diisi.').max(256),
});

const unlockSchema = z.object({
  passcode: z.string().min(1, 'Passcode wajib diisi.').max(128),
});

const channelSchema = z.object({
  targetChannelId: z
    .string()
    .trim()
    .refine(
      v => /^(@[a-zA-Z][a-zA-Z0-9_]{3,31}|-100\d{5,20}|-\d{5,20})$/.test(v),
      {
        message: 'Format channel harus @namachannel (min 4 huruf) atau ID numerik -100xxxxxxxxxx.',
      }
    ),
});

const logoutSchema = z.object({
  revokeOnTelegram: z.boolean().optional().default(false),
});

const analyzeUrlSchema = z.object({
  url: z
    .string()
    .trim()
    .min(8, 'Masukkan URL HTTP/HTTPS yang valid.')
    .max(2048, 'URL terlalu panjang (maksimal 2048 karakter).')
    .refine(v => isValidHttpUrl(v), {
      message: 'Hanya protokol http:// atau https:// yang diizinkan.',
    }),
});

// Serve generated & public media images cleanly before Vite/dist assets
app.use('/assets/images', express.static(path.join(process.cwd(), 'src/assets/images')));
app.use('/assets/images', express.static(path.join(process.cwd(), 'public/assets/images')));

// ==================== System Telemetry Routes ====================

app.get('/health', (_req: Request, res: Response) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
  });
});

app.get('/status', (_req: Request, res: Response) => {
  const me = getPublicCurrentUser();
  const activeJobs = queue.getActiveJobs();
  const pendingCount = queue.getPendingQueueLength();

  res.json({
    telegramUserbot: {
      configured: isConfigured(),
      authenticated: Boolean(me),
      user: me,
      targetChannelConfigured: Boolean(config.targetChannelId),
      targetChannelId: config.targetChannelId || null,
    },
    concurrency: {
      maxConcurrent: config.maxConcurrentJobs,
      activeJobsCount: activeJobs.length,
      pendingQueueCount: pendingCount,
    },
    activeJobs: activeJobs.map(j => ({
      id: j.id,
      status: j.status,
      activeEngine: j.activeEngine || null,
      progressPercent: j.progressPercent ?? null,
      elapsedSeconds: Math.floor((Date.now() - j.startTime) / 1000),
    })),
  });
});

app.get('/api/engines', async (_req: Request, res: Response) => {
  const engines = orchestrator.getEngines();
  const engineAvailability = await Promise.all(
    engines.map(async (e, idx) => ({
      priority: e.priority ?? idx + 1,
      name: e.name,
      available: await e.isAvailable(),
    }))
  );
  res.json({
    total: engines.length,
    ready: engineAvailability.filter(e => e.available).length,
    engines: engineAvailability,
  });
});

app.post('/api/analyze-url', (req: Request, res: Response) => {
  const parsed = analyzeUrlSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'URL tidak valid.',
    });
    return;
  }
  const result = analyzeUrl(parsed.data.url);
  let hostname = '';
  try {
    hostname = new URL(parsed.data.url).hostname;
  } catch {
    hostname = '';
  }
  res.json({ ...result, hostname });
});

// ==================== Real Telegram MTProto Login Routes ====================

app.get('/api/auth/state', (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(getAuthStateSnapshot(req.headers.authorization));
});

app.post('/api/auth/login/start', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  if (getPublicCurrentUser() && !verifyOperatorToken(req.headers.authorization)) {
    res.status(409).json({
      code: 'ALREADY_AUTHENTICATED',
      error: 'Sesi Telegram sudah aktif. Putus sesi terlebih dahulu dengan akses operator sebelum masuk ulang.',
    });
    return;
  }
  const limit = checkRateLimit(getClientIpKey(req, 'login_start'), 8, 5 * 60 * 1000);
  if (!limit.allowed) {
    res.status(429).json({
      code: 'RATE_LIMITED',
      error: `Terlalu banyak percobaan pengiriman kode. Coba lagi dalam ${limit.retryAfterSec} detik.`,
    });
    return;
  }

  const parsed = phoneStartSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Nomor telepon tidak valid.',
    });
    return;
  }

  try {
    const result = await startPhoneLogin(parsed.data.phoneNumber, parsed.data.forceSMS);
    res.json(result);
  } catch (err: any) {
    res.status(err?.httpStatus || 400).json({
      code: err?.code || 'LOGIN_START_FAILED',
      error: err?.userMessage || 'Gagal mengirim kode verifikasi Telegram.',
    });
  }
});

app.post('/api/auth/login/resend', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const limit = checkRateLimit(getClientIpKey(req, 'login_resend'), 6, 5 * 60 * 1000);
  if (!limit.allowed) {
    res.status(429).json({
      code: 'RATE_LIMITED',
      error: `Tunggu ${limit.retryAfterSec} detik sebelum mengirim ulang kode.`,
    });
    return;
  }

  const parsed = resendSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Permintaan kirim ulang tidak valid.' });
    return;
  }

  try {
    const result = await resendPhoneCode(parsed.data.flowId, parsed.data.forceSMS);
    res.json(result);
  } catch (err: any) {
    res.status(err?.httpStatus || 400).json({
      code: err?.code || 'RESEND_FAILED',
      error: err?.userMessage || 'Gagal mengirim ulang kode verifikasi.',
    });
  }
});

app.post('/api/auth/login/verify-code', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const limit = checkRateLimit(getClientIpKey(req, 'verify_code'), 15, 5 * 60 * 1000);
  if (!limit.allowed) {
    res.status(429).json({
      code: 'RATE_LIMITED',
      error: `Terlalu banyak percobaan kode. Coba lagi dalam ${limit.retryAfterSec} detik.`,
    });
    return;
  }

  const parsed = verifyCodeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Kode verifikasi tidak valid.',
    });
    return;
  }

  try {
    const result = await verifyPhoneCode(parsed.data.flowId, parsed.data.code);
    res.json(result);
  } catch (err: any) {
    res.status(err?.httpStatus || 400).json({
      code: err?.code || 'VERIFY_CODE_FAILED',
      error: err?.userMessage || 'Kode verifikasi tidak valid.',
    });
  }
});

app.post('/api/auth/login/verify-password', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const limit = checkRateLimit(getClientIpKey(req, 'verify_password'), 10, 5 * 60 * 1000);
  if (!limit.allowed) {
    res.status(429).json({
      code: 'RATE_LIMITED',
      error: `Terlalu banyak percobaan kata sandi. Coba lagi dalam ${limit.retryAfterSec} detik.`,
    });
    return;
  }

  const parsed = verifyPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Kata sandi 2FA wajib diisi.',
    });
    return;
  }

  try {
    const result = await verifyTwoFactorPassword(parsed.data.flowId, parsed.data.password);
    res.json(result);
  } catch (err: any) {
    res.status(err?.httpStatus || 401).json({
      code: err?.code || 'VERIFY_PASSWORD_FAILED',
      error: err?.userMessage || 'Verifikasi kata sandi 2FA gagal.',
    });
  }
});

app.post('/api/auth/login/qr/start', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  if (getPublicCurrentUser() && !verifyOperatorToken(req.headers.authorization)) {
    res.status(409).json({
      code: 'ALREADY_AUTHENTICATED',
      error: 'Sesi Telegram sudah aktif. Putus sesi terlebih dahulu dengan akses operator sebelum membuat QR baru.',
    });
    return;
  }
  const limit = checkRateLimit(getClientIpKey(req, 'qr_start'), 10, 5 * 60 * 1000);
  if (!limit.allowed) {
    res.status(429).json({
      code: 'RATE_LIMITED',
      error: `Terlalu banyak permintaan QR baru. Coba lagi dalam ${limit.retryAfterSec} detik.`,
    });
    return;
  }

  try {
    const result = await startQrLogin();
    res.json(result);
  } catch (err: any) {
    res.status(err?.httpStatus || 400).json({
      code: err?.code || 'QR_START_FAILED',
      error: err?.userMessage || 'Gagal membuat kode QR Telegram.',
    });
  }
});

app.get('/api/auth/login/qr/status/:flowId', (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const parsed = flowIdSchema.safeParse({ flowId: req.params.flowId });
  if (!parsed.success) {
    res.status(400).json({ step: 'error', message: 'ID sesi QR tidak valid.' });
    return;
  }
  res.json(getQrLoginStatus(parsed.data.flowId));
});

app.post('/api/auth/login/cancel', async (req: Request, res: Response) => {
  const parsed = flowIdSchema.safeParse(req.body);
  if (parsed.success) {
    await cancelLoginFlow(parsed.data.flowId);
  }
  res.json({ ok: true });
});

app.post('/api/auth/operator/unlock', (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const limit = checkRateLimit(getClientIpKey(req, 'unlock'), 12, 5 * 60 * 1000);
  if (!limit.allowed) {
    res.status(429).json({
      error: `Terlalu banyak percobaan passcode. Tunggu ${limit.retryAfterSec} detik.`,
    });
    return;
  }

  const parsed = unlockSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Passcode wajib diisi.' });
    return;
  }

  const result = unlockWithPasscode(parsed.data.passcode);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }

  res.json({
    ok: true,
    operatorToken: result.operatorToken,
    mode: result.mode,
  });
});

app.post('/api/auth/channel', requireOperatorAuth, (req: Request, res: Response) => {
  const parsed = channelSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Format TARGET_CHANNEL_ID tidak valid.',
    });
    return;
  }
  const updated = updateTargetChannelInMemory(parsed.data.targetChannelId);
  res.json({ ok: true, targetChannelId: updated });
});

app.post('/api/auth/reconnect', requireOperatorAuth, async (_req: Request, res: Response) => {
  try {
    const client = await initTelegramClient();
    if (client) {
      attachBotHandlerOnce(client);
    }
    res.json({
      ok: Boolean(client),
      authenticated: Boolean(getPublicCurrentUser()),
      user: getPublicCurrentUser(),
    });
  } catch (err: any) {
    res.status(502).json({
      ok: false,
      error: err?.message || 'Gagal menyambung ulang ke Telegram.',
    });
  }
});

app.post('/api/auth/logout', requireOperatorAuth, async (req: Request, res: Response) => {
  const parsed = logoutSchema.safeParse(req.body || {});
  const revokeOnTelegram = parsed.success ? parsed.data.revokeOnTelegram : false;
  await logoutTelegramSession(req.headers.authorization, revokeOnTelegram);
  res.json({ ok: true });
});

// Express JSON error middleware
app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Format JSON tidak valid.' });
    return;
  }
  next(err);
});

let serverInstance: any = null;
let startPromise: Promise<void> | null = null;
let frontendMounted = false;

async function mountFrontend(): Promise<void> {
  if (frontendMounted) return;
  frontendMounted = true;

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.join(process.cwd(), 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Endpoint tidak ditemukan.' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    app.get('*', (_req: Request, res: Response) => {
      res.status(503).send('Frontend build not found. Run npm run build.');
    });
  }
}

export async function startServer(): Promise<void> {
  if (serverInstance) {
    return;
  }
  if (startPromise) {
    return startPromise;
  }

  startPromise = (async () => {
    await mountFrontend();

    const port = config.port || 3000;
    await new Promise<void>((resolve) => {
      serverInstance = app.listen(port, '0.0.0.0', () => {
        logger.info(`🚀 Backend server listening on http://0.0.0.0:${port}`);
        resolve();
      });
    });

    // Initialize Telegram Userbot in background if session already exists
    initTelegramClient()
      .then((client) => {
        if (client) {
          attachBotHandlerOnce(client);
        }
      })
      .catch((err) => {
        logger.error('Error starting Userbot client loop:', err);
      });
  })();

  try {
    await startPromise;
  } finally {
    startPromise = null;
  }
}

export function stopServer(): void {
  if (serverInstance) {
    serverInstance.close();
    serverInstance = null;
  }
}

if (process.env.NODE_ENV !== 'test' && !process.env.AIS_DISABLE_AUTOSTART) {
  startServer().catch((err) => {
    logger.error('Fatal server startup error:', err);
    process.exit(1);
  });
}

export default app;
