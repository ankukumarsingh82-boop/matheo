import { Body, Controller, Delete, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentPrincipal } from '../../common/decorators/current-principal.decorator';
import { PrincipalGuard, type PrincipalContext } from './guards/principal.guard';
import { PrincipalService } from './principal.service';
import { AddPrincipalStudentDto, AssignClassDto, parseKeepClassesQuery } from './dto/principal.dto';

@UseGuards(JwtAuthGuard, PrincipalGuard)
@Controller('principal')
export class PrincipalController {
  constructor(private readonly service: PrincipalService) {}

  @Get('overview')
  overview(@CurrentPrincipal() principal: PrincipalContext) {
    return this.service.overview(principal);
  }

  @Post('join-token/regenerate')
  regenerateJoinToken(@CurrentPrincipal() principal: PrincipalContext) {
    return this.service.regenerateJoinToken(principal);
  }

  @Get('teachers')
  listTeachers(@CurrentPrincipal() principal: PrincipalContext) {
    return this.service.listTeachers(principal);
  }

  @Get('teachers/:teacherId/activity')
  teacherActivity(
    @CurrentPrincipal() principal: PrincipalContext,
    @Param('teacherId') teacherId: string,
  ) {
    return this.service.teacherActivity(principal, teacherId);
  }

  @Delete('teachers/:teacherId')
  removeTeacher(
    @CurrentPrincipal() principal: PrincipalContext,
    @Param('teacherId') teacherId: string,
    @Query('keepClasses') keepClasses?: string,
  ) {
    return this.service.removeTeacher(principal, teacherId, parseKeepClassesQuery(keepClasses));
  }

  @Get('classes')
  listClasses(@CurrentPrincipal() principal: PrincipalContext) {
    return this.service.listClasses(principal);
  }

  @Get('classes/:classId/assignments')
  classAssignments(
    @CurrentPrincipal() principal: PrincipalContext,
    @Param('classId') classId: string,
  ) {
    return this.service.classAssignments(principal, classId);
  }

  @Post('classes/:classId/assign')
  assignClass(
    @CurrentPrincipal() principal: PrincipalContext,
    @Param('classId') classId: string,
    @Body() dto: AssignClassDto,
  ) {
    return this.service.assignClass(principal, classId, dto.teacherId);
  }

  @Post('classes/:classId/unassign')
  unassignClass(
    @CurrentPrincipal() principal: PrincipalContext,
    @Param('classId') classId: string,
  ) {
    return this.service.unassignClass(principal, classId);
  }

  @Get('students')
  listStudents(
    @CurrentPrincipal() principal: PrincipalContext,
    @Query('search') search?: string,
  ) {
    return this.service.listStudents(principal, search);
  }

  @Post('students')
  addStudent(
    @CurrentPrincipal() principal: PrincipalContext,
    @Body() dto: AddPrincipalStudentDto,
  ) {
    return this.service.addStudent(principal, dto);
  }

  @Delete('students/:studentId')
  detachStudent(
    @CurrentPrincipal() principal: PrincipalContext,
    @Param('studentId') studentId: string,
  ) {
    return this.service.detachStudent(principal, studentId);
  }

  @Get('assignments/:assignmentId/stats')
  assignmentStats(
    @CurrentPrincipal() principal: PrincipalContext,
    @Param('assignmentId') assignmentId: string,
  ) {
    return this.service.assignmentStats(principal, assignmentId);
  }

  @Post('impersonate/:teacherId')
  impersonate(
    @CurrentPrincipal() principal: PrincipalContext,
    @Param('teacherId') teacherId: string,
  ) {
    return this.service.impersonate(principal, teacherId);
  }
}
