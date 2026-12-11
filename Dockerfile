# Lockdown on Cloudbase (or anywhere with Docker). Listens on port 3000.
FROM node:22-alpine
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

COPY package*.json ./
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build

ENV NODE_ENV=production PORT=3000
EXPOSE 3000
# Migrations at start, not during the build: the database address only exists while the app runs.
CMD ["sh", "-c", "npx drizzle-kit migrate && npx next start -p ${PORT}"]
