/**
 * Copyright (c) Facebook, Inc. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import {describe, expect, it, vi, beforeEach} from 'vitest';
import serveHandler from 'serve-handler';
import {createServeRequestHandler} from '../serve';
import type {IncomingMessage, ServerResponse} from 'http';

vi.mock('serve-handler', () => ({default: vi.fn()}));

function createMockResponse() {
  const res = {
    headersSent: false,
    writableEnded: false,
    statusCode: 200,
    writeHead: vi.fn(function writeHead(this: typeof res, code: number) {
      this.statusCode = code;
      this.headersSent = true;
      return this;
    }),
    end: vi.fn(function end(this: typeof res) {
      this.writableEnded = true;
      return this;
    }),
    destroy: vi.fn(),
  };
  return res as unknown as ServerResponse & typeof res;
}

function createMockRequest(url: string) {
  return {url} as IncomingMessage;
}

describe('createServeRequestHandler', () => {
  const handler = createServeRequestHandler({
    baseUrl: '/',
    trailingSlash: undefined,
    outDir: '/build',
  });

  beforeEach(() => {
    vi.mocked(serveHandler).mockReset();
  });

  it('forwards normal requests to serve-handler', async () => {
    vi.mocked(serveHandler).mockResolvedValue(undefined as never);
    const req = createMockRequest('/docs/intro');
    const res = createMockResponse();

    handler(req, res);
    await vi.waitFor(() => expect(serveHandler).toHaveBeenCalledTimes(1));

    expect(serveHandler).toHaveBeenCalledWith(
      req,
      res,
      expect.objectContaining({public: '/build', cleanUrls: true}),
    );
    expect(res.destroy).not.toHaveBeenCalled();
  });

  // A file with a non-ASCII name can make serve-handler throw while building a
  // response header, which used to crash the whole serve process.
  // See https://github.com/facebook/docusaurus/issues/10665
  it('responds with 500 instead of crashing when serve-handler rejects', async () => {
    vi.mocked(serveHandler).mockRejectedValue(
      new TypeError('Invalid character in header content'),
    );
    const req = createMockRequest('/img/file_%C3%A4.png');
    const res = createMockResponse();

    handler(req, res);
    await vi.waitFor(() => expect(res.end).toHaveBeenCalled());

    expect(res.writeHead).toHaveBeenCalledWith(500);
    expect(res.destroy).not.toHaveBeenCalled();
  });

  it('drops the connection when the response is already committed', async () => {
    vi.mocked(serveHandler).mockRejectedValue(new Error('boom'));
    const req = createMockRequest('/img/file.png');
    const res = createMockResponse();
    // Simulate a response whose headers were already (partially) sent.
    res.headersSent = true;

    handler(req, res);
    await vi.waitFor(() => expect(res.destroy).toHaveBeenCalled());

    expect(res.writeHead).not.toHaveBeenCalledWith(500);
  });
});
