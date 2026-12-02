FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages ./packages
COPY apps/integration-api/package.json ./apps/integration-api/package.json
COPY apps/dashboard/package.json ./apps/dashboard/package.json
COPY apps/epic-mock ./apps/epic-mock
RUN npm ci --ignore-scripts
RUN npm run build -w @hl7-fhir/epic-mock
ENV PORT=4100
EXPOSE 4100
USER node
CMD ["node", "apps/epic-mock/dist/main.js"]
