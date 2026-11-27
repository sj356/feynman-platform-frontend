# 前端 Dockerfile —— 多阶段构建
# ---------- 阶段 1：构建阶段（builder） ----------
FROM node:20-bookworm-slim AS builder

WORKDIR /app

# 先拷贝依赖清单，利用层缓存
COPY package*.json ./
RUN npm install

# 拷贝前端源码并打包
COPY . .
RUN npm run build

# ---------- 阶段 2：生产阶段（Nginx 托管静态文件） ----------
FROM nginx:stable-alpine

# 用自定义 Nginx 配置替换默认配置（含 /api 反向代理到后端）
COPY nginx.conf /etc/nginx/conf.d/default.conf

# 从构建阶段拷贝打包好的静态资源到 Nginx Web 根目录
COPY --from=builder /app/dist /usr/share/nginx/html

# Nginx 默认 Web 端口
EXPOSE 80

# 前台启动 Nginx
CMD ["nginx", "-g", "daemon off;"]
