import { randomUUID, createHash } from 'crypto';
import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SignJWT, jwtVerify } from 'jose';
import bcrypt from 'bcryptjs';
import { UserRole } from '@hl7-fhir/shared-types';
import { UserEntity } from '../database/entities';
import { AppSettings } from '../config';

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
}

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly key: Uint8Array;
  private readonly env: AppSettings['env'];

  constructor(
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    settings: AppSettings,
  ) {
    this.env = settings.env;
    this.key = new TextEncoder().encode(settings.env.jwtSecret);
  }

  async onModuleInit(): Promise<void> {
    if (!this.env.seedAdmin) {
      return;
    }
    const existing = await this.users.findOne({ where: { email: this.env.adminEmail } });
    if (existing) {
      return;
    }
    await this.users.insert({
      id: randomUUID(),
      email: this.env.adminEmail,
      passwordHash: bcrypt.hashSync(this.env.adminPassword, 12),
      role: 'admin',
      createdAt: new Date(),
    });
  }

  async login(email: string, password: string): Promise<{ accessToken: string; user: AuthUser }> {
    const user = await this.users.findOne({ where: { email: email.toLowerCase().trim() } });
    const hash = user?.passwordHash ?? '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinv';
    const matches = bcrypt.compareSync(password, hash);
    if (!user || !matches) {
      throw new AuthFailure();
    }
    const authUser = { id: user.id, email: user.email, role: user.role };
    const accessToken = await new SignJWT({ role: authUser.role, email: authUser.email })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(authUser.id)
      .setIssuedAt()
      .setExpirationTime('8h')
      .sign(this.key);
    return { accessToken, user: authUser };
  }

  async verify(token: string): Promise<AuthUser> {
    const { payload } = await jwtVerify(token, this.key, { algorithms: ['HS256'] });
    const role = payload.role;
    const email = payload.email;
    if (typeof payload.sub !== 'string' || typeof email !== 'string' || !isRole(role)) {
      throw new AuthFailure();
    }
    return { id: payload.sub, email, role };
  }
}

export class AuthFailure extends Error {
  constructor() {
    super('Invalid credentials');
    this.name = 'AuthFailure';
  }
}

function isRole(value: unknown): value is UserRole {
  return value === 'admin' || value === 'operator' || value === 'viewer';
}

export function fingerprint(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 12);
}
