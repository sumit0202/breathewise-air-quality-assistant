FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json ./
COPY public ./public
COPY scripts ./scripts
COPY src ./src
RUN node scripts/build.ts
USER node
EXPOSE 8080
CMD ["node", "src/server/index.ts"]
