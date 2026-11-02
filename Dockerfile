# Imagen de producción de la web de OFFCUT: compila Angular y la sirve con Caddy,
# que además reenvía /api al backend y obtiene el certificado HTTPS automáticamente.
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npx ng build --configuration production

FROM caddy:2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist/offcut-frontend/browser /srv
