import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ExpensesService } from './expenses.service';
import { CreateExpenseDto, UpdateExpenseDto } from './dto/expense.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';

@Controller()
@UseGuards(JwtAuthGuard)
export class ExpensesController {
  constructor(private readonly expensesService: ExpensesService) {}

  // Etkinlik altındaki harcamalar
  @Post('events/:eventId/expenses')
  @HttpCode(HttpStatus.CREATED)
  create(
    @CurrentUser('id') userId: string,
    @Param('eventId') eventId: string,
    @Body() dto: CreateExpenseDto,
  ) {
    return this.expensesService.create(userId, eventId, dto);
  }

  @Get('events/:eventId/expenses')
  findAll(
    @CurrentUser('id') userId: string,
    @Param('eventId') eventId: string,
  ) {
    return this.expensesService.findAll(userId, eventId);
  }

  // Tekil harcama işlemleri
  @Get('expenses/:id')
  findOne(
    @CurrentUser('id') userId: string,
    @Param('id') expenseId: string,
  ) {
    return this.expensesService.findOne(userId, expenseId);
  }

  @Post('expenses/:id/approve')
  @HttpCode(HttpStatus.OK)
  approve(
    @CurrentUser('id') userId: string,
    @Param('id') expenseId: string,
  ) {
    return this.expensesService.approve(userId, expenseId);
  }

  @Post('expenses/:id/reject')
  @HttpCode(HttpStatus.OK)
  reject(
    @CurrentUser('id') userId: string,
    @Param('id') expenseId: string,
  ) {
    return this.expensesService.reject(userId, expenseId);
  }

  @Patch('expenses/:id')
  update(
    @CurrentUser('id') userId: string,
    @Param('id') expenseId: string,
    @Body() dto: UpdateExpenseDto,
  ) {
    return this.expensesService.update(userId, expenseId, dto);
  }

  @Delete('expenses/:id')
  @HttpCode(HttpStatus.OK)
  remove(
    @CurrentUser('id') userId: string,
    @Param('id') expenseId: string,
  ) {
    return this.expensesService.remove(userId, expenseId);
  }
}
