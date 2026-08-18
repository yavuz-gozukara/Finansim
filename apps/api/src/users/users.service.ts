import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateProfileDto } from './dto/update-profile.dto';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async getMe(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { profile: true },
    });

    if (!user) throw new NotFoundException('Kullanıcı bulunamadı.');

    // passwordHash'i kaldır
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { passwordHash, ...safeUser } = user;
    return safeUser;
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    await this.getMe(userId); // Kullanıcı var mı kontrol et

    const profile = await this.prisma.profile.update({
      where: { userId },
      data: {
        ...(dto.firstName && { firstName: dto.firstName.trim() }),
        ...(dto.lastName && { lastName: dto.lastName.trim() }),
        ...(dto.iban !== undefined && { iban: dto.iban }),
        ...(dto.phone !== undefined && { phone: dto.phone }),
        ...(dto.avatarUrl !== undefined && { avatarUrl: dto.avatarUrl }),
      },
    });

    return profile;
  }

  async requestAccountDeletion(userId: string) {
    // Aktif borç/alacak kontrolü
    const activeDebts = await this.prisma.settlement.count({
      where: {
        OR: [{ debtorId: userId }, { creditorId: userId }],
        status: { in: ['PENDING_PAYMENT', 'PENDING_CONFIRMATION'] },
      },
    });

    if (activeDebts > 0) {
      throw new BadRequestException(
        'Hesabınızı silemezsiniz. Önce açık borç/alacaklarınızı kapatmanız gerekiyor.',
      );
    }

    // Onay bekleyen harcama katılımları kontrolü
    const pendingExpenses = await this.prisma.expenseParticipant.count({
      where: {
        userId,
        status: 'PENDING',
      },
    });

    if (pendingExpenses > 0) {
      throw new BadRequestException(
        'Hesabınızı silemezsiniz. Onay bekleyen harcamalarınız var.',
      );
    }

    // Soft delete: 30 günlük bekleme süresi
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: {
        status: 'PENDING_DELETION',
        deletionRequestedAt: new Date(),
      },
    });

    // Tüm refresh token'ları iptal et
    await this.prisma.refreshToken.updateMany({
      where: { userId },
      data: { revoked: true },
    });

    const deletionDate = new Date();
    deletionDate.setDate(deletionDate.getDate() + 30);

    return {
      message:
        'Hesap silme talebiniz alındı. 30 gün içinde verileriniz anonimleştirilecek.',
      deletionScheduledFor: deletionDate,
    };
  }

  // Cron job ile çağrılır: 30 günü dolmuş hesapları anonimleştir
  async processPendingDeletions() {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 30);

    const pendingUsers = await this.prisma.user.findMany({
      where: {
        status: 'PENDING_DELETION',
        deletionRequestedAt: { lte: cutoff },
      },
    });

    for (const user of pendingUsers) {
      await this.prisma.$transaction(async (tx) => {
        // Kişisel verileri anonimleştir
        await tx.profile.update({
          where: { userId: user.id },
          data: {
            firstName: 'Silinmiş',
            lastName: 'Kullanıcı',
            avatarUrl: null,
            iban: null,
            phone: null,
          },
        });

        // Kullanıcı kaydını sil (e-posta da gider)
        await tx.user.update({
          where: { id: user.id },
          data: {
            email: `deleted_${user.id}@deleted.invalid`,
            passwordHash: 'DELETED',
            status: 'DELETED',
          },
        });

        // Push token'ları sil
        await tx.pushToken.deleteMany({ where: { userId: user.id } });
      });
    }

    return { processed: pendingUsers.length };
  }

  async registerPushToken(userId: string, token: string, platform: 'ios' | 'android') {
    return this.prisma.pushToken.upsert({
      where: { token },
      create: { userId, token, platform },
      update: { userId, platform },
    });
  }
}
