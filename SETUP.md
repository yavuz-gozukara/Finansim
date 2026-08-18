# Prisma Migration Kılavuzu

## Gereksinimler

1. **Docker Desktop** kurulu ve çalışıyor olmalı
2. `.env` dosyası `apps/api/.env` yolunda mevcut olmalı

## Adımlar

### 1. Veritabanını Başlat

```bash
# Proje kökünden (FİNANSİM/)
docker compose up -d

# PostgreSQL'in hazır olmasını bekle (10-20 saniye)
```

### 2. Migration Oluştur ve Uygula

```bash
cd apps/api

# İlk migration
npx prisma migrate dev --name init

# Migration'lar uygulandı mı kontrol et
npx prisma migrate status
```

### 3. Backend Başlat

```bash
cd apps/api
npm run start:dev
```

Backend şu adreste çalışır: http://localhost:3000/api/v1

### 4. Mobile Başlat (Yeni terminal)

```bash
# apps/mobile/.env dosyası oluştur
# API_URL=http://<BILGISAYAR-IP>:3000/api/v1

cd apps/mobile
npm start
```

Expo QR kodu telefonunuzla tarayarak uygulamayı açın.

## Sorun Giderme

**PostgreSQL bağlanamıyor:**
```bash
docker compose logs postgres
```

**Prisma migration hatası:**
```bash
npx prisma migrate reset  # TÜM VERİYİ SİLER!
npx prisma migrate dev --name init
```

**Prisma Studio (görsel DB yönetimi):**
```bash
cd apps/api
npx prisma studio
```
