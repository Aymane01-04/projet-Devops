FROM node:22-alpine AS build
WORKDIR /workspace
COPY package.json ./
COPY package-lock.json ./
COPY apps/web/package.json ./apps/web/package.json
COPY apps/api/package.json ./apps/api/package.json
RUN npm ci --workspace @marketsense/web
RUN npm install --no-save @rolldown/binding-linux-x64-musl@1.3.4 lightningcss-linux-x64-musl@1.33.0
COPY apps/web ./apps/web
RUN npm run build --workspace @marketsense/web

FROM nginxinc/nginx-unprivileged:1.27-alpine
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /workspace/apps/web/dist /usr/share/nginx/html
EXPOSE 8080
