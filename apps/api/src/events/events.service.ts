import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateEventDto, InviteUserDto, JoinWithCodeDto } from './dto/event.dto';
import { randomBytes } from 'crypto';

@Injectable()
export class EventsService {
  constructor(private readonly prisma: PrismaService) {}

  // ─── Etkinlik Oluştur ───────────────────────────────────────
  async create(userId: string, dto: CreateEventDto) {
    const code = await this.generateUniqueCode();

    const event = await this.prisma.event.create({
      data: {
        name: dto.name.trim(),
        description: dto.description?.trim(),
        code,
        ownerId: userId,
        members: {
          create: { userId, role: 'OWNER' },
        },
      },
      include: {
        members: { include: { user: { include: { profile: true } } } },
        _count: { select: { expenses: true, members: true } },
      },
    });

    return event;
  }

  // ─── Kullanıcının Etkinlikleri ─────────────────────────────
  async findAll(userId: string) {
    return this.prisma.event.findMany({
      where: {
        members: { some: { userId } },
        isActive: true,
      },
      include: {
        owner: { include: { profile: true } },
        _count: { select: { members: true, expenses: true } },
        members: {
          where: { userId },
          select: { role: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  // ─── Etkinlik Detayı ───────────────────────────────────────
  async findOne(userId: string, eventId: string) {
    await this.assertMember(userId, eventId);

    return this.prisma.event.findUnique({
      where: { id: eventId },
      include: {
        owner: { include: { profile: true } },
        members: {
          include: { user: { include: { profile: true } } },
        },
        joinRequests: {
          where: { status: 'PENDING' },
          include: { user: { include: { profile: true } } },
        },
        _count: { select: { expenses: true } },
      },
    });
  }

  // ─── Kullanıcı Davet Et ────────────────────────────────────
  async inviteUser(ownerId: string, eventId: string, dto: InviteUserDto) {
    await this.assertOwner(ownerId, eventId);

    const invitee = await this.prisma.user.findUnique({
      where: { email: dto.email.toLowerCase() },
    });
    if (!invitee) {
      throw new NotFoundException('Bu e-posta adresine sahip kullanıcı bulunamadı.');
    }

    const alreadyMember = await this.prisma.eventMember.findUnique({
      where: { eventId_userId: { eventId, userId: invitee.id } },
    });
    if (alreadyMember) {
      throw new ConflictException('Bu kullanıcı zaten etkinliğin üyesi.');
    }

    // Sahibi davet ettiği için doğrudan üye olur (onay gerekmez)
    return this.prisma.eventMember.create({
      data: { eventId, userId: invitee.id, role: 'MEMBER' },
      include: { user: { include: { profile: true } } },
    });
  }

  // ─── Kod ile Katılım İsteği ────────────────────────────────
  async requestJoin(userId: string, dto: JoinWithCodeDto) {
    const event = await this.prisma.event.findUnique({
      where: { code: dto.code.toUpperCase() },
    });
    if (!event || !event.isActive) {
      throw new NotFoundException('Geçersiz etkinlik kodu.');
    }

    const alreadyMember = await this.prisma.eventMember.findUnique({
      where: { eventId_userId: { eventId: event.id, userId } },
    });
    if (alreadyMember) {
      throw new ConflictException('Zaten bu etkinliğin üyesisiniz.');
    }

    const existingRequest = await this.prisma.eventJoinRequest.findUnique({
      where: { eventId_userId: { eventId: event.id, userId } },
    });
    if (existingRequest?.status === 'PENDING') {
      throw new ConflictException('Bu etkinlik için zaten bekleyen bir katılım isteğiniz var.');
    }

    // Önceki reddedilmiş isteği sil ve yeni oluştur
    if (existingRequest) {
      await this.prisma.eventJoinRequest.delete({ where: { id: existingRequest.id } });
    }

    return this.prisma.eventJoinRequest.create({
      data: { eventId: event.id, userId, status: 'PENDING' },
      include: {
        event: { select: { id: true, name: true } },
        user: { include: { profile: true } },
      },
    });
  }

  // ─── Katılım İsteği Onayla/Reddet ─────────────────────────
  async handleJoinRequest(
    ownerId: string,
    eventId: string,
    requestId: string,
    action: 'approve' | 'reject',
  ) {
    await this.assertOwner(ownerId, eventId);

    const request = await this.prisma.eventJoinRequest.findFirst({
      where: { id: requestId, eventId, status: 'PENDING' },
    });
    if (!request) {
      throw new NotFoundException('Katılım isteği bulunamadı.');
    }

    if (action === 'approve') {
      await this.prisma.$transaction([
        this.prisma.eventJoinRequest.update({
          where: { id: requestId },
          data: { status: 'APPROVED' },
        }),
        this.prisma.eventMember.create({
          data: { eventId, userId: request.userId, role: 'MEMBER' },
        }),
      ]);
      return { message: 'Kullanıcı etkinliğe eklendi.' };
    } else {
      await this.prisma.eventJoinRequest.update({
        where: { id: requestId },
        data: { status: 'REJECTED' },
      });
      return { message: 'Katılım isteği reddedildi.' };
    }
  }

  // ─── Etkinlikten Ayrılma ───────────────────────────────────
  async leaveEvent(userId: string, eventId: string) {
    await this.assertMember(userId, eventId);

    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
    });

    if (event?.ownerId === userId) {
      throw new BadRequestException('Etkinlik sahibi etkinlikten ayrılamaz. Önce sahipliği devredin veya etkinliği silin.');
    }

    // Açık borç/alacak kontrolü
    const openSettlements = await this.prisma.settlement.count({
      where: {
        eventId,
        OR: [{ debtorId: userId }, { creditorId: userId }],
        status: { in: ['PENDING_PAYMENT', 'PENDING_CONFIRMATION'] },
      },
    });

    if (openSettlements > 0) {
      throw new BadRequestException(
        'Etkinlikten ayrılamazsınız. Önce açık borç/alacaklarınızı kapatmanız gerekiyor.',
      );
    }

    await this.prisma.eventMember.delete({
      where: { eventId_userId: { eventId, userId } },
    });

    return { message: 'Etkinlikten ayrıldınız.' };
  }

  // ─── Private Helpers ───────────────────────────────────────

  async assertMember(userId: string, eventId: string) {
    const member = await this.prisma.eventMember.findUnique({
      where: { eventId_userId: { eventId, userId } },
    });
    if (!member) {
      throw new ForbiddenException('Bu etkinliğe erişim yetkiniz yok.');
    }
    return member;
  }

  async assertOwner(userId: string, eventId: string) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
    });
    if (!event) throw new NotFoundException('Etkinlik bulunamadı.');
    if (event.ownerId !== userId) {
      throw new ForbiddenException('Bu işlem için etkinlik sahibi olmanız gerekiyor.');
    }
    return event;
  }

  private async generateUniqueCode(): Promise<string> {
    while (true) {
      const code = randomBytes(3).toString('hex').toUpperCase(); // 6 karakterli hex
      const existing = await this.prisma.event.findUnique({ where: { code } });
      if (!existing) return code;
    }
  }
}
