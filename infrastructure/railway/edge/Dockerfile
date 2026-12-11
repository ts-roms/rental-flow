# The one public address of RentFlow on Railway: pages and API under one host,
# so the sign-in cookies are never cross-site. Railway ends TLS before this.
FROM caddy:2.10-alpine
COPY infrastructure/railway/edge/Caddyfile /etc/caddy/Caddyfile
