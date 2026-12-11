# Lockdown on Cloudbase (or anywhere with Docker). Listens on port 3000.
# The same image runs the home service (WiZ lamp and socket) when LOCKDOWN_ROLE=home: a background worker on the
# Spectre node, so it updates together with the site.
FROM node:22-alpine
RUN apk add --no-cache python3
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

COPY package*.json ./
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build

ENV NODE_ENV=production PORT=3000 LOCKDOWN_STATE=/tmp/lockdown-home-state.json
EXPOSE 3000
# Migrations at start, not during the build: the database address only exists while the app runs.
CMD ["sh", "-c", "if [ \"$LOCKDOWN_ROLE\" = home ]; then exec python3 -u home/lockdown_home.py; else npx drizzle-kit migrate && exec npx next start -p ${PORT}; fi"]
