const assert = require('node:assert/strict');
const { once } = require('node:events');
const Joi = require('joi');
const Koa = require('koa');
const requestId = require('koa-requestid');

describe('REST error responses', function () {
	let AppError, AppErrorCategory;
	let server, failure, audit, translate, wrap, resolutionFailure;

	before(async function () {
		({ AppError, AppErrorCategory } =
			await import('@twyr/framework-classes'));
		const { createErrorLogMiddleware } =
			await import('../source/ingress_surfaces/rest_api/koa-middlewares/error-log.js');
		const { createAuditLogMiddleware } =
			await import('../source/ingress_surfaces/rest_api/koa-middlewares/audit-log.js');
		({ createErrorForPropagation: wrap } =
			await import('@twyr/error-serializer'));
		const dependencies = {
			iocContainer: {
				async resolve(name) {
					if (name === 'MessageI18N') {
						if (resolutionFailure) throw new Error('offline');
						return { translate };
					}
					if (name === 'Logger') return { debug() {} };
					return {
						publish(record) {
							audit = record;
						}
					};
				}
			}
		};
		const app = new Koa();
		app.use(createAuditLogMiddleware(dependencies));
		app.use(createErrorLogMiddleware(dependencies));
		app.use(requestId({ expose: 'X-Request-Id' }));
		app.use((ctx) => {
			ctx.status = 201;
			if (ctx.path === '/ok') {
				ctx.body = { ok: true };
				return;
			}
			throw failure;
		});
		server = app.listen(0, '127.0.0.1');
		await once(server, 'listening');
	});

	after(() => server.close());
	beforeEach(() => {
		resolutionFailure = false;
		translate = (key) => 'Localized ' + key;
	});

	async function request(error, status, path = '/') {
		failure = error;
		audit = undefined;
		const res = await fetch(
			`http://127.0.0.1:${server.address().port}${path}`
		);
		assert.equal(res.status, status);
		const body = await res.json();
		if (status >= 400) {
			assert.equal(body.statusCode, status);
			assert.match(
				res.headers.get('content-type'),
				/^application\/problem\+json/
			);
			assert.equal(res.headers.get('cache-control'), 'no-store');
			assert.ok(body.requestId);
			assert.equal(body.requestId, res.headers.get('x-request-id'));
			assert.equal(audit.id, body.requestId);
			assert.equal(audit['response-meta'].status.code, status);
			assert.doesNotMatch(
				JSON.stringify(body),
				/private|EVASERVER::|offline/
			);
		}
		return { body, headers: res.headers };
	}

	it('keeps v1 field strings and provides a native array with stable validation codes', async function () {
		const failure = new AppError('EVASERVER::INPUT_VALIDATION_ERROR', {
			category: AppErrorCategory.VALIDATION,
			details: [
				{
					field: 'data.attributes.first_name',
					code: 'EVASERVER::VALIDATION_ERROR::FIRST_NAME'
				}
			]
		});
		translate = (key, locale) => locale + ' translated';
		const { body } = await request(
			failure,
			422,
			'/api/v1/profile?lang=hi-IN'
		);
		assert.equal(body.code, 'INPUT_VALIDATION_ERROR');
		assert.equal(body.type, 'urn:twyr:error:input-validation-error');
		assert.equal(body.status, body.statusCode);
		assert.equal(body.detail, body.message);
		assert.equal(body.title, 'Unprocessable Content');
		assert.deepEqual(JSON.parse(body.errors), [
			{ field: 'data.attributes.first_name', message: 'hi-IN translated' }
		]);
		assert.deepEqual(body.fieldErrors, [
			{
				field: 'data.attributes.first_name',
				code: 'FIRST_NAME',
				message: 'hi-IN translated'
			}
		]);
		for (const version of ['v2', 'v10']) {
			const { body: next } = await request(
				failure,
				422,
				'/api/' + version + '/profile?lang=hi-IN'
			);
			assert.deepEqual(next.errors, body.fieldErrors);
			assert.equal(next.code, body.code);
			assert.equal(next.fieldErrors, undefined);
		}
	});

	it('hides private codes and keeps the public contract when translation fails', async function () {
		resolutionFailure = true;
		const error = new AppError(
			'EVASERVER::SYSTEM_ADMIN::PROFILE::MOBILE_CONTACT_TYPE_NOT_FOUND'
		);
		const { body } = await request(
			error,
			500,
			'/api/v1/unknown?path=/api/v2/'
		);
		assert.equal(body.code, 'INTERNAL_SERVER_ERROR');
		assert.equal(body.errors, undefined);
		assert.deepEqual(body.fieldErrors, []);
		assert.doesNotMatch(
			JSON.stringify(body),
			/SYSTEM_ADMIN|MOBILE_CONTACT_TYPE/
		);
		const { body: next } = await request(
			Object.assign(new Error('private'), { code: 'ECONNREFUSED' }),
			500,
			'/api/v2/unknown'
		);
		assert.deepEqual(next.errors, []);
		assert.equal(next.code, body.code);
		assert.doesNotMatch(JSON.stringify(next), /ECONNREFUSED/);
	});

	it('supplies safe public codes for routing errors and preserves the v1 locale alias', async function () {
		const error = new AppError('EVASERVER::REST::UNSUPPORTED_LOCALE', {
			category: AppErrorCategory.INVALID_REQUEST
		});
		const { body } = await request(error, 406, '/api/v1/items');
		assert.equal(body.code, 'UNSUPPORTED_LOCALE');
		assert.equal(body.error, body.message);
		const { body: next } = await request(error, 406, '/api/v2/items');
		assert.equal(next.error, undefined);
		assert.equal(next.code, body.code);
	});

	it('exports a native application error without HTTP or lifecycle dependencies', function () {
		const cause = new Error('private');
		const error = new AppError('EVASERVER::EXAMPLE', { cause });
		assert.ok(error instanceof Error);
		assert.equal(error.name, 'AppError');
		assert.equal(error.cause, cause);
		assert.equal(error.category, AppErrorCategory.INTERNAL);
		assert.equal(error.status, undefined);
		assert.throws(() => new AppError(' '), TypeError);
	});

	it('maps framework categories to HTTP while preserving the cause for auditing', async function () {
		const statuses = {
			INVALID_REQUEST: 400,
			UNAUTHENTICATED: 401,
			FORBIDDEN: 403,
			NOT_FOUND: 404,
			CONFLICT: 409,
			VALIDATION: 422,
			RATE_LIMITED: 429,
			UPSTREAM_FAILURE: 502,
			SERVICE_UNAVAILABLE: 503,
			UPSTREAM_TIMEOUT: 504,
			INTERNAL: 500
		};
		for (const [category, status] of Object.entries(statuses)) {
			const error = new AppError('EVASERVER::EXAMPLE', {
				category,
				cause: Object.assign(new Error('private'), { status: 404 })
			});
			assert.equal(error.category, category);
			const { body } = await request(Object.freeze(error), status);
			assert.equal(body.message, 'Localized EXAMPLE');
			assert.equal(audit.error.cause.message, 'private');
		}
	});

	it('uses safe fallbacks for unknown categories and untrusted category properties', async function () {
		translate = (key) => key;
		const error = new AppError('EVASERVER::EXAMPLE', {
			category: 'toString'
		});
		assert.equal(error.category, AppErrorCategory.INTERNAL);
		await request(error, 500);
		await request({ category: 'CONFLICT' }, 500);
		const timeout = new AppError('EVASERVER::TIMEOUT', {
			category: AppErrorCategory.UPSTREAM_TIMEOUT
		});
		assert.match((await request(timeout, 504)).body.message, /too long/i);
	});

	describe('Joi surface validation', function () {
		let convert;
		before(async function () {
			const { BaseSurface } = await import('../base_classes/surface.js');
			convert = (error) =>
				BaseSurface.prototype._convertValidationErrorToHandlerError(
					error,
					'EVASERVER::INPUT_VALIDATION_ERROR'
				);
		});

		it('keeps indexed paths and translates standard rules without raw messages or values', async function () {
			const schema = Joi.object({
				data: Joi.array().items(
					Joi.object({
						email: Joi.string().email(),
						alias: Joi.string().min(12),
						role: Joi.string().required()
					})
				)
			});
			const { error } = schema.validate(
				{ data: [{ email: 'private', alias: 'private' }] },
				{ abortEarly: false }
			);
			const failure = convert(error);
			assert.ok(failure instanceof AppError);
			assert.equal(failure.category, AppErrorCategory.VALIDATION);
			assert.doesNotMatch(JSON.stringify(failure), /private/);
			translate = (key, locale, variables) =>
				key === 'VALIDATION_ERROR::STRING_MIN'
					? 'Enter at least ' +
						variables.customInfo.limit +
						' characters.'
					: 'Translated ' + key;
			const { body } = await request(failure, 422);
			assert.deepEqual(JSON.parse(body.errors), [
				{
					field: 'data[0].email',
					message: 'Translated VALIDATION_ERROR::STRING_EMAIL'
				},
				{
					field: 'data[0].alias',
					message: 'Enter at least 12 characters.'
				},
				{
					field: 'data[0].role',
					message: 'Translated VALIDATION_ERROR::ANY_REQUIRED'
				}
			]);
		});

		it('gives one correction per OTP and preserves custom translation identifiers', async function () {
			const schema = Joi.object({
				username: Joi.string()
					.pattern(/^\+\d{12}$/)
					.required(),
				password: Joi.string()
					.length(4)
					.pattern(/^\d{4}$/)
					.required(),
				other: Joi.string().messages({
					'string.base': 'EVASERVER::VALIDATION_ERROR::ANY_INVALID'
				})
			});
			const { error } = schema.validate(
				{ username: 'private', password: 'abc', other: false },
				{ abortEarly: false }
			);
			const failure = convert(error);
			assert.deepEqual(
				failure.details.map((d) => d.code),
				[
					'EVASERVER::VALIDATION_ERROR::MOBILE_NUMBER',
					'EVASERVER::VALIDATION_ERROR::OTP',
					'EVASERVER::VALIDATION_ERROR::ANY_INVALID'
				]
			);
			resolutionFailure = true;
			const { body } = await request(failure, 422);
			const issues = JSON.parse(body.errors);
			assert.match(issues[0].message, /\+.*12/);
			assert.match(issues[1].message, /4-digit/);
		});

		it('localizes profile corrections and keeps forbidden updates distinct from invalid numbers', async function () {
			const schema = Joi.object({
				data: Joi.object({
					attributes: Joi.object({
						mobile_no: Joi.forbidden(),
						first_name: Joi.string().required(),
						last_name: Joi.string().required(),
						date_of_birth:
							Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/)
					})
				})
			});
			const { error } = schema.validate(
				{
					data: {
						attributes: {
							mobile_no: 'private',
							last_name: '',
							date_of_birth: 'private',
							extra: 'private'
						}
					}
				},
				{ abortEarly: false }
			);
			translate = (key, locale) => {
				if (key === 'VALIDATION_ERROR::FIRST_NAME')
					throw new Error('offline');
				return locale + ' ' + key;
			};
			const { body } = await request(convert(error), 422, '/?lang=hi-IN');
			assert.deepEqual(
				JSON.parse(body.errors).map((d) => [d.field, d.message]),
				[
					[
						'data.attributes.mobile_no',
						'hi-IN VALIDATION_ERROR::REMOVE_FIELD'
					],
					['data.attributes.first_name', 'Enter your first name.'],
					[
						'data.attributes.last_name',
						'hi-IN VALIDATION_ERROR::LAST_NAME'
					],
					[
						'data.attributes.date_of_birth',
						'hi-IN VALIDATION_ERROR::DATE_OF_BIRTH'
					],
					[
						'data.attributes.extra',
						'hi-IN VALIDATION_ERROR::REMOVE_FIELD'
					]
				]
			);
		});

		it('retains a localized date constraint when the summary translation fails', async function () {
			const { error } = Joi.object({
				start: Joi.date().min('2000-01-01')
			}).validate({ start: '1990-02-03' });
			translate = (key, locale, variables) => {
				if (key === 'INPUT_VALIDATION_ERROR')
					throw new Error('offline');
				return locale + ' ' + variables.customInfo.limit;
			};
			const { body, headers } = await request(
				convert(error),
				422,
				'/?lang=hi-IN'
			);
			assert.equal(headers.get('content-language'), 'hi-IN');
			assert.deepEqual(JSON.parse(body.errors), [
				{ field: 'start', message: 'hi-IN 2000-01-01' }
			]);
		});

		it('propagates unexpected exceptions and safely handles unknown validation rules', function () {
			const failure = new TypeError('private');
			assert.throws(
				() => convert(failure),
				(error) => error === failure
			);
			assert.equal(convert(undefined), undefined);
			const { error } = Joi.string().creditCard().validate('private');
			assert.equal(
				convert(error).details[0].code,
				'EVASERVER::VALIDATION_ERROR::ANY_INVALID'
			);
		});
	});

	it('translates explicit validation details and excludes private metadata', async function () {
		const calls = [];
		translate = (key, locale, variables) => {
			calls.push(variables.customInfo);
			return 'Translated ' + key;
		};
		const error = new AppError('EVASERVER::INPUT_VALIDATION_ERROR', {
			category: AppErrorCategory.VALIDATION,
			parameters: { n: 1, token: 'private', limit: { value: 'private' } },
			details: [
				{
					field: 'name',
					code: 'EVASERVER::VALIDATION_ERROR::STRING_MIN',
					parameters: { limit: 2, value: 'private' }
				},
				{ field: 'private', code: 'ECONNREFUSED' }
			],
			cause: new Error('private')
		});
		const { body } = await request(error, 422);
		assert.deepEqual(JSON.parse(body.errors), [
			{
				field: 'name',
				message: 'Translated VALIDATION_ERROR::STRING_MIN'
			}
		]);
		assert.equal(calls[0].n, 1);
		assert.equal(calls[1].limit, 2);
		assert.doesNotMatch(JSON.stringify(calls), /private/);
	});

	it('does not interpolate driver query parameters', async function () {
		let received;
		translate = (key, locale, variables) => {
			received = variables.customInfo;
			return 'Localized ' + key;
		};
		await request(
			Object.assign(new Error('private'), {
				parameters: { key: 'private' }
			}),
			500
		);
		assert.deepEqual(received, {});
	});

	it('classifies recognized legacy codes only when an explicit status is absent', async function () {
		for (const [code, status] of [
			['USERS::PROFILE::USER_ALREADY_EXISTS', 409],
			['SYSTEM_ADMIN::PROFILE::SYSTEM_ADMIN_ALREADY_EXISTS', 409],
			['USERS::PROFILE::INVALID_OTP', 401],
			['INPUT_VALIDATION_ERROR', 422],
			['UNRELATED::USER_ALREADY_EXISTS', 500]
		]) {
			const error = Object.assign(new Error('private'), {
				code: 'EVASERVER::' + code
			});
			await request(error, status);
			error.status = 403;
			await request(error, 403);
		}
	});

	it('leaves successful requests alone', async function () {
		assert.deepEqual((await request(null, 201, '/ok')).body, { ok: true });
	});

	it('preserves the original exception and cause for diagnostics', async function () {
		const error = Object.freeze(
			Object.assign(
				new Error('private', { cause: new Error('private cause') }),
				{ code: 'ECONNREFUSED' }
			)
		);
		const { body } = await request(error, 500);
		assert.equal(body.message, 'Localized UNKNOWN_ERROR');
		assert.equal(audit.error.code, error.code);
		assert.equal(audit.error.message, error.message);
		assert.equal(audit.error.cause.message, error.cause.message);
		assert.equal(body.errors, undefined);
	});

	it('handles unusual thrown values and invalid statuses', async function () {
		for (const value of [
			undefined,
			null,
			false,
			'private',
			{ code: 123, status: 200 },
			{ status: 600 },
			{ status: '401' }
		]) {
			await request(value, 500);
		}
	});

	it('keeps authentication and retry headers during translation outages', async function () {
		resolutionFailure = true;
		const unauthorized = await request(
			{ status: 401 },
			401,
			'/?lang=hi-IN'
		);
		assert.match(unauthorized.headers.get('www-authenticate'), /cookie/);
		assert.match(unauthorized.body.message, /sign in/i);
		assert.equal(unauthorized.headers.get('content-language'), 'en-IN');
		resolutionFailure = false;
		translate = () => {
			throw new Error('offline');
		};
		const unavailable = await request(
			{ statusCode: 503, code: 'EVASERVER::SERVICE_DOWN' },
			503
		);
		assert.equal(unavailable.headers.get('retry-after'), '60');
		assert.match(unavailable.body.message, /try again/i);
	});

	it('rejects missing translations and untranslated keys', async function () {
		for (const result of [
			'',
			null,
			'UNKNOWN_ERROR',
			'I18N_REPOSITORY::TRANSLATION_ERROR'
		]) {
			translate = () => result;
			assert.match(
				(await request(new Error('private'), 500)).body.message,
				/something went wrong/i
			);
		}
	});

	it('keeps validation labels when a field translation fails', async function () {
		const child = Object.assign(new Error('private'), {
			code: 'EVASERVER::VALIDATION_ERROR::ANY_REQUIRED',
			customInfo: { label: 'mobile_no', value: 'sensitive input' }
		});
		const error = wrap('EVASERVER::INPUT_VALIDATION_ERROR', child);
		error.status = 422;
		translate = (key, locale) => {
			if (key === 'INPUT_VALIDATION_ERROR')
				return 'Translated for ' + locale;
			throw new Error('offline');
		};
		const { body, headers } = await request(error, 422, '/?lang=hi-IN');
		assert.equal(body.message, 'Translated for hi-IN');
		assert.equal(headers.get('content-language'), 'hi-IN');
		assert.deepEqual(JSON.parse(body.errors), [
			{ field: 'mobile_no', message: 'Please check this field.' }
		]);
		assert.doesNotMatch(JSON.stringify(audit.error), /sensitive input/);
	});

	it('handles throwing error properties and cyclic causes', async function () {
		const broken = Object.defineProperty(new Error('private'), 'code', {
			get() {
				throw new Error('offline');
			}
		});
		await request(broken, 500);
		const cyclic = new Error('private');
		cyclic.cause = cyclic;
		await request(cyclic, 500);
	});

	it('keeps internal causes out of validation responses', async function () {
		const error = wrap(
			'EVASERVER::INPUT_VALIDATION_ERROR',
			new Error('private')
		);
		error.status = 422;
		const { body } = await request(error, 422);
		assert.equal(body.errors, undefined);
	});

	for (const count of [1, 2]) {
		it(`returns ${count} validation detail(s) in the legacy format`, async function () {
			const children = Array.from({ length: count }, (_, i) =>
				Object.freeze(
					Object.assign(new Error('private'), {
						code: 'EVASERVER::VALIDATION_ERROR::ANY_REQUIRED',
						customInfo: { label: 'field' + i, value: 'private' }
					})
				)
			);
			const error = wrap('EVASERVER::INPUT_VALIDATION_ERROR', [
				...children
			]);
			error.status = 422;
			const { body } = await request(error, 422);
			assert.deepEqual(
				JSON.parse(body.errors),
				children.map((child) => ({
					field: child.customInfo.label,
					message: 'Localized VALIDATION_ERROR::ANY_REQUIRED'
				}))
			);
			assert.equal(children[0].customInfo.value, 'private');
		});
	}
});

describe('REST translation coverage', function () {
	it('covers application codes and every master message in each locale', async function () {
		const { glob, readFile } = await import('node:fs/promises');
		const { join } = await import('node:path');
		const root = join(__dirname, '..');
		const ids = new Set();
		const catalogs = new Map();
		// Check declarations without connecting to an application's database.
		for await (const file of glob(
			'knex_migrations/seeds/{007,008,106,107,108,109}-*.cjs',
			{ cwd: root }
		)) {
			const source = await readFile(join(root, file), 'utf8');
			const locale = file.match(/-([a-z]{2}-[A-Z]{2})\.cjs$/u)?.[1];
			if (locale && !catalogs.has(locale))
				catalogs.set(locale, new Set());
			const target = locale ? catalogs.get(locale) : ids;
			const pattern = source.includes('const messageIds = [')
				? /'([A-Z_]+::[A-Z_:]+)'/gu
				: /message_id:\s*'([A-Z0-9_:]+)'/gu;
			for (const [, id] of source.matchAll(pattern)) target.add(id);
		}
		assert.ok(ids.has('INPUT_VALIDATION_ERROR'));
		assert.equal(catalogs.size, 9);
		for (const [locale, messages] of catalogs) {
			assert.deepEqual(messages, ids, locale);
		}
		for await (const file of glob('{source,base_classes}/**/*.js', {
			cwd: root
		})) {
			const source = await readFile(join(root, file), 'utf8');
			for (const [, key] of source.matchAll(
				/['"]EVASERVER::([A-Z0-9_:]+[A-Z0-9])['"]/gu
			)) {
				assert.ok(
					ids.has(key),
					file + ' uses an unseeded message ' + key
				);
			}
		}
	});
});
