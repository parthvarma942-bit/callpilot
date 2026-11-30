FROM node:20-alpine
WORKDIR /app
# The app has zero npm dependencies, so there is nothing to install.
COPY package.json ./
COPY src ./src
COPY public ./public
COPY config ./config
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s CMD wget -qO- http://localhost:3000/api/health || exit 1
CMD ["node", "src/server.js"]
