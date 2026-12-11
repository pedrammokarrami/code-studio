import { createApp } from './app.js';

const port = Number(process.env.PORT || 3000);
const { server } = await createApp();

server.listen(port, '0.0.0.0', () => {
  console.log(`{{APP_NAME}} listening on http://0.0.0.0:${port}`);
});
