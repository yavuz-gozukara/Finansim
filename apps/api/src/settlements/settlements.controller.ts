import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { SettlementsService } from './settlements.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { IsString, IsNotEmpty, IsInt, Min } from 'class-validator';

class MarkAsPaidDto {
  @IsString()
  @IsNotEmpty()
  creditorId: string;

  @IsInt()
  @Min(1)
  amountMinorUnits: number;
}

@Controller()
@UseGuards(JwtAuthGuard)
export class SettlementsController {
  constructor(private readonly settlementsService: SettlementsService) {}

  @Get('events/:eventId/settlements')
  calculate(
    @CurrentUser('id') userId: string,
    @Param('eventId') eventId: string,
  ) {
    return this.settlementsService.calculateSettlements(userId, eventId);
  }

  @Post('events/:eventId/settlements/pay')
  @HttpCode(HttpStatus.OK)
  markAsPaid(
    @CurrentUser('id') userId: string,
    @Param('eventId') eventId: string,
    @Body() dto: MarkAsPaidDto,
  ) {
    return this.settlementsService.markAsPaid(
      userId,
      eventId,
      dto.creditorId,
      dto.amountMinorUnits,
    );
  }

  @Post('settlements/:id/confirm')
  @HttpCode(HttpStatus.OK)
  confirmPayment(
    @CurrentUser('id') userId: string,
    @Param('id') settlementId: string,
  ) {
    return this.settlementsService.confirmPayment(userId, settlementId);
  }

  @Post('settlements/:id/reject-payment')
  @HttpCode(HttpStatus.OK)
  rejectPayment(
    @CurrentUser('id') userId: string,
    @Param('id') settlementId: string,
  ) {
    return this.settlementsService.rejectPayment(userId, settlementId);
  }
}
