import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Delete,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { EventsService } from './events.service';
import { CreateEventDto, InviteUserDto, JoinWithCodeDto } from './dto/event.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';

@Controller('events')
@UseGuards(JwtAuthGuard)
export class EventsController {
  constructor(private readonly eventsService: EventsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @CurrentUser('id') userId: string,
    @Body() dto: CreateEventDto,
  ) {
    return this.eventsService.create(userId, dto);
  }

  @Get()
  findAll(@CurrentUser('id') userId: string) {
    return this.eventsService.findAll(userId);
  }

  @Get(':id')
  findOne(
    @CurrentUser('id') userId: string,
    @Param('id') eventId: string,
  ) {
    return this.eventsService.findOne(userId, eventId);
  }

  @Post(':id/invite')
  @HttpCode(HttpStatus.OK)
  invite(
    @CurrentUser('id') userId: string,
    @Param('id') eventId: string,
    @Body() dto: InviteUserDto,
  ) {
    return this.eventsService.inviteUser(userId, eventId, dto);
  }

  @Post('join')
  @HttpCode(HttpStatus.OK)
  joinWithCode(
    @CurrentUser('id') userId: string,
    @Body() dto: JoinWithCodeDto,
  ) {
    return this.eventsService.requestJoin(userId, dto);
  }

  @Post(':id/join-requests/:requestId/approve')
  @HttpCode(HttpStatus.OK)
  approveJoinRequest(
    @CurrentUser('id') userId: string,
    @Param('id') eventId: string,
    @Param('requestId') requestId: string,
  ) {
    return this.eventsService.handleJoinRequest(userId, eventId, requestId, 'approve');
  }

  @Post(':id/join-requests/:requestId/reject')
  @HttpCode(HttpStatus.OK)
  rejectJoinRequest(
    @CurrentUser('id') userId: string,
    @Param('id') eventId: string,
    @Param('requestId') requestId: string,
  ) {
    return this.eventsService.handleJoinRequest(userId, eventId, requestId, 'reject');
  }

  @Delete(':id/leave')
  @HttpCode(HttpStatus.OK)
  leave(
    @CurrentUser('id') userId: string,
    @Param('id') eventId: string,
  ) {
    return this.eventsService.leaveEvent(userId, eventId);
  }
}
