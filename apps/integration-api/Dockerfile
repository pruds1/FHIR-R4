FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages ./packages
COPY apps/integration-api ./apps/integration-api
COPY apps/dashboard/package.json ./apps/dashboard/package.json
COPY apps/epic-mock/package.json ./apps/epic-mock/package.json
RUN npm ci --ignore-scripts
RUN npm run build -w @hl7-fhir/shared-types -w @hl7-fhir/hl7-parser -w @hl7-fhir/fhir-mapper -w @hl7-fhir/test-fixtures \
 && npm run build -w @hl7-fhir/integration-api
ENV NODE_ENV=production
EXPOSE 3000 2575
USER node
CMD ["node", "apps/integration-api/dist/main.js"]
