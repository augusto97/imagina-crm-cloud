import { Module } from '@nestjs/common';
import { PersonalTokensService } from '../ai/tokens.service';
import { CaptchaService } from '../forms/captcha.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { RegistrationGuardService } from './registration-guard.service';
import { SessionGuard } from './session.guard';
import { SessionService } from './session.service';

@Module({
    controllers: [AuthController],
    // v0.1.441 — PersonalTokensService vive aquí: el SessionGuard lo usa para
    // los tokens de la API REST en cualquier módulo que importe éste.
    // SEC-40 — el anti-robots del registro usa el captcha con las llaves de la
    // plataforma (CaptchaService no depende de nada del módulo de formularios).
    providers: [AuthService, SessionService, SessionGuard, PersonalTokensService, CaptchaService, RegistrationGuardService],
    exports: [AuthService, SessionService, SessionGuard, PersonalTokensService],
})
export class AuthModule {}
