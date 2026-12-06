export interface PublicTelegramUser {
  id: string;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
  phoneMasked: string | null;
  premium: boolean;
}

export interface AuthStateResponse {
  apiConfigured: boolean;
  missingEnvKeys?: string[];
  apiIdHint: string | null;
  authenticated: boolean;
  user: PublicTelegramUser | null;
  targetChannelId: string;
  targetChannelConfigured: boolean;
  operatorAuthorized: boolean;
  passcodeConfigured: boolean;
  passcodeClaimed: boolean;
  runtime: {
    commandPrefix: string;
    maxConcurrentJobs: number;
    downloadTimeoutSeconds: number;
    autoDownloadSavedMessages: boolean;
    autoDownloadPrivate: boolean;
    autoDownloadGroups: boolean;
  };
}

export interface HealthResponse {
  status: string;
  timestamp: string;
  uptimeSeconds: number;
}

export interface ActiveJobItem {
  id: string;
  status: string;
  activeEngine: string | null;
  progressPercent: number | null;
  elapsedSeconds: number;
}

export interface StatusResponse {
  telegramUserbot: {
    configured: boolean;
    authenticated: boolean;
    user: PublicTelegramUser | null;
    targetChannelConfigured: boolean;
    targetChannelId: string | null;
  };
  concurrency: {
    maxConcurrent: number;
    activeJobsCount: number;
    pendingQueueCount: number;
  };
  activeJobs: ActiveJobItem[];
}

export interface EngineItem {
  priority: number;
  name: string;
  available: boolean;
}

export interface EnginesResponse {
  total: number;
  ready: number;
  engines: EngineItem[];
}

export interface AnalyzeUrlResponse {
  url: string;
  hostname?: string;
  isDirectM3u8: boolean;
  isDirectMpd: boolean;
  isDirectVideo: boolean;
}

export interface PhoneStartResponse {
  flowId: string;
  step: 'awaiting_code';
  isCodeViaApp: boolean;
  phoneMasked: string;
  expiresAt: number;
}

export type VerifyCodeResponse =
  | {
      flowId: string;
      step: 'awaiting_password';
      passwordHint: string;
      phoneMasked: string;
    }
  | {
      step: 'authenticated';
      operatorToken: string;
      user: PublicTelegramUser | null;
      targetChannelId: string;
    };

export interface VerifyPasswordResponse {
  step: 'authenticated';
  operatorToken: string;
  user: PublicTelegramUser | null;
  targetChannelId: string;
}

export interface QrStartResponse {
  flowId: string;
  step: 'awaiting_qr';
  qrUrl: string;
  qrExpiresAt: number;
  expiresAt: number;
}

export type QrStatusResponse =
  | { step: 'awaiting_qr'; qrUrl?: string; qrExpiresAt?: number; expiresAt?: number }
  | { step: 'awaiting_password'; passwordHint: string }
  | { step: 'authenticated'; operatorToken?: string; user: PublicTelegramUser | null; targetChannelId: string }
  | { step: 'expired'; message: string }
  | { step: 'error'; message: string };

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(
  url: string,
  options: { method?: string; body?: unknown; token?: string | null } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }

  const res = await fetch(url, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      data?.error || data?.message || `Permintaan gagal (HTTP ${res.status}).`,
      res.status,
      data?.code
    );
  }
  return data as T;
}

export const api = {
  getAuthState: (token?: string | null) =>
    request<AuthStateResponse>('/api/auth/state', { token }),
  getHealth: () => request<HealthResponse>('/health'),
  getStatus: () => request<StatusResponse>('/status'),
  getEngines: () => request<EnginesResponse>('/api/engines'),
  analyzeUrl: (url: string) =>
    request<AnalyzeUrlResponse>('/api/analyze-url', {
      method: 'POST',
      body: { url },
    }),
  startPhoneLogin: (phoneNumber: string, forceSMS = false) =>
    request<PhoneStartResponse>('/api/auth/login/start', {
      method: 'POST',
      body: { phoneNumber, forceSMS },
    }),
  resendPhoneCode: (flowId: string, forceSMS = false) =>
    request<PhoneStartResponse>('/api/auth/login/resend', {
      method: 'POST',
      body: { flowId, forceSMS },
    }),
  verifyPhoneCode: (flowId: string, code: string) =>
    request<VerifyCodeResponse>('/api/auth/login/verify-code', {
      method: 'POST',
      body: { flowId, code },
    }),
  verifyTwoFactorPassword: (flowId: string, password: string) =>
    request<VerifyPasswordResponse>('/api/auth/login/verify-password', {
      method: 'POST',
      body: { flowId, password },
    }),
  startQrLogin: () =>
    request<QrStartResponse>('/api/auth/login/qr/start', {
      method: 'POST',
    }),
  getQrStatus: (flowId: string) =>
    request<QrStatusResponse>(`/api/auth/login/qr/status/${encodeURIComponent(flowId)}`),
  cancelLoginFlow: (flowId: string) =>
    request<{ ok: boolean }>('/api/auth/login/cancel', {
      method: 'POST',
      body: { flowId },
    }),
  unlockOperator: (passcode: string) =>
    request<{ ok: boolean; operatorToken: string; mode: 'env' | 'claimed' | 'verified' }>(
      '/api/auth/operator/unlock',
      {
        method: 'POST',
        body: { passcode },
      }
    ),
  saveTargetChannel: (targetChannelId: string, token: string) =>
    request<{ ok: boolean; targetChannelId: string }>('/api/auth/channel', {
      method: 'POST',
      body: { targetChannelId },
      token,
    }),
  reconnectTelegram: (token: string) =>
    request<{ ok: boolean; authenticated: boolean; user: PublicTelegramUser | null }>(
      '/api/auth/reconnect',
      {
        method: 'POST',
        token,
      }
    ),
  logoutTelegram: (token: string, revokeOnTelegram = false) =>
    request<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
      body: { revokeOnTelegram },
      token,
    }),
};
