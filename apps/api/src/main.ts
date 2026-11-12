import 'reflect-metadata';
import { createApp } from './app.factory.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const app = await createApp();
await app.listen(config.PORT, '0.0.0.0');
