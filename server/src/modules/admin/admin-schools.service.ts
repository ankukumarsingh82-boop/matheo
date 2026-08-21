import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ClassEnrollmentStatus, UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { randomBytes, randomUUID } from 'crypto';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AuthService } from '../auth/auth.service';
import { CreatePrincipalDto, CreateSchoolDto } from './dto/admin-schools.dto';

function slugifySchoolCode(name: string) {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  return slug || 'school';
}

function randomJoinToken() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let token = '';
  for (let i = 0; i < 8; i += 1) {
    token += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return token;
}

@Injectable()
export class AdminSchoolsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
  ) {}

  async createSchool(dto: CreateSchoolDto) {
    const name = dto.name.trim();
    const contactEmail = dto.contactEmail?.trim().toLowerCase() || null;
    const base = slugifySchoolCode(name);

    for (let attempt = 0; attempt < 8; attempt += 1) {
      const code = `${base}-${randomBytes(2).toString('hex')}`;
      const joinToken = randomJoinToken();
      try {
        const tenant = await this.prisma.tenant.create({
          data: {
            name,
            code,
            joinToken,
            contactEmail,
            status: 'active',
          },
        });
        return tenant;
      } catch (error) {
        if (attempt === 7) throw error;
      }
    }
    throw new ConflictException('Could not allocate a unique school code');
  }

  async listSchools() {
    const tenants = await this.prisma.tenant.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        code: true,
        joinToken: true,
        contactEmail: true,
        status: true,
        createdAt: true,
      },
    });

    const items = await Promise.all(tenants.map(async (tenant) => {
      const classes = await this.prisma.teacherClass.findMany({
        where: { tenantId: tenant.id },
        select: { id: true },
      });
      const classIds = classes.map((row) => row.id);
      const [teacherCount, principalCount, studentRows] = await Promise.all([
        this.prisma.user.count({
          where: { tenantId: tenant.id, role: UserRole.TEACHER, deletedAt: null },
        }),
        this.prisma.user.count({
          where: { tenantId: tenant.id, role: UserRole.PRINCIPAL, deletedAt: null },
        }),
        classIds.length
          ? this.prisma.classEnrollment.findMany({
              where: { classId: { in: classIds }, status: ClassEnrollmentStatus.ACTIVE },
              select: { studentId: true },
              distinct: ['studentId'],
            })
          : Promise.resolve([]),
      ]);
      return {
        ...tenant,
        teacherCount,
        principalCount,
        classCount: classes.length,
        studentCount: studentRows.length,
      };
    }));

    return { items };
  }

  async createPrincipal(tenantId: string, dto: CreatePrincipalDto) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, name: true },
    });
    if (!tenant) throw new NotFoundException('School not found');

    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) throw new ConflictException('email already used');

    const passwordHash = await bcrypt.hash(randomUUID(), 10);
    const user = await this.prisma.user.create({
      data: {
        email,
        name: dto.name.trim(),
        role: UserRole.PRINCIPAL,
        tenantId: tenant.id,
        emailVerifiedAt: new Date(),
        examDate: new Date('2027-02-14'),
        targetGrade: 1,
        gradeLevel: null,
        studyGoal: null,
        passwordHash,
      },
      select: { id: true, email: true, name: true, role: true, tenantId: true },
    });

    const setup = await this.auth.issuePasswordSetupEmail(user.id, user.email);
      return {
        principal: user,
        school: { id: tenant.id, name: tenant.name },
        resetLink: setup.resetLink,
        resetToken: setup.token,
      };
    }
}
