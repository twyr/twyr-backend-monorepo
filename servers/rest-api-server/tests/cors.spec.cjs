const assert = require('node:assert/strict');
const http = require('node:http');
const { EventEmitter } = require('node:events');

// Load koa-redis's global runtime before Mocha snapshots globals for leak checks.
require('koa-redis');

const localhostOrigin = 'http://localhost:8083';
const localhostCors = { CORS_ALLOWED_ORIGINS: [localhostOrigin] };

async function withApi(configuration, verify, messages) {
	const previousEnvironment = global.serverEnvironment;
	const createServer = http.createServer;
	let server;
	let factory;
	let authenticationCalls = 0;
	global.serverEnvironment = 'production';

	try {
		factory = (await import('../source/ingress_surfaces/rest_api/index.js'))
			.default;
		const passthrough = async (ctxt, next) => {
			authenticationCalls++;
			await next();
		};
		const repositories = {
			Cache: new EventEmitter(),
			Auth: {
				initialize: () => passthrough,
				session: () => passthrough
			},
			MessageI18N: messages ?? {
				supportedLocales: ['en-IN'],
				async translate(code) {
					return code;
				}
			},
			Audit: { publish() {} },
			Logger: { debug() {}, error() {} }
		};
		const api = await factory.createInstances(
			{ SERVER_PORT: 0, ...configuration },
			{
				async resolve(name) {
					// eslint-disable-next-line security/detect-object-injection
					return repositories[name];
				}
			}
		);
		api.routers.get('v1').get('/cors-check', (ctxt) => {
			ctxt.body = { ok: true };
		});
		api.routers.get('v1').get('/cors-error', () => {
			const error = new Error('Unauthorized');
			error.status = 401;
			throw error;
		});
		http.createServer = (...args) => {
			server = createServer(...args);
			return server;
		};
		await api.start();
		http.createServer = createServer;
		await verify({
			url: `http://127.0.0.1:${server.address().port}/api/v1`,
			authenticationCalls: () => authenticationCalls,
			routers: api.routers
		});
	} finally {
		http.createServer = createServer;
		await factory?.destroyInstances();
		if (previousEnvironment === undefined) {
			delete global.serverEnvironment;
		} else {
			global.serverEnvironment = previousEnvironment;
		}
	}
}

describe('REST API CORS', function () {
	it('answers localhost preflights before authentication with requested headers and methods', async function () {
		await withApi(localhostCors, async ({ url, authenticationCalls }) => {
			const response = await fetch(`${url}/cors-check`, {
				method: 'OPTIONS',
				headers: {
					Origin: localhostOrigin,
					'Access-Control-Request-Method': 'POST',
					'Access-Control-Request-Headers':
						'content-type,authorization,x-request-id'
				}
			});
			assert.equal(response.status, 204);
			assert.equal(
				response.headers.get('access-control-allow-origin'),
				localhostOrigin
			);
			assert.equal(
				response.headers.get('access-control-allow-credentials'),
				'true'
			);
			assert.match(
				response.headers.get('access-control-allow-methods'),
				/POST/
			);
			assert.equal(
				response.headers.get('access-control-allow-headers'),
				'content-type,authorization,x-request-id'
			);
			assert.equal(authenticationCalls(), 0);
		});
	});

	it('allows credentialed localhost responses and exposes the request id', async function () {
		await withApi(localhostCors, async ({ url }) => {
			const response = await fetch(`${url}/cors-check`, {
				headers: { Origin: localhostOrigin }
			});
			assert.equal(response.status, 200);
			assert.equal(
				response.headers.get('access-control-allow-origin'),
				localhostOrigin
			);
			assert.equal(
				response.headers.get('access-control-allow-credentials'),
				'true'
			);
			assert.match(response.headers.get('vary'), /Origin/i);
			assert.match(
				response.headers.get('access-control-expose-headers'),
				/X-Request-Id/i
			);
			assert.ok(response.headers.get('x-request-id'));
			assert.deepEqual(await response.json(), { ok: true });
		});
	});

	it('preserves credentialed CORS headers on localized authentication errors', async function () {
		await withApi(localhostCors, async ({ url }) => {
			const response = await fetch(`${url}/cors-error`, {
				headers: { Origin: localhostOrigin }
			});
			assert.equal(response.status, 401);
			assert.equal(
				response.headers.get('access-control-allow-origin'),
				localhostOrigin
			);
			assert.equal(
				response.headers.get('access-control-allow-credentials'),
				'true'
			);
			assert.equal((await response.json()).statusCode, 401);
		});
	});

	for (const origin of [
		'https://untrusted.example',
		'http://localhost:8084',
		'http://localhost.evil.example:8083',
		'null'
	]) {
		it(`does not grant CORS access to ${origin} on preflights, successes or errors`, async function () {
			await withApi(localhostCors, async ({ url }) => {
				for (const path of ['cors-check', 'cors-error']) {
					const response = await fetch(`${url}/${path}`, {
						headers: { Origin: origin }
					});
					assert.equal(
						response.headers.get('access-control-allow-origin'),
						null
					);
					assert.equal(
						response.headers.get(
							'access-control-allow-credentials'
						),
						null
					);
					await response.arrayBuffer();
				}
				const response = await fetch(`${url}/cors-check`, {
					method: 'OPTIONS',
					headers: {
						Origin: origin,
						'Access-Control-Request-Method': 'POST'
					}
				});
				assert.equal(
					response.headers.get('access-control-allow-origin'),
					null
				);
				await response.arrayBuffer();
			});
		});
	}

	it('allows only origins in the configured allowlist', async function () {
		const origin = 'https://frontend.example';
		await withApi({ CORS_ALLOWED_ORIGINS: [origin] }, async ({ url }) => {
			const response = await fetch(`${url}/cors-check`, {
				headers: { Origin: origin }
			});
			assert.equal(response.status, 200);
			assert.equal(
				response.headers.get('access-control-allow-origin'),
				origin
			);
			await response.arrayBuffer();
			const localhostResponse = await fetch(`${url}/cors-check`, {
				headers: { Origin: localhostOrigin }
			});
			assert.equal(
				localhostResponse.headers.get('access-control-allow-origin'),
				null
			);
			await localhostResponse.arrayBuffer();
		});
	});

	for (const [label, configuration] of [
		['missing', {}],
		['empty', { CORS_ALLOWED_ORIGINS: [] }]
	]) {
		it(`does not grant CORS access when the allowlist is ${label}`, async function () {
			await withApi(configuration, async ({ url }) => {
				for (const origin of [
					localhostOrigin,
					'https://untrusted.example'
				]) {
					for (const path of ['cors-check', 'cors-error']) {
						const response = await fetch(`${url}/${path}`, {
							headers: { Origin: origin }
						});
						assert.equal(
							response.status,
							path === 'cors-check' ? 200 : 401
						);
						assert.equal(
							response.headers.get('access-control-allow-origin'),
							null
						);
						assert.equal(
							response.headers.get(
								'access-control-allow-credentials'
							),
							null
						);
						await response.arrayBuffer();
					}
					const response = await fetch(`${url}/cors-check`, {
						method: 'OPTIONS',
						headers: {
							Origin: origin,
							'Access-Control-Request-Method': 'POST'
						}
					});
					assert.equal(
						response.headers.get('access-control-allow-origin'),
						null
					);
					assert.equal(
						response.headers.get(
							'access-control-allow-credentials'
						),
						null
					);
					await response.arrayBuffer();
				}
			});
		});
	}

	it('leaves requests without an Origin header working without CORS headers', async function () {
		await withApi(localhostCors, async ({ url }) => {
			const response = await fetch(`${url}/cors-check`);
			assert.equal(response.status, 200);
			assert.equal(
				response.headers.get('access-control-allow-origin'),
				null
			);
			assert.deepEqual(await response.json(), { ok: true });
		});
	});
});

describe('REST ingress failures', function () {
	async function problem(url, options, status, message) {
		const response = await fetch(url, {
			...options,
			headers: { Origin: localhostOrigin, ...options.headers }
		});
		assert.equal(response.status, status);
		assert.match(
			response.headers.get('content-type'),
			/^application\/problem\+json/
		);
		assert.equal(
			response.headers.get('access-control-allow-origin'),
			localhostOrigin
		);
		assert.equal(response.headers.get('cache-control'), 'no-store');
		assert.equal(response.headers.get('content-language'), 'en-IN');
		const body = await response.json();
		assert.ok(body.requestId);
		assert.equal(body.requestId, response.headers.get('x-request-id'));
		assert.equal(body.statusCode, status);
		assert.match(body.message, message);
		assert.doesNotMatch(
			JSON.stringify(body),
			/private|SyntaxError|EVASERVER|UNKNOWN_ERROR/
		);
		return { body, headers: response.headers };
	}

	it('rejects invalid, oversized and unsupported bodies before invoking a surface', async function () {
		await withApi(
			{ ...localhostCors, MAX_PAYLOAD_SIZE: '16b' },
			async ({ url, routers }) => {
				let calls = 0;
				routers.get('v1').post('/parse', (ctx) => {
					calls++;
					ctx.body = { received: ctx.request.body };
				});
				for (const [type, body, status, message] of [
					['application/json', '{"private":', 400, /request/i],
					['application/vnd.api+json', '{', 400, /request/i],
					[
						'application/json',
						JSON.stringify({ private: '123456789' }),
						413,
						/too large/i
					],
					['text/plain', 'private'.repeat(4), 413, /too large/i],
					['application/octet-stream', 'private', 415, /format/i]
				]) {
					await problem(
						url + '/parse',
						{
							method: 'POST',
							headers: { 'Content-Type': type },
							body
						},
						status,
						message
					);
				}
				for (const [encoding, status, message] of [
					['gzip', 400, /request/i],
					['unsupported', 415, /format/i]
				]) {
					await problem(
						url + '/parse',
						{
							method: 'POST',
							headers: {
								'Content-Type': 'application/json',
								'Content-Encoding': encoding
							},
							body: 'private'
						},
						status,
						message
					);
				}
				assert.equal(calls, 0);
				for (const [type, body, expected] of [
					['application/json', '{}', {}],
					['application/vnd.api+json', '{"id":1}', { id: 1 }],
					['text/plain', 'ok', 'ok'],
					['application/xml', '<ok/>', '<ok/>']
				]) {
					const response = await fetch(url + '/parse', {
						method: 'POST',
						headers: { 'Content-Type': type },
						body
					});
					assert.deepEqual(await response.json(), {
						received: expected
					});
				}
				assert.equal(calls, 4);
			}
		);
	});

	it('translates REST failures using the selected locale and never looks up a rejected language', async function () {
		const lookups = [];
		const messages = {
			supportedLocales: ['en-IN', 'hi-IN'],
			async translate(code, locale) {
				lookups.push([code, locale]);
				return locale === 'hi-IN'
					? 'हमें आपके द्वारा माँगी गई जानकारी नहीं मिली।'
					: 'Please choose another language.';
			}
		};
		await withApi(
			localhostCors,
			async ({ url }) => {
				const response = await fetch(url + '/missing?lang=hi-IN');
				assert.equal(response.status, 404);
				assert.equal(response.headers.get('content-language'), 'hi-IN');
				assert.equal(
					(await response.json()).message,
					'हमें आपके द्वारा माँगी गई जानकारी नहीं मिली।'
				);
				await problem(
					url + '/cors-check?lang=private',
					{},
					406,
					/choose another language/i
				);
				assert.deepEqual(lookups, [
					['REST::ROUTE_NOT_FOUND', 'hi-IN'],
					['REST::UNSUPPORTED_LOCALE', 'en-IN']
				]);
			},
			messages
		);
	});

	it('returns a safe locale error and retains the legacy field', async function () {
		await withApi(localhostCors, async ({ url }) => {
			const { body } = await problem(
				url + '/cors-check?lang=private',
				{},
				406,
				/language/i
			);
			assert.equal(body.error, body.message);
		});
	});

	it('formats router failures across versions without changing Allow, OPTIONS, HEAD or explicit bodies', async function () {
		await withApi(
			{ ...localhostCors, MAX_API_VERSION: 2 },
			async ({ url, routers }) => {
				routers.get('v2').get('/found', (ctx) => {
					ctx.body = { ok: true };
				});
				routers.get('v1').get('/explicit', (ctx) => {
					ctx.status = 404;
					ctx.body = { custom: true };
				});
				await problem(url + '/private', {}, 404, /find/i);
				await problem(
					url + '/cors-check',
					{ method: 'PROPFIND' },
					501,
					/action/i
				);
				const { headers } = await problem(
					url + '/cors-check',
					{ method: 'POST' },
					405,
					/action/i
				);
				assert.match(headers.get('allow'), /GET/);
				const options = await fetch(url + '/cors-check', {
					method: 'OPTIONS'
				});
				assert.equal(options.status, 200);
				assert.match(options.headers.get('allow'), /GET/);
				const head = await fetch(url + '/private', { method: 'HEAD' });
				assert.equal(head.status, 404);
				assert.equal(await head.text(), '');
				assert.deepEqual(
					await (await fetch(url + '/explicit')).json(),
					{ custom: true }
				);
				assert.deepEqual(
					await (
						await fetch(url.replace('/v1', '/v2') + '/found')
					).json(),
					{ ok: true }
				);
			}
		);
	});
});
