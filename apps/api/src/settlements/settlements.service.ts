import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { EventsService } from '../events/events.service';

export interface NetBalance {
  userId: string;
  netMinorUnits: number; // pozitif = alacaklı, negatif = borçlu
}

export interface SettlementSuggestion {
  debtorId: string;
  creditorId: string;
  amountMinorUnits: number;
}

@Injectable()
export class SettlementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly eventsService: EventsService,
  ) {}

  // ─── Net Bakiye Hesapla + Greedy Minimize ─────────────────
  async calculateSettlements(userId: string, eventId: string) {
    await this.eventsService.assertMember(userId, eventId);

    // Tüm ACCEPTED katılımcı payları
    const participants = await this.prisma.expenseParticipant.findMany({
      where: {
        status: 'ACCEPTED',
        expense: { eventId },
      },
      include: { expense: { select: { payerId: true, amountMinorUnits: true } } },
    });

    // Tüm etkinlik üyeleri
    const members = await this.prisma.eventMember.findMany({
      where: { eventId },
      select: { userId: true },
    });

    // Net bakiye hesapla
    const balanceMap = new Map<string, number>();
    for (const m of members) balanceMap.set(m.userId, 0);

    for (const p of participants) {
      const payerId = p.expense.payerId;
      // Ödeyen bu tutarı verdi (alacaklı konumunda)
      balanceMap.set(payerId, (balanceMap.get(payerId) ?? 0) + p.shareMinorUnits);
      // Katılımcı bu payı borçlu
      balanceMap.set(p.userId, (balanceMap.get(p.userId) ?? 0) - p.shareMinorUnits);
    }

    // Ödeyen hem öder hem payını alır → net: diğerlerinin payı
    // Ödeyen kendi payını harcamasından zaten çıkarıyoruz
    // Gerçek net: ödeyen => +toplam - kendi_payı, katılımcı => -kendi_payı
    // Yukarıdaki hesap zaten bunu yapıyor (ödeyen kendi payını da alacaklı sayıyor,
    // sonra katılımcı olarak kendi payını çıkarıyor → net = diğer paylar toplamı)

    const balances: NetBalance[] = [];
    for (const [userId, net] of balanceMap.entries()) {
      if (net !== 0) balances.push({ userId, netMinorUnits: net });
    }

    const suggestions = this.greedyMinimizeDebts(balances);

    // Mevcut settlement kayıtlarını da getir
    const existingSettlements = await this.prisma.settlement.findMany({
      where: {
        eventId,
        status: { in: ['PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED'] },
      },
      include: {
        debtor: { include: { profile: true } },
        creditor: { include: { profile: true } },
      },
    });

    return {
      suggestions,
      existingSettlements,
      balances: Array.from(balanceMap.entries()).map(([userId, net]) => ({
        userId,
        netMinorUnits: net,
      })),
    };
  }

  // ─── Greedy Borç Minimizasyonu O(n log n) ─────────────────
  private greedyMinimizeDebts(balances: NetBalance[]): SettlementSuggestion[] {
    const suggestions: SettlementSuggestion[] = [];

    // Borçlular (negatif) ve alacaklılar (pozitif)
    const debtors = balances
      .filter((b) => b.netMinorUnits < 0)
      .map((b) => ({ ...b, amount: -b.netMinorUnits }))
      .sort((a, b) => b.amount - a.amount); // Büyükten küçüğe

    const creditors = balances
      .filter((b) => b.netMinorUnits > 0)
      .map((b) => ({ ...b, amount: b.netMinorUnits }))
      .sort((a, b) => b.amount - a.amount); // Büyükten küçüğe

    let i = 0;
    let j = 0;

    while (i < debtors.length && j < creditors.length) {
      const debtor = debtors[i];
      const creditor = creditors[j];

      const transfer = Math.min(debtor.amount, creditor.amount);

      if (transfer > 0) {
        suggestions.push({
          debtorId: debtor.userId,
          creditorId: creditor.userId,
          amountMinorUnits: transfer,
        });
      }

      debtor.amount -= transfer;
      creditor.amount -= transfer;

      if (debtor.amount === 0) i++;
      if (creditor.amount === 0) j++;
    }

    return suggestions;
  }

  // ─── "Ödedim" İşaretleme ──────────────────────────────────
  async markAsPaid(debtorId: string, eventId: string, creditorId: string, amountMinorUnits: number) {
    await this.eventsService.assertMember(debtorId, eventId);

    // Mevcut kayıt varsa güncelle, yoksa oluştur
    const existing = await this.prisma.settlement.findFirst({
      where: {
        eventId,
        debtorId,
        creditorId,
        status: 'PENDING_PAYMENT',
      },
    });

    if (existing) {
      return this.prisma.settlement.update({
        where: { id: existing.id },
        data: { status: 'PENDING_CONFIRMATION', paidAt: new Date() },
        include: {
          debtor: { include: { profile: true } },
          creditor: { include: { profile: true } },
        },
      });
    }

    return this.prisma.settlement.create({
      data: {
        eventId,
        debtorId,
        creditorId,
        amountMinorUnits,
        status: 'PENDING_CONFIRMATION',
        paidAt: new Date(),
      },
      include: {
        debtor: { include: { profile: true } },
        creditor: { include: { profile: true } },
      },
    });
  }

  // ─── "Aldım" Onayı ────────────────────────────────────────
  async confirmPayment(creditorId: string, settlementId: string) {
    const settlement = await this.getSettlement(settlementId);

    if (settlement.creditorId !== creditorId) {
      throw new ForbiddenException('Sadece alacaklı ödemeyi onaylayabilir.');
    }

    if (settlement.status !== 'PENDING_CONFIRMATION') {
      throw new BadRequestException('Bu settlement onay beklemiyordur.');
    }

    return this.prisma.settlement.update({
      where: { id: settlementId },
      data: { status: 'CONFIRMED', confirmedAt: new Date() },
      include: {
        debtor: { include: { profile: true } },
        creditor: { include: { profile: true } },
      },
    });
  }

  // ─── Alacaklı Red ────────────────────────────────────────
  async rejectPayment(creditorId: string, settlementId: string) {
    const settlement = await this.getSettlement(settlementId);

    if (settlement.creditorId !== creditorId) {
      throw new ForbiddenException('Sadece alacaklı ödemeyi reddedebilir.');
    }

    if (settlement.status !== 'PENDING_CONFIRMATION') {
      throw new BadRequestException('Bu settlement onay beklemiyordur.');
    }

    return this.prisma.settlement.update({
      where: { id: settlementId },
      data: { status: 'PENDING_PAYMENT', paidAt: null },
      include: {
        debtor: { include: { profile: true } },
        creditor: { include: { profile: true } },
      },
    });
  }

  // ─── Yardımcı ─────────────────────────────────────────────
  private async getSettlement(settlementId: string) {
    const settlement = await this.prisma.settlement.findUnique({
      where: { id: settlementId },
      include: {
        debtor: { include: { profile: true } },
        creditor: { include: { profile: true } },
      },
    });
    if (!settlement) throw new NotFoundException('Settlement kaydı bulunamadı.');
    return settlement;
  }
}
