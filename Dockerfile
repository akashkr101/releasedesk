FROM node:26-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG VITE_GITHUB_REPOSITORY=
ARG VITE_GITHUB_API_MODE=public
ENV VITE_GITHUB_REPOSITORY=$VITE_GITHUB_REPOSITORY
ENV VITE_GITHUB_API_MODE=$VITE_GITHUB_API_MODE
RUN npm run build

FROM nginxinc/nginx-unprivileged:stable-alpine
USER root
RUN apk upgrade --no-cache
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
USER 101
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1