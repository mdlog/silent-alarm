# The built app (app/dist, proving keys included) served as static files. deploy.sh builds dist/ next to this file.
FROM caddy:2.10-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY dist /srv
