import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { handleTool } from './handler.js';

/** Runs the same server functions on your own computer, in `npm run dev` and `npm run preview`. */
export function localFunctions(): Plugin {
  const serve = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const tool = /^\/api\/([a-z]+)$/.exec((req.url ?? '').split('?')[0])?.[1];
    if (!tool) return next();
    if (req.method !== 'POST') { res.statusCode = 405; return res.end(); }
    const left = new AbortController();
    res.on('close', () => left.abort());
    const headers = new Headers(Object.entries(req.headers).filter(([, v]) => typeof v === 'string') as [string, string][]);
    headers.set('x-forwarded-for', req.socket.remoteAddress ?? 'local');
    const response = await handleTool(tool, new Request(`http://${req.headers.host}${req.url}`, {
      method: 'POST', headers, body: Readable.toWeb(req) as ReadableStream, signal: left.signal, duplex: 'half',
    } as RequestInit));
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body as any).on('error', () => res.end()).pipe(res);
    else res.end();
  };
  return {
    name: 'glosilex-local-functions',
    configureServer: server => { server.middlewares.use(serve as any); },
    configurePreviewServer: server => { server.middlewares.use(serve as any); },
  };
}

const KEY_SHAPES = /AIza[\w-]{30,}|sk-ant-[\w-]{10,}|sb_secret_[\w-]{10,}/;
const SECRET_NAMES = ['GEMINI_API_KEY', 'VITE_GEMINI_API_KEY', 'ANTHROPIC_API_KEY', 'SUPABASE_SERVICE_ROLE_KEY'];

/** Stops the build if a secret key ended up in a file visitors download. */
export function noKeysInBundle(env: Record<string, string | undefined>): Plugin {
  return {
    name: 'glosilex-no-keys',
    generateBundle(_options, bundle) {
      for (const [file, item] of Object.entries(bundle)) {
        const code = item.type === 'chunk' ? item.code : String(item.source);
        const name = SECRET_NAMES.find(n => env[n] && env[n]!.length >= 8 && code.includes(env[n]!));
        if (name || KEY_SHAPES.test(code)) this.error(`${file} contains ${name ?? 'something shaped like a secret key'}. The build was stopped.`);
      }
    },
  };
}
