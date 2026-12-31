import { handleTool } from '../server/handler.js';

export const config = { maxDuration: 300 };

export const POST = (request: Request) => handleTool('contracts', request);
