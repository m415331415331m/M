import zlib from 'node:zlib';
import type { NextFunction, Request, Response } from 'express';

const COMPRESSIBLE_CONTENT_TYPE_RE =
  /^(text\/|application\/(json|javascript|xml|x-javascript|wasm)|image\/svg\+xml)/i;

function selectEncoding(acceptEncodingHeader: string | string[] | undefined): 'br' | 'gzip' | null {
  const raw = Array.isArray(acceptEncodingHeader)
    ? acceptEncodingHeader.join(',')
    : String(acceptEncodingHeader || '');
  const lower = raw.toLowerCase();
  if (!lower) return null;
  if (/\bbr\b/.test(lower)) return 'br';
  if (/\bgzip\b/.test(lower)) return 'gzip';
  return null;
}

function appendVaryAcceptEncoding(res: Response): void {
  const current = res.getHeader('Vary');
  if (!current) {
    res.setHeader('Vary', 'Accept-Encoding');
    return;
  }
  const value = Array.isArray(current) ? current.join(', ') : String(current);
  if (!/\baccept-encoding\b/i.test(value)) {
    res.setHeader('Vary', `${value}, Accept-Encoding`);
  }
}

export function createCompressionMiddleware(minBytes = 1024) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.method === 'HEAD' || req.method === 'OPTIONS') {
      next();
      return;
    }

    const encoding = selectEncoding(req.headers['accept-encoding']);
    if (!encoding) {
      next();
      return;
    }

    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    let decided = false;
    let compressor: zlib.BrotliCompress | zlib.Gzip | null = null;
    let ended = false;

    const cleanupOnClose = () => {
      if (compressor && !compressor.destroyed) {
        compressor.destroy();
      }
    };
    res.on('close', cleanupOnClose);

    const initCompressorIfEligible = (firstChunkSize: number | null): void => {
      if (decided) return;
      decided = true;

      if (res.headersSent) return;
      if (res.statusCode < 200 || res.statusCode >= 300 || res.statusCode === 204 || res.statusCode === 206) {
        return;
      }
      if (res.getHeader('Content-Encoding') || res.getHeader('Content-Range')) {
        return;
      }

      const contentType = String(res.getHeader('Content-Type') || '');
      if (/^text\/event-stream/i.test(contentType) || !COMPRESSIBLE_CONTENT_TYPE_RE.test(contentType)) {
        return;
      }

      const headerLenRaw = res.getHeader('Content-Length');
      const headerLen = headerLenRaw !== undefined ? Number(headerLenRaw) : NaN;
      if (Number.isFinite(headerLen) && headerLen < minBytes) {
        return;
      }
      if (!Number.isFinite(headerLen) && firstChunkSize !== null && firstChunkSize < minBytes) {
        return;
      }

      res.removeHeader('Content-Length');
      res.setHeader('Content-Encoding', encoding);
      appendVaryAcceptEncoding(res);

      compressor =
        encoding === 'br'
          ? zlib.createBrotliCompress({
              params: {
                [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
              },
            })
          : zlib.createGzip({ level: 6 });

      compressor.on('data', (compressedChunk: Buffer) => {
        origWrite(compressedChunk);
      });
      compressor.on('end', () => {
        origEnd();
      });
      compressor.on('error', () => {
        if (!ended) {
          ended = true;
          origEnd();
        }
      });
    };

    const toBuffer = (chunk: unknown, chunkEncoding?: BufferEncoding): Buffer => {
      if (Buffer.isBuffer(chunk)) return chunk;
      if (chunk instanceof Uint8Array) return Buffer.from(chunk);
      return Buffer.from(String(chunk), chunkEncoding);
    };

    res.write = ((chunk: unknown, encodingOrCb?: BufferEncoding | ((err?: Error | null) => void), cb?: (err?: Error | null) => void) => {
      const bufEncoding = typeof encodingOrCb === 'string' ? encodingOrCb : undefined;
      const callback = typeof encodingOrCb === 'function' ? encodingOrCb : cb;

      if (!decided) {
        initCompressorIfEligible(null);
      }
      if (!compressor) {
        return origWrite(chunk as string | Uint8Array, bufEncoding as BufferEncoding, callback);
      }
      const buf = toBuffer(chunk, bufEncoding);
      return compressor.write(buf, callback);
    }) as typeof res.write;

    res.end = ((chunk?: unknown, encodingOrCb?: BufferEncoding | (() => void), cb?: () => void) => {
      const bufEncoding = typeof encodingOrCb === 'string' ? encodingOrCb : undefined;
      const callback = typeof encodingOrCb === 'function' ? encodingOrCb : cb;

      if (ended) return res;
      ended = true;

      if (!decided) {
        const len =
          chunk !== undefined && chunk !== null && typeof chunk !== 'function'
            ? Buffer.byteLength(toBuffer(chunk, bufEncoding))
            : 0;
        initCompressorIfEligible(len);
      }

      if (!compressor) {
        if (chunk !== undefined && typeof chunk !== 'function') {
          return origEnd(chunk as string | Uint8Array, bufEncoding as BufferEncoding, callback);
        }
        return origEnd(callback);
      }

      if (callback) {
        compressor.once('end', callback);
      }

      if (chunk !== undefined && chunk !== null && typeof chunk !== 'function') {
        compressor.end(toBuffer(chunk, bufEncoding));
      } else {
        compressor.end();
      }
      return res;
    }) as typeof res.end;

    next();
  };
}
