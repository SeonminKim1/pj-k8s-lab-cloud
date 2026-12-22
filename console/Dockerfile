# 콘솔 정적 파일을 nginx(비루트)로 낸다. /api는 같은 호스트의 Ingress가 API로 넘긴다(console/CLAUDE.md "API 출처").
FROM node:26-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.29-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
