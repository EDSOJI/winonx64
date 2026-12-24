'use strict';

const { createBridgeServer } = require('./bridgeServer');

const port = Number(process.env.PORT) || 4176;
const host = process.env.HOST || '127.0.0.1';

const { server, service } = createBridgeServer();

service.init().then(() => {
  server.listen(port, host, () => {
    console.log(`WinOnX 64 web bridge listening at http://${host}:${port}`);
  });
}).catch((err) => {
  console.error('Failed to initialize WinOnX 64 service:', err);
  process.exit(1);
});
