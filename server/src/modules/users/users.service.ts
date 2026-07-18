import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { UsersRepository } from './users.repository';
import { daysUntil } from '../../common/utils/date.util';
import { UpdateProfileDto } from './dto/update-profile.dto';

@Injectable()
export class UsersService {
  constructor(
    private readonly repo: UsersRepository,
    private readonly config: ConfigService,
  ) {}

  create(data: any) { return this.repo.create(data); }
  findByEmail(email: string) { return this.repo.findByEmail(email); }
  updateTarget(id: string, dto: any) { return this.repo.update(id, dto); }

  async updateProfile(id: string, dto: UpdateProfileDto) {
    const data: Record<string, unknown> = {};

    if (dto.name != null) {
      const name = dto.name.trim();
      if (!name) throw new BadRequestException('name cannot be empty');
      data.name = name;
    }

    if (dto.email != null) {
      const email = dto.email.trim().toLowerCase();
      const existing = await this.repo.findByEmail(email);
      if (existing && existing.id !== id) {
        throw new BadRequestException('email already used');
      }
      data.email = email;
    }

    if (dto.role !== undefined) data.role = dto.role;
    if (dto.gradeLevel !== undefined) data.gradeLevel = dto.gradeLevel;
    if (dto.studyGoal !== undefined) data.studyGoal = dto.studyGoal;
    if (dto.examDate !== undefined) data.examDate = new Date(dto.examDate);

    if (dto.role && dto.role !== 'STUDENT') {
      data.gradeLevel = null;
      data.studyGoal = null;
    }

    if (Object.keys(data).length === 0) {
      throw new BadRequestException('no profile changes submitted');
    }

    const current = await this.repo.findById(id);
    if (!current) throw new NotFoundException('User not found');

    await this.repo.update(id, data);
    return this.findOne(id);
  }

  async findOne(id: string) {
    const u = await this.repo.findById(id);
    if (!u) return null;
    const { passwordHash, ...rest } = u;
    return {
      ...rest,
      dDay: daysUntil(u.examDate),
      adminConsoleAccess: this.isAdminAllowlisted(rest.email),
    };
  }

  private isAdminAllowlisted(email: string): boolean {
    const raw = this.config.get<string>('ADMIN_EMAILS') ?? 'ankukumarsingh82@gmail.com';
    const allow = new Set(raw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
    return allow.has(email.toLowerCase());
  }

  async changePassword(id: string, current: string, next: string) {
    const u = await this.repo.findById(id);
    if (!u) throw new NotFoundException('User not found');
    const ok = await bcrypt.compare(current, u.passwordHash);
    if (!ok) throw new NotFoundException('current password mismatch');
    const passwordHash = await bcrypt.hash(next, 10);
    await this.repo.update(id, { passwordHash });
    return { ok: true };
  }

  async deleteSelf(id: string) {
    const result = await this.repo.hardDelete(id);
    if (!result) throw new NotFoundException('User not found');
    return { ok: true };
  }

  async exportSelf(id: string) {
    const data = await this.repo.exportAll(id);
    if (!data) throw new NotFoundException('User not found');
    const { passwordHash, ...rest } = data;
    return {
      generatedAt: new Date().toISOString(),
      schemaVersion: '1.0',
      user: rest,
    };
  }
}
