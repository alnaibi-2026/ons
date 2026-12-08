import { start } from './server.js';

start().catch((error) => {
  console.error('Unable to start Ons:', error.message);
  process.exitCode = 1;
});
