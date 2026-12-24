const assert = require('node:assert/strict');
const { setImmediate: flush } = require('node:timers/promises');

describe('Audit failure isolation and redaction', function () {
	let factory, createMiddleware, configuration, dependencies, middleware, ctx;
	let saved, logs, warnings, iocContainer;

	async function withEnvironment(operation) {
		const previous = global.serverEnvironment;
		global.serverEnvironment = 'production';
		try {
			return await operation();
		} finally {
			if (previous === undefined) delete global.serverEnvironment;
			else global.serverEnvironment = previous;
		}
	}

	before(async function () {
		({ default: factory } =
			await import('../source/repositories/runtime/audit/index.js'));
		({ createAuditLogMiddleware: createMiddleware } =
			await import('../source/ingress_surfaces/rest_api/koa-middlewares/audit-log.js'));
	});

	beforeEach(async function () {
		configuration = { enable: true };
		saved = [];
		logs = [];
		warnings = [];
		dependencies = {
			Configuration: { getConfig: () => ({}) },
			Logger: {
				debug: (text) => logs.push(text),
				error: (text) => warnings.push(text)
			},
			MongoDB: {
				models: {
					audit_trail_model: class {
						constructor(record) {
							this.record = record;
						}
						async save() {
							saved.push(this.record);
						}
					}
				}
			}
		};
		iocContainer = {
			async resolve(name) {
				const service = Reflect.get(dependencies, name);
				if (!service) throw new Error('secret connection string');
				return service;
			}
		};
		dependencies.Audit = await withEnvironment(() =>
			factory.createInstances(configuration, iocContainer)
		);
		middleware = createMiddleware({ iocContainer });
		ctx = {
			state: {
				id: 'request-1',
				user: { id: 'user-1', first_name: 'secret' }
			},
			path: '/users/secret',
			_matchedRoute: '/users/:id',
			request: {
				method: 'POST',
				url: '/users/secret?token=secret',
				headers: { Authorization: 'secret', cookie: 'secret' },
				body: { nested: [{ OTP: 'secret' }] }
			},
			response: { headers: { 'set-cookie': 'secret' } },
			query: { token: 'secret' },
			params: { id: 'secret' },
			status: 201,
			body: { message: 'secret', password: 'secret' }
		};
	});

	afterEach(async function () {
		await withEnvironment(() => factory.destroyInstances(configuration));
	});

	it('restricts debug and persisted records to safe metadata without mutating the response', async function () {
		ctx.status = 401;
		ctx.state.errorResponseWritten = true;
		const error = Object.assign(
			new Error('secret', { cause: new Error('secret') }),
			{ code: 'ECONNREFUSED' }
		);
		await middleware(ctx, async () => {
			throw error;
		});
		await flush();
		assert.equal(saved.length, 1);
		assert.equal(saved[0].error.code, error.code);
		assert.equal(saved[0]['request-meta'].url, '/users/:id');
		assert.equal(saved[0]['response-meta'].status.code, 401);
		assert.equal(saved[0].id, ctx.state.id);
		assert.ok(saved[0].start_time instanceof Date);
		assert.doesNotMatch(JSON.stringify([logs, saved]), /secret/);
		assert.equal(ctx.body.password, 'secret');
		assert.equal(error.message, 'secret');
	});

	it('sanitizes direct publication even with persistence disabled', async function () {
		const config = { enable: false };
		const audit = await withEnvironment(() =>
			factory.createInstances(config, iocContainer)
		);
		try {
			const input = {
				id: 'request-1',
				data: { body: { password: 'secret' } },
				'request-meta': { url: '/?otp=secret' },
				error: { message: 'secret' }
			};
			await audit.publish(input);
			assert.match(logs.join(), /request-1/);
			assert.doesNotMatch(logs.join(), /secret/);
			assert.equal(input.data.body.password, 'secret');
			assert.equal(saved.length, 0);
		} finally {
			await withEnvironment(() => factory.destroyInstances(config));
		}
	});

	for (const stage of ['resolve', 'publish', 'save']) {
		it(
			'reports a failed ' + stage + ' without changing the response',
			async function () {
				const fail = async () => {
					throw new Error('secret');
				};
				if (stage === 'resolve') dependencies.Audit = null;
				if (stage === 'publish') dependencies.Audit.publish = fail;
				if (stage === 'save')
					dependencies.MongoDB.models.audit_trail_model.prototype.save =
						fail;
				ctx.status = 503;
				ctx.state.errorResponseWritten = true;
				const response = ctx.body;
				await middleware(ctx, async () => {
					throw new Error('secret');
				});
				await flush();
				assert.equal(ctx.status, 503);
				assert.equal(ctx.body, response);
				assert.equal(warnings.length, 1);
				assert.doesNotMatch(warnings.join(), /secret/);
			}
		);
	}

	it('keeps a slow save off the response path and observes late rejection', async function () {
		const pending = Promise.withResolvers();
		dependencies.MongoDB.models.audit_trail_model.prototype.save = () =>
			pending.promise;
		await middleware(ctx, async () => {});
		await flush();
		assert.equal(ctx.status, 201);
		pending.reject(new Error('secret'));
		await flush();
		assert.equal(warnings.length, 1);
	});

	it('persists despite debug failure and safely handles a rejected fallback logger', async function () {
		const original = console.error;
		const fallback = [];
		console.error = (text) => fallback.push(text);
		try {
			const fail = async () => {
				throw new Error('secret');
			};
			dependencies.Logger.debug = fail;
			await middleware(ctx, async () => {});
			await flush();
			assert.equal(saved.length, 1);
			dependencies.Logger.error = fail;
			dependencies.Audit.publish = fail;
			await middleware(ctx, async () => {});
			await flush();
			assert.equal(fallback.length, 2);
			assert.doesNotMatch(fallback.join(), /secret/);
		} finally {
			console.error = original;
		}
	});

	it('propagates unhandled downstream errors', async function () {
		const failure = new Error('downstream');
		await assert.rejects(
			middleware(ctx, async () => {
				throw failure;
			}),
			(error) => error === failure
		);
	});

	it('skips successful health checks and records failed ones', async function () {
		ctx.path = '/api/v1/health';
		await middleware(ctx, async () => {});
		await flush();
		assert.equal(saved.length, 0);
		ctx.status = 500;
		await middleware(ctx, async () => {});
		await flush();
		assert.equal(saved.length, 1);
	});
});
