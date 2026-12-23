import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { applyCorsHeaders } from './server/authMiddleware';
import { createControlTowerRouter } from './server/controlTower';
import { createLocalAuthRouter } from './server/localAuthRoutes';
import { createMailRouter } from './server/mailService';
import { createOcrRouter } from './server/ocrService';
import { createZebraBridgeRouter } from './server/zebraBridge';

const BASE_PATH = '/Kapi-HTTPS-PwA';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  const port = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  app.use(express.json({ limit: '8mb' }));

  const corsGuard: express.RequestHandler = (req, res, next) => {
    if (applyCorsHeaders(req, res, 'X-Zebra-Token')) {
      next();
    }
  };

  app.use('/api', corsGuard);
  app.use(`${BASE_PATH}/api`, corsGuard);

  const localAuthRouter = createLocalAuthRouter();
  const ocrRouter = createOcrRouter();
  const mailRouter = createMailRouter();
  const zebraBridgeRouter = createZebraBridgeRouter();
  const controlTowerRouter = createControlTowerRouter();

  // API serwera WMS (logowanie login/hasło, OCR proxy Gemini, Mail IMAP/SMTP TLS, Zebra TCP 9100 bridge, Control Tower)
  app.use('/api/local-auth', localAuthRouter);
  app.use('/api/ocr', ocrRouter);
  app.use('/api/mail', mailRouter);
  app.use('/api/zebra-local', zebraBridgeRouter);
  app.use('/api/tower', controlTowerRouter);

  // Obsługa prefiksu bazowego /Kapi-HTTPS-PwA/api/* z PWA
  app.use(`${BASE_PATH}/api/local-auth`, localAuthRouter);
  app.use(`${BASE_PATH}/api/ocr`, ocrRouter);
  app.use(`${BASE_PATH}/api/mail`, mailRouter);
  app.use(`${BASE_PATH}/api/zebra-local`, zebraBridgeRouter);
  app.use(`${BASE_PATH}/api/tower`, controlTowerRouter);

  app.get(['/api/health', `${BASE_PATH}/api/health`], (_req, res) => {
    res.json({ ok: true, service: 'KapiKluska WMS Backend', isProd });
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(BASE_PATH, express.static(distDir));
    app.get('/', (_req, res) => {
      res.redirect(302, `${BASE_PATH}/`);
    });
    app.get(`${BASE_PATH}/*`, (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Brak zbudowanej aplikacji dist/index.html.');
      }
    });
  }

  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`[WMS Server] Nasłuchiwanie na http://0.0.0.0:${port}${BASE_PATH}/`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

void startServer();
