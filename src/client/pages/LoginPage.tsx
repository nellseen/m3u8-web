import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AnimatePresence, motion } from 'framer-motion';
import { OTPInput, type SlotProps } from 'input-otp';
import QRCode from 'qrcode';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  Phone,
  QrCode,
  Radio,
  RefreshCw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError, PublicTelegramUser } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { cn, formatCountdown, getInitials } from '../lib/utils';

type AuthTab = 'phone' | 'qr';
type WizardStep = 'phone' | 'otp' | 'password' | 'channel';

const COUNTRY_CODES = [
  { code: '+62', label: 'ID +62' },
  { code: '+60', label: 'MY +60' },
  { code: '+65', label: 'SG +65' },
  { code: '+1', label: 'US +1' },
  { code: '+44', label: 'UK +44' },
  { code: '+81', label: 'JP +81' },
  { code: '+82', label: 'KR +82' },
  { code: '+61', label: 'AU +61' },
  { code: '+49', label: 'DE +49' },
  { code: '', label: 'Manual' },
];

const phoneSchema = z.object({
  localNumber: z
    .string()
    .trim()
    .min(6, 'Masukkan nomor telepon Telegram yang valid.')
    .max(20, 'Nomor telepon terlalu panjang.'),
  forceSMS: z.boolean(),
});

const passwordSchema = z.object({
  password: z.string().min(1, 'Kata sandi 2FA wajib diisi.').max(256),
});

const channelSchema = z.object({
  targetChannelId: z
    .string()
    .trim()
    .refine(
      (v) => /^(@[a-zA-Z][a-zA-Z0-9_]{3,31}|-100\d{5,20}|-\d{5,20})$/.test(v),
      'Gunakan format @namachannel atau ID numerik -100xxxxxxxxxx.'
    ),
});

function OtpSlot(props: SlotProps) {
  return (
    <div
      className={cn(
        'relative flex h-13 w-11 sm:h-14 sm:w-12 items-center justify-center rounded-lg border bg-[#10131A] font-mono text-xl font-semibold tabular-nums text-[#F4F6FA] transition-all duration-150',
        props.isActive
          ? 'border-sky-500 ring-2 ring-sky-500/25'
          : props.char
            ? 'border-white/20'
            : 'border-white/10'
      )}
    >
      {props.char ?? (
        <span className="text-slate-700" aria-hidden="true">
          –
        </span>
      )}
      {props.hasFakeCaret && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-5 w-0.5 bg-sky-400 animate-pulse" />
        </div>
      )}
    </div>
  );
}

export function LoginPage() {
  const {
    authState,
    engines,
    health,
    loading,
    operatorToken,
    setOperatorToken,
    refreshAll,
    openUnlockModal,
  } = useAuth();
  const navigate = useNavigate();

  const [imgFailed, setImgFailed] = useState(false);
  const [authTab, setAuthTab] = useState<AuthTab>('phone');
  const [step, setStep] = useState<WizardStep>('phone');
  const [countryCode, setCountryCode] = useState('+62');

  // Pending phone flow state
  const [flowId, setFlowId] = useState<string | null>(null);
  const [phoneMasked, setPhoneMasked] = useState<string>('');
  const [isCodeViaApp, setIsCodeViaApp] = useState<boolean>(true);
  const [flowExpiresAt, setFlowExpiresAt] = useState<number>(0);
  const [resendCooldown, setResendCooldown] = useState<number>(0);
  const [otpValue, setOtpValue] = useState<string>('');
  const [otpLength, setOtpLength] = useState<number>(5);
  const [otpBusy, setOtpBusy] = useState<boolean>(false);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [resendBusy, setResendBusy] = useState<boolean>(false);

  // 2FA password state
  const [passwordHint, setPasswordHint] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [serverError, setServerError] = useState<string | null>(null);

  // Authenticated post-login user (for Step 4 channel setup)
  const [signedInUser, setSignedInUser] = useState<PublicTelegramUser | null>(null);

  // QR flow state
  const [qrFlowId, setQrFlowId] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrExpiresAt, setQrExpiresAt] = useState<number>(0);
  const [qrLoading, setQrLoading] = useState<boolean>(false);
  const [qrError, setQrError] = useState<string | null>(null);
  const [recheckingApi, setRecheckingApi] = useState<boolean>(false);

  // Countdown tick
  const [, setTick] = useState(0);
  const activeFlowIdRef = useRef<string | null>(null);

  useEffect(() => {
    activeFlowIdRef.current = flowId || qrFlowId;
  }, [flowId, qrFlowId]);

  // Cancel any orphaned pending login on unmount
  useEffect(() => {
    return () => {
      if (activeFlowIdRef.current) {
        api.cancelLoginFlow(activeFlowIdRef.current).catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    const t = setInterval(() => {
      setTick((n) => n + 1);
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, []);

  const phoneForm = useForm<z.infer<typeof phoneSchema>>({
    resolver: zodResolver(phoneSchema),
    defaultValues: { localNumber: '', forceSMS: false },
  });

  const passwordForm = useForm<z.infer<typeof passwordSchema>>({
    resolver: zodResolver(passwordSchema),
    defaultValues: { password: '' },
  });

  const channelForm = useForm<z.infer<typeof channelSchema>>({
    resolver: zodResolver(channelSchema),
    defaultValues: { targetChannelId: authState?.targetChannelId || '' },
  });

  useEffect(() => {
    if (authState?.targetChannelId && !channelForm.getValues('targetChannelId')) {
      channelForm.setValue('targetChannelId', authState.targetChannelId);
    }
  }, [authState?.targetChannelId, channelForm]);

  const cancelCurrentFlows = useCallback(async () => {
    if (flowId) {
      await api.cancelLoginFlow(flowId).catch(() => {});
      setFlowId(null);
    }
    if (qrFlowId) {
      await api.cancelLoginFlow(qrFlowId).catch(() => {});
      setQrFlowId(null);
    }
    setQrDataUrl(null);
    setQrError(null);
    setOtpValue('');
    setOtpError(null);
    setServerError(null);
    setPasswordHint('');
  }, [flowId, qrFlowId]);

  const buildE164Phone = (raw: string): string => {
    const cleaned = raw.replace(/[\s()-]/g, '');
    if (!cleaned) return '';
    if (cleaned.startsWith('+')) return cleaned;
    if (!countryCode) return `+${cleaned}`;
    const ccDigits = countryCode.slice(1);
    if (cleaned.startsWith(ccDigits) && cleaned.length >= ccDigits.length + 7) {
      return `+${cleaned}`;
    }
    const stripped = cleaned.replace(/^0+/, '');
    return `${countryCode}${stripped}`;
  };

  const watchedLocalNumber = phoneForm.watch('localNumber') || '';
  const previewE164 = buildE164Phone(watchedLocalNumber);
  const isPreviewPhoneValid = /^\+[1-9]\d{6,15}$/.test(previewE164);

  const handleRecheckCredentials = async () => {
    setRecheckingApi(true);
    try {
      await refreshAll();
      const latest = await api.getAuthState(operatorToken);
      if (latest.apiConfigured) {
        setServerError(null);
        setQrError(null);
        toast.success('Kredensial Telegram API terdeteksi dan siap digunakan.');
      } else {
        const missing = latest.missingEnvKeys?.join(' & ') || 'TELEGRAM_API_ID & TELEGRAM_API_HASH';
        toast.info(`Masih menunggu ${missing} di server environment.`);
      }
    } catch {
      toast.error('Gagal memeriksa status server.');
    } finally {
      setRecheckingApi(false);
    }
  };

  const handlePhoneSubmit = async (values: z.infer<typeof phoneSchema>) => {
    setServerError(null);
    const e164 = buildE164Phone(values.localNumber);
    if (!/^\+[1-9]\d{6,15}$/.test(e164)) {
      phoneForm.setError('localNumber', {
        message: 'Format nomor internasional tidak valid (cth: 81234567890 atau +6281234567890).',
      });
      return;
    }

    try {
      await cancelCurrentFlows();
      const res = await api.startPhoneLogin(e164, values.forceSMS);
      setFlowId(res.flowId);
      setPhoneMasked(res.phoneMasked);
      setIsCodeViaApp(res.isCodeViaApp);
      setFlowExpiresAt(res.expiresAt);
      setResendCooldown(30);
      setOtpValue('');
      setOtpError(null);
      setStep('otp');
      toast.success(
        res.isCodeViaApp
          ? 'Kode verifikasi dikirim ke aplikasi Telegram Anda.'
          : 'Kode verifikasi dikirim melalui SMS.'
      );
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal mengirim kode verifikasi.';
      setServerError(msg);
      toast.error(msg);
    }
  };

  const handleVerifyOtp = useCallback(
    async (codeToVerify?: string) => {
      const code = (codeToVerify ?? otpValue).replace(/\s+/g, '');
      if (!flowId) {
        setOtpError('Sesi login tidak ditemukan. Mulai ulang dari nomor HP.');
        return;
      }
      if (!/^\d{4,8}$/.test(code)) {
        setOtpError('Masukkan kode verifikasi berupa angka.');
        return;
      }

      setOtpBusy(true);
      setOtpError(null);
      setServerError(null);

      try {
        const res = await api.verifyPhoneCode(flowId, code);
        if (res.step === 'awaiting_password') {
          setPasswordHint(res.passwordHint || '');
          setStep('password');
          passwordForm.reset();
          toast.info('Verifikasi 2 langkah (2FA) diperlukan untuk akun ini.');
          return;
        }

        setOperatorToken(res.operatorToken);
        setSignedInUser(res.user);
        setFlowId(null);
        channelForm.setValue('targetChannelId', res.targetChannelId || '');
        await refreshAll();
        toast.success('Berhasil masuk ke akun Telegram.');
        setStep('channel');
      } catch (err) {
        const msg = err instanceof ApiError ? err.message : 'Kode verifikasi tidak valid.';
        setOtpError(msg);
      } finally {
        setOtpBusy(false);
      }
    },
    [channelForm, flowId, otpValue, passwordForm, refreshAll, setOperatorToken]
  );

  const handleResendCode = async (forceSMS = false) => {
    if (!flowId || resendBusy || resendCooldown > 0) return;
    setResendBusy(true);
    setOtpError(null);
    try {
      const res = await api.resendPhoneCode(flowId, forceSMS);
      setIsCodeViaApp(res.isCodeViaApp);
      setFlowExpiresAt(res.expiresAt);
      setResendCooldown(45);
      setOtpValue('');
      toast.success(forceSMS ? 'Kode baru dikirim via SMS.' : 'Kode baru dikirim ke Telegram.');
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal mengirim ulang kode.';
      setOtpError(msg);
    } finally {
      setResendBusy(false);
    }
  };

  const handlePasswordSubmit = async (values: z.infer<typeof passwordSchema>) => {
    const activeId = flowId || qrFlowId;
    if (!activeId) {
      setServerError('Sesi verifikasi 2FA telah kedaluwarsa. Mulai ulang proses masuk.');
      return;
    }
    setServerError(null);
    try {
      const res = await api.verifyTwoFactorPassword(activeId, values.password);
      setOperatorToken(res.operatorToken);
      setSignedInUser(res.user);
      setFlowId(null);
      setQrFlowId(null);
      channelForm.setValue('targetChannelId', res.targetChannelId || '');
      passwordForm.reset();
      await refreshAll();
      toast.success('Autentikasi 2FA berhasil. Userbot aktif.');
      setStep('channel');
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Kata sandi 2FA tidak valid.';
      passwordForm.setError('password', { message: msg });
    }
  };

  const handleSaveChannel = async (values: z.infer<typeof channelSchema>) => {
    if (!operatorToken) {
      openUnlockModal(async (tok) => {
        try {
          await api.saveTargetChannel(values.targetChannelId, tok);
          await refreshAll();
          toast.success(`Target channel disimpan: ${values.targetChannelId}`);
          navigate('/dashboard');
        } catch (err) {
          toast.error(err instanceof ApiError ? err.message : 'Gagal menyimpan target channel.');
        }
      });
      return;
    }
    try {
      await api.saveTargetChannel(values.targetChannelId, operatorToken);
      await refreshAll();
      toast.success(`Target channel disimpan: ${values.targetChannelId}`);
      navigate('/dashboard');
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal menyimpan target channel.';
      channelForm.setError('targetChannelId', { message: msg });
    }
  };

  // Start QR Login
  const handleStartQr = useCallback(async () => {
    setQrLoading(true);
    setQrError(null);
    setQrDataUrl(null);
    if (qrFlowId) {
      await api.cancelLoginFlow(qrFlowId).catch(() => {});
      setQrFlowId(null);
    }
    try {
      const res = await api.startQrLogin();
      setQrFlowId(res.flowId);
      setQrExpiresAt(res.qrExpiresAt);
      const dataUrl = await QRCode.toDataURL(res.qrUrl, {
        width: 240,
        margin: 2,
        color: { dark: '#090B0F', light: '#FFFFFF' },
        errorCorrectionLevel: 'M',
      });
      setQrDataUrl(dataUrl);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal membuat kode QR Telegram.';
      setQrError(msg);
      toast.error(msg);
    } finally {
      setQrLoading(false);
    }
  }, [qrFlowId]);

  // Poll QR status while waiting
  useEffect(() => {
    if (authTab !== 'qr' || !qrFlowId || step !== 'phone') return;

    let cancelled = false;
    const poll = async () => {
      try {
        const res = await api.getQrStatus(qrFlowId);
        if (cancelled) return;

        if (res.step === 'awaiting_qr' && res.qrUrl) {
          if (res.qrExpiresAt) setQrExpiresAt(res.qrExpiresAt);
          const nextDataUrl = await QRCode.toDataURL(res.qrUrl, {
            width: 240,
            margin: 2,
            color: { dark: '#090B0F', light: '#FFFFFF' },
            errorCorrectionLevel: 'M',
          });
          if (!cancelled) setQrDataUrl(nextDataUrl);
        } else if (res.step === 'awaiting_password') {
          setPasswordHint(res.passwordHint || '');
          setStep('password');
          passwordForm.reset();
          toast.info('QR terverifikasi. Masukkan kata sandi 2FA Anda.');
        } else if (res.step === 'authenticated') {
          if (res.operatorToken) setOperatorToken(res.operatorToken);
          setSignedInUser(res.user);
          setQrFlowId(null);
          channelForm.setValue('targetChannelId', res.targetChannelId || '');
          await refreshAll();
          toast.success('Berhasil masuk melalui kode QR Telegram.');
          setStep('channel');
        } else if (res.step === 'expired' || res.step === 'error') {
          setQrError(res.message);
          setQrFlowId(null);
          setQrDataUrl(null);
        }
      } catch {
        // Ignore transient poll errors
      }
    };

    const interval = setInterval(poll, 1600);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [authTab, channelForm, passwordForm, qrFlowId, refreshAll, setOperatorToken, step]);

  const handleTabSwitch = async (next: AuthTab) => {
    if (next === authTab) return;
    await cancelCurrentFlows();
    setAuthTab(next);
    setStep('phone');
    if (next === 'qr' && authState?.apiConfigured) {
      // Trigger QR generation automatically when user selects QR tab
      setTimeout(() => {
        void handleStartQr();
      }, 0);
    }
  };

  const handleDisconnectActive = () => {
    const doLogout = async (tok: string) => {
      try {
        await api.logoutTelegram(tok, false);
        setOperatorToken(null);
        setSignedInUser(null);
        setStep('phone');
        await refreshAll();
        toast.success('Sesi Telegram userbot diputus.');
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Gagal memutus sesi.');
      }
    };

    if (!operatorToken) {
      openUnlockModal((tok) => {
        void doLogout(tok);
      });
      return;
    }
    void doLogout(operatorToken);
  };

  const activeUser = signedInUser || authState?.user;
  const alreadySignedIn = Boolean(authState?.authenticated && authState?.user) && step !== 'channel';
  const apiReady = Boolean(authState?.apiConfigured);

  const stepIndex =
    alreadySignedIn || step === 'channel'
      ? 4
      : step === 'password'
        ? 3
        : step === 'otp'
          ? 2
          : 1;

  const progressSteps = [
    { num: '01', title: 'Identitas Telegram', detail: 'Nomor HP internasional atau Scan QR' },
    { num: '02', title: 'Verifikasi OTP', detail: 'Kode resmi dari aplikasi Telegram / SMS' },
    { num: '03', title: 'Sandi Cloud 2FA', detail: 'Otomatis aktif bila proteksi 2FA menyala' },
    { num: '04', title: 'Target Channel', detail: 'Tujuan pengiriman video otomatis' },
  ];

  return (
    <div className="min-h-screen w-full bg-[#090B0F] text-[#F4F6FA] lg:grid lg:grid-cols-12 lg:items-stretch">
      {/* Left Architectural Panel */}
      <section className="relative flex flex-col justify-between overflow-hidden border-b border-white/[0.08] bg-[#0D1017] p-5 sm:p-10 lg:col-span-5 lg:min-h-screen lg:border-b-0 lg:border-r lg:p-12">
        {!imgFailed ? (
          <img
            src="/assets/images/login_signal_architecture_1796577592477.jpg"
            alt="Arsitektur optik server TeleStream HLS Fallback Engine"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 h-full w-full object-cover object-center opacity-70"
          />
        ) : (
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[radial-gradient(circle_at_25%_20%,rgba(14,165,233,0.18),transparent_55%),linear-gradient(180deg,#0F131D_0%,#090B0F_100%)]"
          />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#090B0F] via-[#090B0F]/72 to-[#090B0F]/40"
        />

        {/* Top Wordmark */}
        <div className="relative z-10 flex items-center justify-between">
          <Link
            to="/login"
            className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            TeleStream
          </Link>
          <span className="font-mono text-xs text-slate-300/85 tabular-nums">
            {health?.status === 'healthy' ? 'Server aktif' : 'Menghubungkan'}
          </span>
        </div>

        {/* Bottom Editorial Copy & Real Step Guide */}
        <div className="relative z-10 mt-6 space-y-5 lg:mt-0 lg:space-y-8">
          <div className="max-w-md space-y-2 lg:space-y-3">
            <h1 className="font-display text-2xl font-semibold tracking-tight text-white sm:text-4xl lg:text-[2.35rem] lg:leading-[1.12]">
              Autentikasi Akun Telegram Userbot
            </h1>
            <p className="text-xs leading-relaxed text-slate-300 sm:text-[15px]">
              Hubungkan sesi GramJS MTProto untuk mengaktifkan ekstraksi HLS/M3U8 multi-lapis, remux FFmpeg, dan pengiriman otomatis ke channel tujuan.
            </p>
          </div>

          <ol className="hidden space-y-3 border-t border-white/12 pt-6 lg:block">
            {progressSteps.map((item, idx) => {
              const currentNum = idx + 1;
              const isDone = currentNum < stepIndex || (alreadySignedIn && currentNum <= 3);
              const isCurrent = currentNum === stepIndex && !alreadySignedIn;
              return (
                <li
                  key={item.num}
                  className={cn(
                    'flex items-baseline gap-4 text-sm transition-colors',
                    isCurrent
                      ? 'text-white'
                      : isDone
                        ? 'text-sky-300/90'
                        : 'text-slate-400/80'
                  )}
                >
                  <span className="font-mono text-xs tabular-nums shrink-0 w-6">
                    {item.num}.
                  </span>
                  <div className="min-w-0">
                    <span className="font-medium">{item.title}</span>
                    <span className="mx-2 text-white/25" aria-hidden="true">·</span>
                    <span className="text-xs text-slate-400">{item.detail}</span>
                  </div>
                </li>
              );
            })}
          </ol>

          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-400">
            <span>GramJS MTProto</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {engines ? `${engines.ready}/${engines.total} engine siap` : '7 lapis fallback'}
            </span>
            <span aria-hidden="true">·</span>
            <span>Remux maks. 480p</span>
          </div>
        </div>
      </section>

      {/* Right Authentication Workspace */}
      <section className="flex min-h-[calc(100vh-300px)] flex-col justify-between bg-[#090B0F] lg:col-span-7 lg:min-h-screen">
        {/* Clean Top Navigation */}
        <header className="flex h-16 items-center justify-between gap-6 border-b border-white/[0.08] px-6 sm:px-10">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span>Rute</span>
            <span aria-hidden="true">/</span>
            <span className="font-mono text-slate-200">/login</span>
          </div>
          <nav className="flex items-center gap-6 text-sm font-medium text-slate-400" aria-label="Tautan cepat">
            <Link
              to="/dashboard"
              className="transition-colors hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              Dashboard
            </Link>
            <Link
              to="/engines"
              className="hidden sm:inline transition-colors hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              Engine
            </Link>
            <Link
              to="/inspector"
              className="transition-colors hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              Inspektor URL
            </Link>
          </nav>
        </header>

        {/* Centered Auth Form Area */}
        <div className="mx-auto flex w-full max-w-[480px] flex-1 flex-col justify-center px-6 py-10 sm:px-8">
          {/* Server API Credential Status Strip (Read-Only — No API Key Input in UI) */}
          {!loading && authState && (
            <div
              className={cn(
                'mb-7 rounded-xl border px-4 py-3.5 text-xs',
                apiReady
                  ? 'border-white/[0.08] bg-[#10131A] text-slate-300'
                  : 'border-amber-500/30 bg-amber-500/[0.06] text-amber-100'
              )}
            >
              <div className="flex items-start gap-3">
                {apiReady ? (
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-medium">
                    <span>
                      {apiReady
                        ? 'Kredensial Telegram API siap di server'
                        : 'Kredensial Telegram API belum disetel'}
                    </span>
                    {apiReady && authState.apiIdHint && (
                      <>
                        <span className="text-slate-600" aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-slate-400">
                          ID {authState.apiIdHint}
                        </span>
                      </>
                    )}
                  </div>
                  {!apiReady && (
                    <div className="space-y-2.5">
                      <p className="leading-relaxed text-amber-200/80">
                        Belum ditemukan:{' '}
                        <code className="font-mono text-amber-100">
                          {(authState.missingEnvKeys && authState.missingEnvKeys.length > 0
                            ? authState.missingEnvKeys
                            : ['TELEGRAM_API_ID', 'TELEGRAM_API_HASH']
                          ).join(', ')}
                        </code>
                        . Dapatkan dari{' '}
                        <span className="font-mono text-amber-100">my.telegram.org</span> lalu
                        tambahkan di <strong>Settings → Secrets</strong> (atau file{' '}
                        <code className="font-mono">.env</code> server).
                      </p>
                      <button
                        type="button"
                        onClick={() => void handleRecheckCredentials()}
                        disabled={recheckingApi}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-amber-400/30 bg-amber-400/10 px-3 text-xs font-medium text-amber-100 transition-colors hover:bg-amber-400/20 disabled:opacity-60 whitespace-nowrap"
                      >
                        <RefreshCw className={cn('h-3 w-3', recheckingApi && 'animate-spin')} />
                        <span>Periksa Ulang Kredensial Server</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {loading ? (
            <div className="space-y-4 py-8" aria-busy="true">
              <div className="h-7 w-48 rounded-md bg-white/[0.06]" />
              <div className="h-4 w-72 rounded-md bg-white/[0.04]" />
              <div className="mt-6 h-12 w-full rounded-lg bg-white/[0.05]" />
              <div className="h-11 w-full rounded-lg bg-white/[0.05]" />
            </div>
          ) : alreadySignedIn && activeUser ? (
            <motion.div
              key="already-signed-in"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="space-y-6"
            >
              <div>
                <p className="text-xs font-medium text-emerald-400">Sesi Telegram Aktif</p>
                <h2 className="mt-1 font-display text-2xl font-semibold tracking-tight text-white">
                  Userbot Sudah Terhubung
                </h2>
                <p className="mt-1.5 text-sm text-slate-400">
                  Event listener pesan aktif dan siap memproses tautan video HLS/M3U8.
                </p>
              </div>

              <div className="rounded-xl border border-white/[0.08] bg-[#10131A] divide-y divide-white/[0.07]">
                <div className="flex items-center gap-4 p-5">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 font-display text-sm font-semibold text-sky-300">
                    {getInitials(activeUser.firstName, activeUser.lastName, activeUser.username)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-base font-semibold text-white">
                      {[activeUser.firstName, activeUser.lastName].filter(Boolean).join(' ') ||
                        'Pengguna Telegram'}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 font-mono text-xs text-slate-400">
                      <span>{activeUser.username ? `@${activeUser.username}` : `ID ${activeUser.id}`}</span>
                      {activeUser.phoneMasked && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{activeUser.phoneMasked}</span>
                        </>
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-between px-5 py-3.5 text-xs">
                  <span className="text-slate-400">Target Channel</span>
                  <span className="font-mono text-slate-200">
                    {authState?.targetChannelId || 'Belum dikonfigurasi'}
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row">
                <button
                  type="button"
                  onClick={() => navigate('/dashboard')}
                  className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-sky-500 px-5 text-sm font-semibold text-[#04131E] transition-colors hover:bg-sky-400 whitespace-nowrap shrink-0"
                >
                  <span>Buka Dashboard</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/settings')}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-white/10 px-4 text-sm font-medium text-slate-200 transition-colors hover:bg-white/[0.04] whitespace-nowrap shrink-0"
                >
                  <Radio className="h-4 w-4" />
                  <span>Atur Channel</span>
                </button>
              </div>

              <div className="border-t border-white/[0.07] pt-4">
                <button
                  type="button"
                  onClick={handleDisconnectActive}
                  className="inline-flex items-center gap-2 text-xs font-medium text-rose-400 transition-colors hover:text-rose-300"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Putus sesi &amp; masuk dengan akun lain</span>
                </button>
              </div>
            </motion.div>
          ) : (
            <AnimatePresence mode="wait">
              {/* STEP 1: PHONE OR QR */}
              {step === 'phone' && (
                <motion.div
                  key="step-phone-or-qr"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-6"
                >
                  <div>
                    <h2 className="font-display text-2xl font-semibold tracking-tight text-white">
                      Masuk dengan Telegram
                    </h2>
                    <p className="mt-1.5 text-sm text-slate-400">
                      Pilih metode autentikasi yang sama dengan alur CLI{' '}
                      <code className="font-mono text-xs text-slate-300">npm run login</code>.
                    </p>
                  </div>

                  {/* Interactive Segmented Switcher */}
                  <div
                    className="grid grid-cols-2 gap-1 rounded-lg border border-white/[0.08] bg-[#10131A] p-1"
                    role="tablist"
                    aria-label="Metode masuk Telegram"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={authTab === 'phone'}
                      onClick={() => void handleTabSwitch('phone')}
                      className={cn(
                        'inline-flex h-9 items-center justify-center gap-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0',
                        authTab === 'phone'
                          ? 'bg-[#1B202C] text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      )}
                    >
                      <Phone className="h-3.5 w-3.5" />
                      <span>Nomor Telepon</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={authTab === 'qr'}
                      onClick={() => void handleTabSwitch('qr')}
                      className={cn(
                        'inline-flex h-9 items-center justify-center gap-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0',
                        authTab === 'qr'
                          ? 'bg-[#1B202C] text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      )}
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      <span>Scan QR</span>
                    </button>
                  </div>

                  {authTab === 'phone' ? (
                    <form
                      onSubmit={phoneForm.handleSubmit(handlePhoneSubmit)}
                      className="space-y-5"
                      noValidate
                    >
                      <div>
                        <label
                          htmlFor="telegram-phone"
                          className="mb-1.5 block text-xs font-medium text-slate-300"
                        >
                          Nomor Telepon Telegram
                        </label>
                        <div className="flex gap-2">
                          <select
                            aria-label="Kode negara"
                            value={countryCode}
                            onChange={(e) => setCountryCode(e.target.value)}
                            className="h-11 w-[108px] shrink-0 rounded-lg border border-white/10 bg-[#10131A] px-2.5 font-mono text-xs text-[#F4F6FA] focus:border-sky-500"
                          >
                            {COUNTRY_CODES.map((c) => (
                              <option key={c.label} value={c.code} className="bg-[#10131A]">
                                {c.label}
                              </option>
                            ))}
                          </select>
                          <input
                            id="telegram-phone"
                            type="tel"
                            inputMode="tel"
                            autoComplete="tel"
                            placeholder={countryCode ? '812 3456 7890' : '+6281234567890'}
                            {...phoneForm.register('localNumber')}
                            className="h-11 min-w-0 flex-1 rounded-lg border border-white/10 bg-[#10131A] px-3.5 font-mono text-sm tabular-nums text-[#F4F6FA] placeholder:text-slate-600 focus:border-sky-500"
                          />
                        </div>
                        {phoneForm.formState.errors.localNumber ? (
                          <p className="mt-1.5 text-xs text-rose-400">
                            {phoneForm.formState.errors.localNumber.message}
                          </p>
                        ) : watchedLocalNumber.trim().length > 0 ? (
                          <p
                            className={cn(
                              'mt-1.5 flex items-center gap-1.5 text-xs',
                              isPreviewPhoneValid ? 'text-emerald-400' : 'text-slate-400'
                            )}
                          >
                            {isPreviewPhoneValid ? (
                              <>
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                <span>
                                  Format nomor valid:{' '}
                                  <span className="font-mono tabular-nums">{previewE164}</span>
                                </span>
                              </>
                            ) : (
                              <span>
                                Lanjutkan mengetik nomor tujuan ({' '}
                                <span className="font-mono tabular-nums">{previewE164}</span> )
                              </span>
                            )}
                          </p>
                        ) : null}
                      </div>

                      <div className="space-y-1">
                        <label className="flex cursor-pointer items-center gap-2.5 text-xs text-slate-300 select-none">
                          <input
                            type="checkbox"
                            {...phoneForm.register('forceSMS')}
                            className="h-4 w-4 rounded border-white/20 bg-[#10131A] accent-sky-500"
                          />
                          <span>Minta pengiriman kode melalui SMS (opsional)</span>
                        </label>
                        <p className="pl-6 text-[11px] leading-relaxed text-slate-500">
                          Catatan: Telegram memprioritaskan OTP melalui pesan resmi di aplikasi Telegram; opsi SMS bergantung pada kebijakan Telegram untuk nomor Anda.
                        </p>
                      </div>

                      {serverError && (
                        <div
                          role="alert"
                          className="rounded-lg border border-rose-500/35 bg-rose-500/[0.08] px-3.5 py-2.5 text-xs leading-relaxed text-rose-200"
                        >
                          {serverError}
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={phoneForm.formState.isSubmitting}
                        className={cn(
                          'inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg px-5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-55 whitespace-nowrap',
                          apiReady
                            ? 'bg-sky-500 text-[#04131E] hover:bg-sky-400'
                            : 'border border-amber-400/35 bg-amber-500/15 text-amber-100 hover:bg-amber-500/25'
                        )}
                      >
                        {phoneForm.formState.isSubmitting ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            <span>Menghubungkan ke Telegram...</span>
                          </>
                        ) : (
                          <>
                            <Send className="h-4 w-4" />
                            <span>
                              {apiReady
                                ? 'Kirim Kode Verifikasi'
                                : 'Kirim Kode Verifikasi (Setel API Secret)'}
                            </span>
                          </>
                        )}
                      </button>

                      <p className="text-center text-xs text-slate-500">
                        Kode OTP resmi dikirim langsung oleh akun layanan Telegram ke perangkat Anda.
                      </p>
                    </form>
                  ) : (
                    /* QR LOGIN TAB */
                    <div className="space-y-5">
                      <div className="flex flex-col items-center justify-center rounded-xl border border-white/[0.08] bg-[#10131A] p-6">
                        {qrLoading ? (
                          <div className="flex h-[220px] w-[220px] flex-col items-center justify-center gap-3 text-slate-400">
                            <Loader2 className="h-7 w-7 animate-spin text-sky-400" />
                            <span className="text-xs">Membuat token QR MTProto...</span>
                          </div>
                        ) : qrDataUrl ? (
                          <div className="space-y-3 text-center">
                            <div className="inline-block overflow-hidden rounded-lg bg-white p-2.5">
                              <img
                                src={qrDataUrl}
                                alt="Kode QR login Telegram"
                                className="h-[200px] w-[200px] block"
                              />
                            </div>
                            <p className="font-mono text-xs tabular-nums text-slate-400">
                              Token diperbarui dalam {formatCountdown(qrExpiresAt)}
                            </p>
                          </div>
                        ) : (
                          <div className="flex h-[220px] w-full flex-col items-center justify-center gap-3 px-4 text-center">
                            <QrCode className="h-9 w-9 text-slate-600" />
                            <p className="max-w-xs text-xs leading-relaxed text-slate-400">
                              {qrError ||
                                (apiReady
                                  ? 'Klik tombol di bawah untuk menghasilkan kode QR login Telegram.'
                                  : 'Setel TELEGRAM_API_ID & TELEGRAM_API_HASH pada environment server untuk menggunakan login QR.')}
                            </p>
                          </div>
                        )}
                      </div>

                      <ol className="space-y-1.5 text-xs text-slate-400">
                        <li>1. Buka aplikasi Telegram di ponsel Anda.</li>
                        <li>2. Masuk ke <span className="text-slate-200">Pengaturan → Perangkat → Tautkan Perangkat Desktop</span>.</li>
                        <li>3. Arahkan kamera ke kode QR di atas untuk konfirmasi.</li>
                      </ol>

                      <button
                        type="button"
                        disabled={qrLoading}
                        onClick={() => void handleStartQr()}
                        className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-white/10 px-4 text-sm font-medium text-slate-200 transition-colors hover:bg-white/[0.04] disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
                      >
                        <RefreshCw className={cn('h-4 w-4', qrLoading && 'animate-spin')} />
                        <span>{qrDataUrl ? 'Muat Ulang Kode QR' : 'Buat Kode QR'}</span>
                      </button>
                    </div>
                  )}
                </motion.div>
              )}

              {/* STEP 2: OTP VERIFICATION */}
              {step === 'otp' && (
                <motion.div
                  key="step-otp"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-6"
                >
                  <button
                    type="button"
                    onClick={async () => {
                      await cancelCurrentFlows();
                      setStep('phone');
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 transition-colors hover:text-white"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Ganti nomor telepon</span>
                  </button>

                  <div>
                    <h2 className="font-display text-2xl font-semibold tracking-tight text-white">
                      Masukkan Kode Verifikasi
                    </h2>
                    <p className="mt-1.5 text-sm text-slate-400">
                      Kode dikirim ke{' '}
                      <span className="font-mono text-slate-200 tabular-nums">{phoneMasked}</span>{' '}
                      melalui {isCodeViaApp ? 'aplikasi Telegram' : 'SMS'}.
                    </p>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleVerifyOtp();
                    }}
                    className="space-y-5"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-300">Kode OTP Telegram</span>
                        <span className="font-mono tabular-nums text-slate-400">
                          Berlaku {formatCountdown(flowExpiresAt)}
                        </span>
                      </div>

                      <div className="flex justify-center py-2">
                        <OTPInput
                          maxLength={otpLength}
                          value={otpValue}
                          onChange={(val) => {
                            const digitsOnly = val.replace(/\D/g, '');
                            setOtpValue(digitsOnly);
                            if (otpError) setOtpError(null);
                          }}
                          onComplete={(val) => {
                            if (val.length === otpLength && !otpBusy) {
                              void handleVerifyOtp(val);
                            }
                          }}
                          inputMode="numeric"
                          autoFocus
                          containerClassName="flex items-center gap-2.5 sm:gap-3"
                          render={({ slots }) => (
                            <>
                              {slots.map((slot, idx) => (
                                <OtpSlot key={idx} {...slot} />
                              ))}
                            </>
                          )}
                        />
                      </div>

                      <div className="text-center">
                        <button
                          type="button"
                          onClick={() => {
                            setOtpValue('');
                            setOtpLength((l) => (l === 5 ? 6 : 5));
                          }}
                          className="text-xs text-slate-500 transition-colors hover:text-slate-300"
                        >
                          {otpLength === 5 ? 'Menerima kode 6 digit?' : 'Kembali ke kode 5 digit'}
                        </button>
                      </div>
                    </div>

                    {otpError && (
                      <div
                        role="alert"
                        className="rounded-lg border border-rose-500/30 bg-rose-500/[0.08] px-3.5 py-2.5 text-xs text-rose-200"
                      >
                        {otpError}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={otpBusy || otpValue.length < 4}
                      className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-sky-500 px-5 text-sm font-semibold text-[#04131E] transition-colors hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
                    >
                      {otpBusy ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Memverifikasi kode...</span>
                        </>
                      ) : (
                        <span>Verifikasi Kode</span>
                      )}
                    </button>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-400">
                      <button
                        type="button"
                        disabled={resendCooldown > 0 || resendBusy}
                        onClick={() => void handleResendCode(false)}
                        className="font-medium text-sky-400 transition-colors hover:text-sky-300 disabled:cursor-not-allowed disabled:text-slate-600"
                      >
                        {resendCooldown > 0
                          ? `Kirim ulang (${resendCooldown}d)`
                          : 'Kirim ulang kode'}
                      </button>
                      <button
                        type="button"
                        disabled={resendCooldown > 0 || resendBusy}
                        onClick={() => void handleResendCode(true)}
                        className="text-slate-400 transition-colors hover:text-white disabled:cursor-not-allowed disabled:text-slate-600"
                      >
                        Coba via SMS
                      </button>
                    </div>
                  </form>
                </motion.div>
              )}

              {/* STEP 3: 2FA CLOUD PASSWORD */}
              {step === 'password' && (
                <motion.div
                  key="step-password"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-6"
                >
                  <button
                    type="button"
                    onClick={async () => {
                      await cancelCurrentFlows();
                      setStep('phone');
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 transition-colors hover:text-white"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Batalkan &amp; mulai ulang</span>
                  </button>

                  <div>
                    <h2 className="font-display text-2xl font-semibold tracking-tight text-white">
                      Verifikasi 2 Langkah (2FA)
                    </h2>
                    <p className="mt-1.5 text-sm text-slate-400">
                      Akun Telegram Anda dilindungi kata sandi cloud. Verifikasi dilakukan dengan protokol SRP Telegram.
                    </p>
                  </div>

                  <form
                    onSubmit={passwordForm.handleSubmit(handlePasswordSubmit)}
                    className="space-y-5"
                  >
                    <div>
                      <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                        <label htmlFor="telegram-2fa" className="font-medium text-slate-300">
                          Kata Sandi Cloud Telegram
                        </label>
                        {passwordHint && (
                          <span className="truncate text-slate-400">
                            Petunjuk: <span className="text-slate-200">{passwordHint}</span>
                          </span>
                        )}
                      </div>
                      <div className="relative">
                        <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                        <input
                          id="telegram-2fa"
                          type={showPassword ? 'text' : 'password'}
                          autoFocus
                          autoComplete="current-password"
                          placeholder="Masukkan kata sandi 2FA"
                          {...passwordForm.register('password')}
                          className="h-11 w-full rounded-lg border border-white/10 bg-[#10131A] pl-10 pr-10 text-sm text-[#F4F6FA] placeholder:text-slate-600 focus:border-sky-500"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-slate-500 hover:text-slate-200"
                          aria-label={showPassword ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                      {passwordForm.formState.errors.password && (
                        <p className="mt-1.5 text-xs text-rose-400">
                          {passwordForm.formState.errors.password.message}
                        </p>
                      )}
                    </div>

                    {serverError && (
                      <div
                        role="alert"
                        className="rounded-lg border border-rose-500/30 bg-rose-500/[0.08] px-3.5 py-2.5 text-xs text-rose-200"
                      >
                        {serverError}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={passwordForm.formState.isSubmitting}
                      className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-sky-500 px-5 text-sm font-semibold text-[#04131E] transition-colors hover:bg-sky-400 disabled:opacity-50 whitespace-nowrap"
                    >
                      {passwordForm.formState.isSubmitting ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Memverifikasi sandi SRP...</span>
                        </>
                      ) : (
                        <span>Verifikasi &amp; Masuk</span>
                      )}
                    </button>
                  </form>
                </motion.div>
              )}

              {/* STEP 4: TARGET_CHANNEL_ID SETUP (mirrors scripts/login.ts) */}
              {step === 'channel' && (
                <motion.div
                  key="step-channel"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-6"
                >
                  <div className="flex items-start gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-4">
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                    <div className="min-w-0 text-xs">
                      <p className="font-semibold text-emerald-200">Login Telegram Berhasil</p>
                      <p className="mt-0.5 text-emerald-200/80">
                        Terhubung sebagai{' '}
                        <span className="font-medium text-white">
                          {[activeUser?.firstName, activeUser?.lastName].filter(Boolean).join(' ') ||
                            'Pengguna Telegram'}
                        </span>
                        {activeUser?.username ? ` (@${activeUser.username})` : ''}.
                      </p>
                    </div>
                  </div>

                  <div>
                    <h2 className="font-display text-2xl font-semibold tracking-tight text-white">
                      Konfigurasi Target Channel
                    </h2>
                    <p className="mt-1.5 text-sm text-slate-400">
                      Setiap video hasil ekstraksi HLS wajib dikirim ke{' '}
                      <code className="font-mono text-xs text-slate-300">TARGET_CHANNEL_ID</code>. Pastikan akun Anda sudah menjadi admin di channel tujuan.
                    </p>
                  </div>

                  <form
                    onSubmit={channelForm.handleSubmit(handleSaveChannel)}
                    className="space-y-5"
                  >
                    <div>
                      <label
                        htmlFor="target-channel-input"
                        className="mb-1.5 block text-xs font-medium text-slate-300"
                      >
                        TARGET_CHANNEL_ID
                      </label>
                      <input
                        id="target-channel-input"
                        type="text"
                        placeholder="@namachannel atau -1001234567890"
                        {...channelForm.register('targetChannelId')}
                        className="h-11 w-full rounded-lg border border-white/10 bg-[#10131A] px-3.5 font-mono text-sm text-[#F4F6FA] placeholder:font-sans placeholder:text-slate-600 focus:border-sky-500"
                      />
                      {channelForm.formState.errors.targetChannelId && (
                        <p className="mt-1.5 text-xs text-rose-400">
                          {channelForm.formState.errors.targetChannelId.message}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-col gap-2.5 sm:flex-row">
                      <button
                        type="submit"
                        disabled={channelForm.formState.isSubmitting}
                        className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-sky-500 px-5 text-sm font-semibold text-[#04131E] transition-colors hover:bg-sky-400 disabled:opacity-50 whitespace-nowrap"
                      >
                        {channelForm.formState.isSubmitting && (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        )}
                        <span>Simpan &amp; Lanjut</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate('/dashboard')}
                        className="inline-flex h-11 items-center justify-center rounded-lg border border-white/10 px-4 text-sm font-medium text-slate-300 transition-colors hover:bg-white/[0.04] hover:text-white whitespace-nowrap shrink-0"
                      >
                        Lewati
                      </button>
                    </div>
                  </form>
                </motion.div>
              )}
            </AnimatePresence>
          )}
        </div>

        {/* Quiet Footer */}
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] px-6 py-4 text-xs text-slate-500 sm:px-10">
          <span>Sesi MTProto &amp; API Hash diproses hanya di server</span>
          <span className="font-mono">/api/auth/login</span>
        </footer>
      </section>
    </div>
  );
}
