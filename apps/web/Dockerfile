FROM node:22-bookworm-slim AS build
WORKDIR /repo
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY e2e/package.json e2e/
RUN npm ci --workspace=apps/web --include-workspace-root
COPY apps/web apps/web
# статическая демонстрация использует те же формулы, что и сервер
COPY apps/api/src/finance/finance.ts apps/api/src/finance/finance.ts
RUN npm run build -w apps/web

FROM nginx:1.31-alpine
# шаблон nginx: переменные окружения подставляются при старте
COPY apps/web/nginx.conf /etc/nginx/templates/default.conf.template
ENV API_UPSTREAM=api:3000
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html
EXPOSE 80
