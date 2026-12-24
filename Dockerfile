FROM node:22-alpine
WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev

COPY . .
RUN npm install --no-save vite @vitejs/plugin-react && npm run build && rm -rf node_modules/vite node_modules/@vitejs

EXPOSE 3000
ENV NODE_ENV=production
ENV PORT=3000
CMD ["node", "server/index.js"]
