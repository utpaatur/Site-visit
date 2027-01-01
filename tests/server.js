// A small copy of GitHub Pages for the tests: serves this repo under /site-visit/.
// "replace" swaps or adds files, so a test can publish a new version or a new checklist.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png',
};

export async function startServer(replace = {}) {
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname.replace('/site-visit/', '') || 'index.html';
    try {
      const body = replace[path] ?? await readFile(new URL(`../${path}`, import.meta.url));
      response.writeHead(200, { 'content-type': TYPES[extname(path)], 'cache-control': 'max-age=600' }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, 'localhost', resolve));
  return {
    url: `http://localhost:${server.address().port}/site-visit/`,
    replace,
    stop: () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }),
  };
}
