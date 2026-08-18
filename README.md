# FİNANSİM

Kişisel finans yönetimi + grup etkinlik harcama bölüşümü mobil uygulaması.

## Teknoloji Stack

- **Mobil:** React Native + Expo
- **Backend:** NestJS + TypeScript
- **Veritabanı:** PostgreSQL + Prisma ORM
- **Cache:** Redis
- **Auth:** JWT (access + refresh token)
- **Push:** Firebase Cloud Messaging

## Geliştirme Ortamı Kurulumu

### Gereksinimler
- Node.js 18+
- Docker Desktop
- npm 9+

### Başlatma

```bash
# 1. Veritabanını başlat
docker-compose up -d

# 2. Backend bağımlılıklarını yükle
cd apps/api && npm install

# 3. .env dosyasını oluştur
cp apps/api/.env.example apps/api/.env
# .env içindeki değerleri düzenle

# 4. Prisma migration çalıştır
cd apps/api && npx prisma migrate dev

# 5. Backend'i başlat
npm run api

# 6. Mobile bağımlılıklarını yükle (yeni terminal)
cd apps/mobile && npm install

# 7. Mobile başlat
npm run mobile
```

## Proje Yapısı

```
FİNANSİM/
├── apps/
│   ├── api/          # NestJS Backend
│   └── mobile/       # React Native + Expo
├── docker-compose.yml
└── package.json
```
