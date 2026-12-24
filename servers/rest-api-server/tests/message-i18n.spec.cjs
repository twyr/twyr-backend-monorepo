const assert = require('node:assert/strict');
const { setImmediate: flush } = require('node:timers/promises');

describe('MessageI18N catalog resilience', function () {
	let factory, middleware, state, scopes;

	async function lifecycle(fn) {
		const previous = global.serverEnvironment;
		global.serverEnvironment = 'production';
		try {
			return await fn();
		} finally {
			if (previous === undefined) delete global.serverEnvironment;
			else global.serverEnvironment = previous;
		}
	}

	before(async function () {
		({ default: factory } =
			await import('../source/repositories/runtime/message_i18n/index.js'));
		({ createErrorLogMiddleware: middleware } =
			await import('../source/ingress_surfaces/rest_api/koa-middlewares/error-log.js'));
	});

	beforeEach(function () {
		scopes = [];
		state = {
			locales: ['hi-IN', 'en-IN', 'mr-IN', 'gu-IN'],
			reads: 0,
			messages: [
				['hi-IN', 'HELLO', 'नमस्ते {{user.name}}'],
				['en-IN', 'HELLO', 'Hello {{user.name}}'],
				['en-IN', 'ENGLISH_ONLY', 'English only'],
				['mr-IN', 'SHARED', 'मराठी'],
				['gu-IN', 'SHARED', 'ગુજરાતી'],
				['hi-IN', 'BLANK', '  '],
				['en-IN', 'BLANK', 'English fallback'],
				['hi-IN', 'KEY', 'KEY'],
				['hi-IN', 'BROKEN', '{{#broken}}'],
				['en-IN', 'BROKEN', 'Working']
			],
			warnings: []
		};
	});

	afterEach(async function () {
		for (const scope of scopes)
			await lifecycle(() => factory.destroyInstances(scope));
	});

	async function create() {
		const config = { test: scopes.length };
		scopes.push(config);
		const database = (table) => ({
			select() {
				return this;
			},
			whereIn(column, locales) {
				if (table === 'locale_fallback_master') {
					return [
						{
							locale_code: 'hi-IN',
							fallback_locale_code: 'mr-IN',
							priority: 2
						},
						{
							locale_code: 'hi-IN',
							fallback_locale_code: 'gu-IN',
							priority: 1
						},
						{
							locale_code: 'gu-IN',
							fallback_locale_code: 'hi-IN',
							priority: 1
						}
					];
				}
				assert.equal(table, 'system_message_by_locale');
				if (state.failure) throw new Error('private');
				return state.messages
					.filter(([locale]) => locales.includes(locale))
					.map(([locale_id, message_id, message_text]) => ({
						locale_id,
						message_id,
						message_text
					}));
			}
		});
		database.raw = async () => {
			state.reads++;
			await state.block;
			return { rows: state.locales.map((code) => ({ code })) };
		};
		const logger = {
			debug() {},
			error() {},
			warn(message) {
				state.warnings.push(message);
			}
		};
		return lifecycle(() =>
			factory.createInstances(config, {
				resolve: (name) => (name === 'SQLDatabase' ? database : logger)
			})
		);
	}

	it('uses requested, ordered fallback and English translations with isolated interpolation', async function () {
		const repo = await create();
		assert.equal(
			await repo.translate('HELLO', 'hi-IN', { user: { name: 'A' } }),
			'नमस्ते A'
		);
		assert.equal(
			await repo.translate('HELLO', 'hi-IN', { user: { name: 'B' } }),
			'नमस्ते B'
		);
		assert.equal(await repo.translate('SHARED', 'hi-IN'), 'ગુજરાતી');
		assert.equal(
			await repo.translate('ENGLISH_ONLY', 'hi-IN'),
			'English only'
		);
		assert.equal(
			await repo.translate('BLANK', 'hi-IN'),
			'English fallback'
		);
		assert.equal(await repo.translate('BROKEN', 'hi-IN'), 'Working');
		assert.equal(
			await repo.translate('ENGLISH_ONLY', 'unsupported'),
			'English only'
		);
	});

	it('shares a refresh while serving old hits and publishes new locales atomically', async function () {
		const repo = await create();
		const gate = Promise.withResolvers();
		state.block = gate.promise;
		state.locales.push('ta-IN');
		state.messages.push(['ta-IN', 'NEW', 'புதியது']);
		const requests = Array.from({ length: 20 }, () =>
			repo.translate('NEW', 'ta-IN')
		);
		await flush();
		try {
			assert.equal(state.reads, 2);
			assert.equal(repo.supportedLocales.includes('ta-IN'), false);
			assert.equal(
				await repo.translate('ENGLISH_ONLY', 'en-IN'),
				'English only'
			);
		} finally {
			gate.resolve();
		}
		assert.deepEqual(
			await Promise.all(requests),
			Array(20).fill('புதியது')
		);
		assert.ok(repo.supportedLocales.includes('ta-IN'));
		repo.supportedLocales.pop();
		assert.ok(repo.supportedLocales.includes('ta-IN'));
		assert.equal(state.reads, 2);
	});

	it('bounds the wait on a stalled database and accepts a late successful refresh', async function () {
		this.timeout(3000);
		const repo = await create();
		const gate = Promise.withResolvers();
		state.block = gate.promise;
		state.messages.push(['en-IN', 'LATE', 'Now available']);
		try {
			assert.equal(
				await repo.translateWithLocale('LATE', 'en-IN'),
				undefined
			);
			assert.equal(
				await repo.translateWithLocale('LATE', 'en-IN'),
				undefined
			);
			assert.equal(state.reads, 2);
		} finally {
			gate.resolve();
		}
		await flush();
		assert.equal(await repo.translate('LATE', 'en-IN'), 'Now available');
	});

	it('rejects an empty replacement and never resurrects an unloaded catalog', async function () {
		const repo = await create();
		state.messages = [];
		assert.equal(
			await repo.translateWithLocale('MISSING', 'en-IN'),
			undefined
		);
		assert.equal(
			await repo.translate('ENGLISH_ONLY', 'en-IN'),
			'English only'
		);
		assert.ok(state.warnings.length);

		state.messages = [['en-IN', 'HELLO', 'Hello']];
		const second = await create();
		const gate = Promise.withResolvers();
		state.block = gate.promise;
		const pending = second.translateWithLocale('NEW', 'en-IN');
		await lifecycle(() => factory.destroyInstances(scopes.at(-1)));
		gate.resolve();
		await pending;
		assert.deepEqual(second.supportedLocales, []);
	});

	it('bounds repeated misses, keeps good data on failed refresh and retries later', async function () {
		const repo = await create();
		state.failure = true;
		state.locales = ['en-IN'];
		for (const key of [
			'PRIVATE_MISSING',
			'ANOTHER_MISS',
			'PRIVATE_MISSING'
		]) {
			const text = await repo.translate(key, 'hi-IN');
			assert.ok(text);
			assert.doesNotMatch(text, /private|miss|TRANSLATION_ERROR/i);
		}
		assert.equal(state.reads, 2);
		assert.ok(repo.supportedLocales.includes('hi-IN'));
		assert.equal(
			await repo.translate('HELLO', 'hi-IN', { user: { name: 'C' } }),
			'नमस्ते C'
		);
		assert.doesNotMatch(state.warnings.join(), /private/i);
		state.failure = false;
		state.messages.push(['en-IN', 'PRIVATE_MISSING', 'Recovered']);
		const now = Date.now;
		try {
			Date.now = () => now() + 31000;
			assert.equal(
				await repo.translate('PRIVATE_MISSING', 'en-IN'),
				'Recovered'
			);
		} finally {
			Date.now = now;
		}
		assert.equal(state.reads, 3);
	});

	it('keeps independent repository instances and suppresses repeated reloads for absent keys', async function () {
		const first = await create();
		state.messages = [['en-IN', 'ENGLISH_ONLY', 'Second']];
		const second = await create();
		assert.equal(
			await first.translate('ENGLISH_ONLY', 'en-IN'),
			'English only'
		);
		assert.equal(await second.translate('ENGLISH_ONLY', 'en-IN'), 'Second');
		for (const key of ['KEY', 'UNSEEDED', 'KEY'])
			assert.notEqual(await second.translate(key, 'hi-IN'), key);
		assert.equal(state.reads, 3);
	});

	it('reports the actual language to REST and uses status-specific defaults for missing messages', async function () {
		const repo = await create();
		const handler = middleware({ iocContainer: { resolve: () => repo } });
		for (const [key, status, locale, expected] of [
			['SHARED', 409, 'gu-IN', /ગુજરાતી/],
			['ENGLISH_ONLY', 404, 'en-IN', /English only/],
			['MISSING', 503, 'en-IN', /try again/i]
		]) {
			const headers = new Map();
			const ctx = {
				state: {},
				locale: 'hi-IN',
				query: {},
				set: (key, value) => headers.set(key, value)
			};
			const error = Object.assign(new Error('private'), {
				status,
				code: 'EVASERVER::' + key
			});
			await assert.rejects(
				handler(ctx, async () => {
					throw error;
				}),
				(e) => e === error
			);
			assert.equal(headers.get('Content-Language'), locale);
			assert.match(ctx.body.message, expected);
			assert.equal(ctx.status, status);
		}
	});
});
