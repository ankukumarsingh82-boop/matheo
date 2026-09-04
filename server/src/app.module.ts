import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { RedisService } from './infrastructure/redis/redis.service';
import { RedisThrottlerStorage } from './common/throttling/redis-throttler.storage';

// config
import appConfig from './config/configuration';
import dbConfig from './config/database.config';
import redisConfig from './config/redis.config';
import jwtConfig from './config/jwt.config';
import aiApiConfig from './config/ai-api.config';
import sarvamConfig from './config/sarvam.config';
import storageConfig from './config/storage.config';
import mathHelperConfig from './config/math-helper.config';
import mathOcrConfig from './config/math-ocr.config';
import kbDatabaseConfig from './config/kb-database.config';
import correctorConfig from './config/corrector.config';
import smsConfig from './config/sms.config';

// infrastructure (전역)
import { PrismaModule } from './infrastructure/prisma/prisma.module';
import { RedisModule } from './infrastructure/redis/redis.module';
import { AiModule } from './infrastructure/ai/ai.module';
import { StorageModule } from './infrastructure/storage/storage.module';
import { MailModule } from './infrastructure/mail/mail.module';
import { SmsModule } from './infrastructure/sms/sms.module';
import { MathModule } from './infrastructure/math/math.module';

// 도메인 모듈 — UI 화면별 1:1
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { CurriculumModule } from './modules/curriculum/curriculum.module';
import { ConceptLessonsModule } from './modules/concept-lessons/concept-lessons.module';
import { ProblemsModule } from './modules/problems/problems.module';
import { WrongNotesModule } from './modules/wrong-notes/wrong-notes.module';
import { AttemptsModule } from './modules/attempts/attempts.module';
import { StudySessionsModule } from './modules/study-sessions/study-sessions.module';
import { RecommendationsModule } from './modules/recommendations/recommendations.module';
import { MasteryModule } from './modules/mastery/mastery.module';
import { ActivityModule } from './modules/activity/activity.module';
import { AiCoachModule } from './modules/ai-coach/ai-coach.module';
import { ReportsModule } from './modules/reports/reports.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { HealthModule } from './modules/health/health.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { AdminModule } from './modules/admin/admin.module';
import { AdminReviewModule } from './modules/admin-review/admin-review.module';
import { PushModule } from './modules/push/push.module';
import { PrivacyModule } from './modules/privacy/privacy.module';
import { LlmAnalysisModule } from './modules/llm-analysis/llm-analysis.module';
import { FeedbackModule } from './modules/feedback/feedback.module';
import { StudentsModule } from './modules/students/students.module';
import { DiagnosticModule } from './modules/diagnostic/diagnostic.module';
import { ContentIngestModule } from './modules/content-ingest/content-ingest.module';
import { UploadsModule } from './modules/uploads/uploads.module';
import { MathHelperModule } from './modules/math-helper/math-helper.module';
import { OnboardingModule } from './modules/onboarding/onboarding.module';
import { TeacherClassroomModule } from './modules/teacher-classroom/teacher-classroom.module';
import { TeacherAnalyticsModule } from './modules/teacher-analytics/teacher-analytics.module';
import { AssignmentGradingModule } from './modules/assignment-grading/assignment-grading.module';
import { GradeAssistModule } from './modules/grade-assist/grade-assist.module';
import { LearningEventsModule } from './modules/learning-events/learning-events.module';
import { EvidenceModule } from './modules/evidence/evidence.module';
import { MemoryModule } from './modules/memory/memory.module';
import { DoubtsModule } from './modules/doubts/doubts.module';
import { CognitiveModule } from './modules/cognitive/cognitive.module';
import { PrincipalModule } from './modules/principal/principal.module';
import { APP_GUARD } from '@nestjs/core';
import { ImpersonationBlockGuard } from './common/guards/impersonation-block.guard';

const llmAnalysisImports = process.env.LLM_ANALYSIS_ENABLED === 'false' ? [] : [LlmAnalysisModule];

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [appConfig, dbConfig, redisConfig, jwtConfig, aiApiConfig, sarvamConfig, storageConfig, mathHelperConfig, mathOcrConfig, kbDatabaseConfig, correctorConfig, smsConfig],
    }),
    EventEmitterModule.forRoot(),
    ScheduleModule.forRoot(),

    // infra
    PrismaModule,
    RedisModule,
    ThrottlerModule.forRootAsync({
      imports: [RedisModule],
      inject: [RedisService],
      useFactory: (redis: RedisService) => ({
        throttlers: [
          { name: 'default', ttl: 60_000, limit: 120 },
          { name: 'auth', ttl: 60_000, limit: 30 },
        ],
        storage: new RedisThrottlerStorage(redis),
      }),
    }),
    AiModule,
    StorageModule,
    MailModule,
    SmsModule,
    MathModule,

    LearningEventsModule,
    EvidenceModule,
    MemoryModule,
    CognitiveModule,
    DoubtsModule,

    // 도메인 (의존성 방향: 위 → 아래)
    AuthModule,
    UsersModule,
    CurriculumModule,
    ConceptLessonsModule,
    ProblemsModule,
    AttemptsModule,
    WrongNotesModule,
    StudySessionsModule,
    MasteryModule,
    ActivityModule,
    RecommendationsModule,
    AiCoachModule,
    ReportsModule,
    DashboardModule,
    HealthModule,
    AnalyticsModule,
    AdminModule,
    AdminReviewModule,
    PushModule,
    PrivacyModule,
    ...llmAnalysisImports,
    FeedbackModule,
    StudentsModule,
    DiagnosticModule,
    ContentIngestModule,
    UploadsModule,
    MathHelperModule,
    OnboardingModule,
    TeacherClassroomModule,
    TeacherAnalyticsModule,
    AssignmentGradingModule,
    GradeAssistModule,
    PrincipalModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ImpersonationBlockGuard },
  ],
})
export class AppModule {}
