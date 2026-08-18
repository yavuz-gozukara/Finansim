import { defineConfig } from 'prisma/config';

export default defineConfig({
  datasource: {
    url: process.env.DATABASE_URL ?? 'postgresql://finansim:finansim_secret@localhost:5432/finansim_db',
  },
});
