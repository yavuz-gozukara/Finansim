import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateExpenseDto, UpdateExpenseDto } from './dto/expense.dto';
import { EventsService } from '../events/events.service';

@Injectable()
export class ExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly eventsService: EventsService,
  ) {}

  // ─── Harcama Oluştur ───────────────────────────────────────
  async create(payerId: string, eventId: string, dto: CreateExpenseDto) {
    await this.eventsService.assertMember(payerId, eventId);

    // Katılımcıların hepsinin etkinlik üyesi olduğunu doğrula
    const memberIds = await this.getEventMemberIds(eventId);
    const invalidIds = dto.participantIds.filter((id) => !memberIds.includes(id));
    if (invalidIds.length > 0) {
      throw new BadRequestException('Bazı katılımcılar bu etkinliğin üyesi değil.');
    }

    // Ödeyen katılımcılar arasında değilse ekle
    const participantIds = dto.participantIds.includes(payerId)
      ? dto.participantIds
      : [...dto.participantIds, payerId];

    const { shares, remainder } = this.distributeAmount(
      dto.amountMinorUnits,
      participantIds.length,
    );

    // Artık kuruşları deterministik dağıt: ödeyene ver
    const payerIndex = participantIds.indexOf(payerId);

    return this.prisma.eventExpense.create({
      data: {
        eventId,
        payerId,
        title: dto.title.trim(),
        amountMinorUnits: dto.amountMinorUnits,
        description: dto.description?.trim(),
        participants: {
          create: participantIds.map((userId, index) => ({
            userId,
            shareMinorUnits: index === payerIndex ? shares + (index === payerIndex ? remainder : 0) : shares,
            // Ödeyen kendi payını otomatik kabul eder
            status: userId === payerId ? 'ACCEPTED' : 'PENDING',
            acceptedAt: userId === payerId ? new Date() : null,
          })),
        },
      },
      include: {
        payer: { include: { profile: true } },
        participants: { include: { user: { include: { profile: true } } } },
      },
    });
  }

  // ─── Harcama Listesi ───────────────────────────────────────
  async findAll(userId: string, eventId: string) {
    await this.eventsService.assertMember(userId, eventId);

    return this.prisma.eventExpense.findMany({
      where: { eventId },
      include: {
        payer: { include: { profile: true } },
        participants: {
          include: { user: { include: { profile: true } } },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  // ─── Harcama Detayı ────────────────────────────────────────
  async findOne(userId: string, expenseId: string) {
    const expense = await this.prisma.eventExpense.findUnique({
      where: { id: expenseId },
      include: {
        payer: { include: { profile: true } },
        participants: { include: { user: { include: { profile: true } } } },
      },
    });
    if (!expense) throw new NotFoundException('Harcama bulunamadı.');
    await this.eventsService.assertMember(userId, expense.eventId);
    return expense;
  }

  // ─── Onay ─────────────────────────────────────────────────
  async approve(userId: string, expenseId: string) {
    const participant = await this.getParticipant(userId, expenseId);

    if (participant.status !== 'PENDING') {
      throw new BadRequestException('Bu harcama için zaten onay/red verdiniz.');
    }

    return this.prisma.expenseParticipant.update({
      where: { id: participant.id },
      data: { status: 'ACCEPTED', acceptedAt: new Date() },
    });
  }

  // ─── Red + Zincirleme Yeniden Bölüşüm ────────────────────
  async reject(userId: string, expenseId: string) {
    const participant = await this.getParticipant(userId, expenseId);

    if (participant.status === 'REJECTED') {
      throw new BadRequestException('Bu harcamayı zaten reddettiniz.');
    }

    const expense = await this.prisma.eventExpense.findUnique({
      where: { id: expenseId },
      include: { participants: true },
    });
    if (!expense) throw new NotFoundException('Harcama bulunamadı.');

    if (expense.payerId === userId) {
      throw new ForbiddenException('Ödeyen kişi kendi harcamasını reddedemez.');
    }

    await this.redistributeAfterRejection(expense, userId);

    return { message: 'Harcama reddedildi ve tutar yeniden bölüştürüldü.' };
  }

  // ─── Harcama Düzenleme ─────────────────────────────────────
  async update(userId: string, expenseId: string, dto: UpdateExpenseDto) {
    const expense = await this.prisma.eventExpense.findUnique({
      where: { id: expenseId },
      include: { participants: true },
    });
    if (!expense) throw new NotFoundException('Harcama bulunamadı.');
    if (expense.payerId !== userId) {
      throw new ForbiddenException('Sadece ödeyici harcamayı düzenleyebilir.');
    }

    const newAmount = dto.amountMinorUnits ?? expense.amountMinorUnits;
    const newParticipantIds = dto.participantIds ?? expense.participants.map((p) => p.userId);

    const memberIds = await this.getEventMemberIds(expense.eventId);
    const invalidIds = newParticipantIds.filter((id) => !memberIds.includes(id));
    if (invalidIds.length > 0) {
      throw new BadRequestException('Bazı katılımcılar bu etkinliğin üyesi değil.');
    }

    const participantIds = newParticipantIds.includes(userId)
      ? newParticipantIds
      : [...newParticipantIds, userId];

    const { shares, remainder } = this.distributeAmount(newAmount, participantIds.length);

    await this.prisma.$transaction(async (tx) => {
      // Eski katılımcıları sil
      await tx.expenseParticipant.deleteMany({ where: { expenseId } });

      // Harcamayı güncelle
      await tx.eventExpense.update({
        where: { id: expenseId },
        data: {
          title: dto.title?.trim() ?? expense.title,
          amountMinorUnits: newAmount,
          description: dto.description?.trim() ?? expense.description,
        },
      });

      const payerIndex = participantIds.indexOf(userId);

      // Yeni katılımcıları oluştur (tüm onaylar sıfırlanır)
      await tx.expenseParticipant.createMany({
        data: participantIds.map((pid, index) => ({
          expenseId,
          userId: pid,
          shareMinorUnits: index === payerIndex ? shares + remainder : shares,
          status: pid === userId ? 'ACCEPTED' : 'PENDING',
          acceptedAt: pid === userId ? new Date() : null,
        })),
      });
    });

    return this.findOne(userId, expenseId);
  }

  // ─── Harcama Sil ──────────────────────────────────────────
  async remove(userId: string, expenseId: string) {
    const expense = await this.prisma.eventExpense.findUnique({
      where: { id: expenseId },
    });
    if (!expense) throw new NotFoundException('Harcama bulunamadı.');
    if (expense.payerId !== userId) {
      throw new ForbiddenException('Sadece ödeyici harcamayı silebilir.');
    }

    await this.prisma.eventExpense.delete({ where: { id: expenseId } });
    return { message: 'Harcama silindi.' };
  }

  // ─── Zincirleme Yeniden Bölüşüm Algoritması ──────────────
  private async redistributeAfterRejection(expense: any, rejectingUserId: string) {
    await this.prisma.$transaction(async (tx) => {
      // 1. Reddedeni REJECTED yap
      await tx.expenseParticipant.update({
        where: {
          expenseId_userId: { expenseId: expense.id, userId: rejectingUserId },
        },
        data: { status: 'REJECTED', rejectedAt: new Date() },
      });

      // 2. Kalan aktif katılımcılar (REJECTED olmayanlar)
      const remaining = expense.participants.filter(
        (p: any) => p.userId !== rejectingUserId && p.status !== 'REJECTED',
      );

      if (remaining.length === 0) return; // Sadece ödeyen kaldı, zaten kabul

      // 3. Sadece ödeyen kaldıysa tüm tutar otomatik onaylı
      const nonPayerRemaining = remaining.filter(
        (p: any) => p.userId !== expense.payerId,
      );

      if (nonPayerRemaining.length === 0) {
        // Ödeyen zaten ACCEPTED
        return;
      }

      // 4. Tutarı kalan katılımcılar arasında yeniden böl
      const { shares, remainder } = this.distributeAmount(
        expense.amountMinorUnits,
        remaining.length,
      );

      const payerInRemaining = remaining.find((p: any) => p.userId === expense.payerId);
      const payerIndex = remaining.indexOf(payerInRemaining);

      for (let i = 0; i < remaining.length; i++) {
        const p = remaining[i];
        const newShare = i === payerIndex ? shares + remainder : shares;

        await tx.expenseParticipant.update({
          where: { id: p.id },
          data: {
            shareMinorUnits: newShare,
            // Daha önce ACCEPTED olanların onayı sıfırlanır (ödeyen hariç)
            status: p.userId === expense.payerId ? 'ACCEPTED' : 'PENDING',
            acceptedAt: p.userId === expense.payerId ? p.acceptedAt : null,
          },
        });
      }
    });
  }

  // ─── Integer Bölüşüm (Float yok!) ─────────────────────────
  /**
   * Toplam tutarı n kişiye eşit böler.
   * Artık kuruşlar (remainder) deterministik olarak ödeyene verilir.
   */
  private distributeAmount(
    totalMinorUnits: number,
    count: number,
  ): { shares: number; remainder: number } {
    const shares = Math.floor(totalMinorUnits / count);
    const remainder = totalMinorUnits - shares * count;
    return { shares, remainder };
  }

  // ─── Yardımcı Metotlar ─────────────────────────────────────
  private async getParticipant(userId: string, expenseId: string) {
    const participant = await this.prisma.expenseParticipant.findUnique({
      where: { expenseId_userId: { expenseId, userId } },
    });
    if (!participant) {
      throw new ForbiddenException('Bu harcamada katılımcı değilsiniz.');
    }
    return participant;
  }

  private async getEventMemberIds(eventId: string): Promise<string[]> {
    const members = await this.prisma.eventMember.findMany({
      where: { eventId },
      select: { userId: true },
    });
    return members.map((m) => m.userId);
  }
}
