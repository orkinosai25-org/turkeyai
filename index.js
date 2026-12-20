'use strict';

const { createServer } = require('./src/server');

const port = Number(process.env.PORT || 3000);
const server = createServer();

server.listen(port, () => {
  console.log(`Türkiye Route Planner listening on http://localhost:${port}`);
});
