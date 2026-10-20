import { randomInt } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service.js';
import { WhatsAppService } from '../notifications/whatsapp.service.js';
import { SmsService } from '../notifications/sms.service.js';
import { SlidingLimiter } from './otp-limiter.js';
import { CLIENT_MIN_LENGTH, STAFF_MIN_LENGTH, passwordProblem } from './password-policy.js';
import { canonicalPhone, phoneVariants } from './phone.js';
import type { RequestOtpDto } from './dto/request-otp.dto.js';
import type { VerifyOtpDto } from './dto/verify-otp.dto.js';
import type { StaffLoginDto } from './dto/staff-login.dto.js';
import type { LoginDto, RegisterDto, ResetPasswordDto } from './dto/client-auth.dto.js';

const OTP_TTL_MINUTES = Number(process.env.OTP_TTL_MINUTES ?? 5);
type OtpChannel = 'sms' | 'whatsapp';
/// Indépendant de NODE_ENV : tant que l'envoi réel du code n'est pas branché et testé
/// (docs/decisions/0002-otp-dev-mode.md, 0021), le code doit rester visible même en
/// production déployée, sinon personne ne peut se connecter. Mettre OTP_DEV_MODE=false
/// dès que le SMS (Unimatrix) ou WhatsApp livre réellement les codes.
const otpDevMode = process.env.OTP_DEV_MODE !== 'false';

/** Ne jamais renvoyer le hash du mot de passe au client, même pour les comptes de démo. */
function sanitizeUser<T extends { passwordHash: string | null }>(user: T) {
  const { passwordHash: _passwordHash, ...safe } = user;
  return safe;
}

const TEN_MINUTES = 10 * 60 * 1000;
/** Seuls ces rôles peuvent se connecter par code reçu sur leur téléphone, ou par numéro + mot de passe. */
const OTP_LOGIN_ROLES: string[] = ['CLIENT', 'AGENT'];
/** Comparé quand le compte n'existe pas : une connexion échoue dans le même temps, que le numéro existe ou non. */
const DUMMY_HASH = bcrypt.hashSync('mot-de-passe-factice-pour-le-temps-de-calcul', 10);

@Injectable()
export class AuthService {
  /** 3 codes demandés par numéro et par fenêtre de 10 min ; 10 par adresse IP. */
  private readonly requestsPerPhone = new SlidingLimiter(3, TEN_MINUTES, 'Trop de codes demandés. Réessayez dans quelques minutes.');
  private readonly requestsPerIp = new SlidingLimiter(10, TEN_MINUTES, 'Trop de demandes depuis cet appareil. Réessayez dans quelques minutes.');
  /** 5 codes erronés par numéro et par fenêtre de 10 min, puis blocage temporaire. */
  private readonly failedAttempts = new SlidingLimiter(5, TEN_MINUTES, 'Trop de tentatives. Demandez un nouveau code dans quelques minutes.');
  /** 5 mots de passe erronés par e-mail et par appareil, puis blocage temporaire. */
  private readonly staffFailures = new SlidingLimiter(5, TEN_MINUTES, 'Trop de tentatives. Réessayez dans quelques minutes.');
  /** Connexion des clients par mot de passe : 5 échecs par numéro et par appareil, 15 par numéro, 40 par appareil. */
  private readonly loginFailuresPair = new SlidingLimiter(5, TEN_MINUTES, 'Trop de tentatives. Réessayez dans quelques minutes.');
  private readonly loginFailuresPhone = new SlidingLimiter(15, TEN_MINUTES, 'Trop de tentatives sur ce numéro. Réessayez dans quelques minutes.');
  private readonly loginFailuresIp = new SlidingLimiter(40, TEN_MINUTES, 'Trop de tentatives depuis cet appareil. Réessayez dans quelques minutes.');
  /** Créations de compte : 10 par appareil et par fenêtre de 10 min. */
  private readonly registrationsPerIp = new SlidingLimiter(10, TEN_MINUTES, 'Trop de comptes créés depuis cet appareil. Réessayez dans quelques minutes.');

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly whatsapp: WhatsAppService,
    private readonly sms: SmsService,
  ) {}

  /**
   * CPT-01 : envoie un code à usage unique, par SMS (Unimatrix) puis par WhatsApp en secours (ordre réglable par
   * OTP_CHANNELS, docs/decisions/0021) ; en mode démonstration (OTP_DEV_MODE), le code est aussi renvoyé dans la
   * réponse. En production réelle, mettre OTP_DEV_MODE=false.
   */
  async requestOtp(dto: RequestOtpDto, ip = 'inconnu') {
    this.requestsPerIp.hit(ip);
    this.requestsPerPhone.hit(dto.phone);

    const code = String(randomInt(100000, 1000000));
    const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000);

    await this.prisma.otpCode.create({ data: { phone: dto.phone, code, expiresAt } });

    // Essaie les canaux dans l'ordre : le canal demandé d'abord, puis l'ordre configuré. S'arrête au premier qui livre.
    const available = this.availableChannels();
    const order = dto.channel && available.includes(dto.channel) ? [dto.channel, ...available.filter((c) => c !== dto.channel)] : available;
    let channel: OtpChannel | null = null;
    for (const candidate of order) {
      const ok =
        candidate === 'sms'
          ? await this.sms.sendOtp(dto.phone, code, OTP_TTL_MINUTES)
          : await this.whatsapp.sendOtp(dto.phone, code);
      if (ok) {
        channel = candidate;
        break;
      }
    }

    if (!channel && !otpDevMode) {
      // Aucun canal n'a livré le code : inutile de laisser la personne attendre un message qui n'arrivera pas.
      throw new ServiceUnavailableException(
        available.length > 0
          ? "Impossible d'envoyer le code pour le moment. Réessayez dans un instant."
          : "L'envoi du code n'est pas encore disponible.",
      );
    }

    return {
      sent: true,
      delivered: channel !== null,
      channel,
      /** Canaux utilisables : le site propose « Recevoir par WhatsApp / par SMS » quand il y en a un autre. */
      availableChannels: available,
      expiresInMinutes: OTP_TTL_MINUTES,
      devCode: otpDevMode ? code : undefined,
    };
  }

  /** Canaux configurés, dans l'ordre de OTP_CHANNELS (« sms,whatsapp » par défaut). */
  private availableChannels(): OtpChannel[] {
    const wanted = (process.env.OTP_CHANNELS ?? 'sms,whatsapp')
      .split(',')
      .map((c) => c.trim().toLowerCase())
      .filter((c): c is OtpChannel => c === 'sms' || c === 'whatsapp');
    return [...new Set(wanted)].filter((c) => (c === 'sms' ? this.sms.isConfigured() : this.whatsapp.isConfigured()));
  }

  /** Valide le code, crée le compte client au premier passage (CPT-01), délivre un jeton. */
  async verifyOtp(dto: VerifyOtpDto) {
    this.failedAttempts.assertBelow(dto.phone);

    const otp = await this.prisma.otpCode.findFirst({
      where: { phone: dto.phone, code: dto.code, consumedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    if (!otp) {
      this.failedAttempts.hit(dto.phone);
      throw new UnauthorizedException('Code invalide ou expiré.');
    }
    this.failedAttempts.reset(dto.phone);

    await this.prisma.otpCode.update({ where: { id: otp.id }, data: { consumedAt: new Date() } });

    const existing = await this.prisma.user.findUnique({ where: { phone: dto.phone } });
    if (existing) {
      // Le code par téléphone ne protège que les comptes clients et agents de terrain. Le personnel du back-office
      // se connecte par e-mail et mot de passe : sinon, quiconque connaît son numéro prendrait son compte.
      if (!OTP_LOGIN_ROLES.includes(existing.role)) {
        throw new ForbiddenException('Ce compte se connecte par la connexion interne (e-mail et mot de passe).');
      }
      if (existing.disabled) throw new UnauthorizedException('Ce compte a été désactivé.');
      // En mode démonstration, le code est affiché à l'écran : il ne prouve rien. Un compte protégé par un mot de passe
      // ne doit pas pouvoir être ouvert avec lui.
      if (existing.passwordHash && otpDevMode) {
        throw new ForbiddenException('Ce compte se connecte avec son numéro et son mot de passe.');
      }
    }

    // Un code réellement reçu prouve que la personne possède le numéro (en mode démonstration, il ne prouve rien).
    const proof = otpDevMode ? undefined : new Date();
    const user = await this.prisma.user.upsert({
      where: { phone: dto.phone },
      create: { phone: dto.phone, fullName: 'Nouveau client', lastLoginAt: new Date(), phoneVerifiedAt: proof },
      update: { lastLoginAt: new Date(), ...(proof ? { phoneVerifiedAt: proof } : {}) },
    });

    const accessToken = await this.jwt.signAsync({ sub: user.id, role: user.role });
    return { accessToken, user: sanitizeUser(user) };
  }

  /** Connexion des rôles internes — docs/decisions/0006-connexion-interne.md. Jeton de 12 h, 5 essais / 10 min. */
  async staffLogin(dto: StaffLoginDto, ip = 'inconnu') {
    const key = `${dto.email.toLowerCase()}|${ip}`;
    this.staffFailures.assertBelow(key);

    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    const valid = !!user?.passwordHash && (await bcrypt.compare(dto.password, user.passwordHash));
    if (!user || !valid) {
      this.staffFailures.hit(key);
      throw new UnauthorizedException('Identifiants invalides.');
    }
    if (user.disabled) throw new UnauthorizedException('Ce compte a été désactivé. Contactez un administrateur.');
    this.staffFailures.reset(key);

    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    const accessToken = await this.jwt.signAsync({ sub: user.id, role: user.role }, { expiresIn: '12h' });
    return { accessToken, user: sanitizeUser(user) };
  }

  /** Canaux d'envoi du code : le site s'adapte (connexion par code, « mot de passe oublié », vérification du numéro). */
  options() {
    const channels = this.availableChannels();
    return {
      passwordLogin: true,
      /** Connexion par code possible : mode démonstration (code à l'écran) ou canal réel configuré. */
      codeLogin: otpDevMode || channels.length > 0,
      /** Un code réellement reçu : permet de réinitialiser son mot de passe et de vérifier son numéro. */
      realCodes: !otpDevMode && channels.length > 0,
    };
  }

  // ---- Connexion par numéro et mot de passe (clients et agents de terrain) — docs/decisions/0022 ----

  private findByPhone(phone: string) {
    return this.prisma.user.findFirst({ where: { phone: { in: phoneVariants(phone) } } });
  }

  /** Crée un compte client. Le numéro n'est pas vérifié : il le sera avant un retrait d'argent. */
  async register(dto: RegisterDto, ip = 'inconnu') {
    this.registrationsPerIp.hit(ip);
    const phone = canonicalPhone(dto.phone);
    const problem = passwordProblem(dto.password, CLIENT_MIN_LENGTH, phone);
    if (problem) throw new BadRequestException(problem);

    if (await this.findByPhone(dto.phone)) {
      throw new ConflictException('Un compte existe déjà avec ce numéro. Connectez-vous, ou utilisez « Mot de passe oublié ».');
    }
    const user = await this.prisma.user.create({
      data: { phone, fullName: dto.fullName.trim(), passwordHash: await bcrypt.hash(dto.password, 10), lastLoginAt: new Date() },
    });
    const accessToken = await this.jwt.signAsync({ sub: user.id, role: user.role });
    return { accessToken, user: sanitizeUser(user) };
  }

  /** Connexion d'un client ou d'un agent de terrain par numéro et mot de passe. Même réponse que le numéro existe ou non. */
  async login(dto: LoginDto, ip = 'inconnu') {
    const phone = canonicalPhone(dto.phone);
    const pair = `${phone}|${ip}`;
    this.loginFailuresPair.assertBelow(pair);
    this.loginFailuresPhone.assertBelow(phone);
    this.loginFailuresIp.assertBelow(ip);

    const user = await this.findByPhone(dto.phone);
    const matches = await bcrypt.compare(dto.password, user?.passwordHash ?? DUMMY_HASH);
    if (!user?.passwordHash || !matches || !OTP_LOGIN_ROLES.includes(user.role)) {
      this.loginFailuresPair.hit(pair);
      this.loginFailuresPhone.hit(phone);
      this.loginFailuresIp.hit(ip);
      throw new UnauthorizedException('Numéro ou mot de passe incorrect.');
    }
    if (user.disabled) throw new UnauthorizedException('Ce compte a été désactivé. Contactez OBP Market.');
    this.loginFailuresPair.reset(pair);
    this.loginFailuresPhone.reset(phone);

    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    const accessToken = await this.jwt.signAsync({ sub: user.id, role: user.role });
    return { accessToken, user: sanitizeUser(user) };
  }

  /**
   * « Mot de passe oublié » : un code reçu par SMS ou WhatsApp permet de définir un nouveau mot de passe. Sert aussi aux
   * comptes créés avant les mots de passe. En mode démonstration, le code s'affiche à l'écran et ne prouve rien : on
   * refuse alors de réinitialiser un compte déjà protégé par un mot de passe.
   */
  async resetPasswordWithCode(dto: ResetPasswordDto) {
    const phone = canonicalPhone(dto.phone);
    this.failedAttempts.assertBelow(phone);
    const problem = passwordProblem(dto.newPassword, CLIENT_MIN_LENGTH, phone);
    if (problem) throw new BadRequestException(problem);

    const otp = await this.prisma.otpCode.findFirst({
      where: { phone: { in: phoneVariants(dto.phone) }, code: dto.code, consumedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    if (!otp) {
      this.failedAttempts.hit(phone);
      throw new UnauthorizedException('Code invalide ou expiré.');
    }
    const user = await this.findByPhone(dto.phone);
    if (!user) throw new NotFoundException("Aucun compte avec ce numéro. Créez-le d'abord.");
    if (!OTP_LOGIN_ROLES.includes(user.role)) throw new ForbiddenException('Ce compte se connecte par la connexion interne (e-mail et mot de passe).');
    if (user.disabled) throw new UnauthorizedException('Ce compte a été désactivé. Contactez OBP Market.');
    if (user.passwordHash && otpDevMode) {
      throw new ForbiddenException("La réinitialisation par code n'est pas encore disponible : contactez OBP Market.");
    }
    this.failedAttempts.reset(phone);
    await this.prisma.otpCode.update({ where: { id: otp.id }, data: { consumedAt: new Date() } });

    const updated = await this.prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await bcrypt.hash(dto.newPassword, 10), lastLoginAt: new Date(), ...(otpDevMode ? {} : { phoneVerifiedAt: new Date() }) },
    });
    const accessToken = await this.jwt.signAsync({ sub: updated.id, role: updated.role });
    return { accessToken, user: sanitizeUser(updated) };
  }

  /** Vérifie le numéro de la personne connectée par un code reçu : nécessaire avant un retrait d'argent. */
  async verifyPhone(userId: string, code: string) {
    if (otpDevMode) {
      throw new ForbiddenException("La vérification par code n'est pas encore disponible : contactez OBP Market pour faire vérifier votre numéro.");
    }
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    this.failedAttempts.assertBelow(user.phone);
    const otp = await this.prisma.otpCode.findFirst({
      where: { phone: { in: phoneVariants(user.phone) }, code, consumedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    if (!otp) {
      this.failedAttempts.hit(user.phone);
      throw new UnauthorizedException('Code invalide ou expiré.');
    }
    this.failedAttempts.reset(user.phone);
    await this.prisma.otpCode.update({ where: { id: otp.id }, data: { consumedAt: new Date() } });
    const updated = await this.prisma.user.update({ where: { id: userId }, data: { phoneVerifiedAt: new Date() } });
    return { user: sanitizeUser(updated) };
  }

  /** Change son propre mot de passe : 10 caractères au moins pour le personnel, 8 pour un client ou un agent. */
  async changePassword(userId: string, current: string, next: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.passwordHash || !(await bcrypt.compare(current, user.passwordHash))) {
      throw new UnauthorizedException('Mot de passe actuel incorrect.');
    }
    const min = OTP_LOGIN_ROLES.includes(user.role) ? CLIENT_MIN_LENGTH : STAFF_MIN_LENGTH;
    const problem = passwordProblem(next, min, user.phone);
    if (problem) throw new BadRequestException(problem);
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash: await bcrypt.hash(next, 10) } });
    return { ok: true };
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    return sanitizeUser(user);
  }
}
