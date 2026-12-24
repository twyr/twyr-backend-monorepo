/**
 * Imports for this file
 *
 * @category REST API Server/Ingress Surfaces
 * @subcategory REST API/Koa Middlewares
 *
 * @ignore
 */
import { randomUUID } from 'node:crypto';
import { AppError, AppErrorCategory } from '@twyr/framework-classes';
import safeJsonStringify from 'safe-json-stringify';

/**
 * HTTP Error constants
 *
 * @category REST API Server/Ingress Surfaces
 * @subcategory REST API/Koa Middlewares
 *
 * @ignore
 */
const HTTP_ERROR_SERVICE_UNAVAILABLE = 503;
const HTTP_ERROR_UNAUTHORIZED = 401;

const DEFAULT_SESSION_KEY = 'twyr.entity.aggregate.server';

const DEFAULT_MESSAGE = 'Something went wrong. Please try again later.';
const fallbackMessages = new Map([
	[
		400,
		'We could not read your request. Please check the information you submitted.'
	],
	[401, 'Please sign in again to continue.'],
	[403, 'You do not have permission to perform this action.'],
	[404, 'We could not find the requested information.'],
	[405, 'This action is unavailable for the requested resource.'],
	[406, 'This language is unavailable. Please choose another language.'],
	[409, 'There was a conflict. Please refresh and check your information.'],
	[413, 'The content is too large. Please submit a smaller request.'],
	[415, 'Please submit your request in a supported format such as JSON.'],
	[422, 'Please check the information you entered.'],
	[429, 'Too many requests. Please wait before trying again.'],
	[501, 'This server does not support the requested action.'],
	[502, 'A connected service is unavailable. Please try again later.'],
	[503, 'This service is temporarily unavailable. Please try again later.'],
	[
		504,
		'The request took too long. Please check its status before trying again.'
	]
]);

const fieldFallbacks = new Map([
	[
		'VALIDATION_ERROR::MOBILE_NUMBER',
		'Enter your mobile number as + followed by 12 digits, including the country code.'
	],
	['VALIDATION_ERROR::OTP', 'Enter the 4-digit verification code.'],
	[
		'VALIDATION_ERROR::DATE_OF_BIRTH',
		'Enter your date of birth in YYYY-MM-DD format.'
	],
	['VALIDATION_ERROR::FIRST_NAME', 'Enter your first name.'],
	['VALIDATION_ERROR::LAST_NAME', 'Enter your last name.'],
	[
		'VALIDATION_ERROR::REMOVE_FIELD',
		'Remove this field before submitting the request.'
	]
]);

// Keep the public problem types independent of repository and domain identifiers.
const publicProblems = new Map([
	[400, ['INVALID_REQUEST', 'Invalid Request']],
	[401, ['UNAUTHENTICATED', 'Authentication Required']],
	[403, ['FORBIDDEN', 'Access Denied']],
	[404, ['NOT_FOUND', 'Not Found']],
	[405, ['METHOD_NOT_ALLOWED', 'Method Not Allowed']],
	[406, ['UNSUPPORTED_LOCALE', 'Unsupported Language']],
	[409, ['CONFLICT', 'Conflict']],
	[413, ['PAYLOAD_TOO_LARGE', 'Content Too Large']],
	[415, ['UNSUPPORTED_MEDIA_TYPE', 'Unsupported Media Type']],
	[422, ['INPUT_VALIDATION_ERROR', 'Unprocessable Content']],
	[429, ['RATE_LIMITED', 'Too Many Requests']],
	[500, ['INTERNAL_SERVER_ERROR', 'Internal Server Error']],
	[501, ['METHOD_NOT_IMPLEMENTED', 'Method Not Implemented']],
	[502, ['UPSTREAM_FAILURE', 'Connected Service Error']],
	[503, ['SERVICE_UNAVAILABLE', 'Service Unavailable']],
	[504, ['UPSTREAM_TIMEOUT', 'Connected Service Timeout']]
]);

function problemBody(ctxt, problem, status) {
	const [code, title] =
		publicProblems.get(status) ??
		(status >= 500 ? publicProblems.get(500) : publicProblems.get(400));
	const body = {
		type: 'urn:twyr:error:' + code.toLowerCase().replaceAll('_', '-'),
		title,
		status,
		code,
		detail: problem.message,
		message: problem.message,
		statusCode: status,
		requestId: ctxt.state.id
	};

	// Only explicit v2+ API paths opt into native errors. Query parameters
	// and unversioned paths must not change a legacy client's wire format.
	if (/^\/api\/v(?:[2-9]|[1-9]\d+)(?:\/|$)/u.test(ctxt.path ?? '')) {
		return { ...body, errors: problem.fields };
	}
	body.fieldErrors = problem.fields;
	if (problem.fields.length) {
		body.errors = safeJsonStringify(
			problem.fields.map(({ field, message }) => ({ field, message }))
		);
	}
	if (status === 406) body.error = problem.message;
	return body;
}

// REST-specific failures refine the framework categories at the HTTP boundary.
const ingressStatuses = new Map([
	['EVASERVER::REST::INVALID_BODY', 400],
	['EVASERVER::REST::ROUTE_NOT_FOUND', 404],
	['EVASERVER::REST::METHOD_NOT_ALLOWED', 405],
	['EVASERVER::REST::UNSUPPORTED_LOCALE', 406],
	['EVASERVER::REST::PAYLOAD_TOO_LARGE', 413],
	['EVASERVER::REST::UNSUPPORTED_MEDIA_TYPE', 415],
	['EVASERVER::REST::METHOD_NOT_IMPLEMENTED', 501]
]);

const categoryStatuses = new Map([
	[AppErrorCategory.INVALID_REQUEST, 400],
	[AppErrorCategory.UNAUTHENTICATED, HTTP_ERROR_UNAUTHORIZED],
	[AppErrorCategory.FORBIDDEN, 403],
	[AppErrorCategory.NOT_FOUND, 404],
	[AppErrorCategory.CONFLICT, 409],
	[AppErrorCategory.VALIDATION, 422],
	[AppErrorCategory.RATE_LIMITED, 429],
	[AppErrorCategory.INTERNAL, 500],
	[AppErrorCategory.UPSTREAM_FAILURE, 502],
	[AppErrorCategory.SERVICE_UNAVAILABLE, HTTP_ERROR_SERVICE_UNAVAILABLE],
	[AppErrorCategory.UPSTREAM_TIMEOUT, 504]
]);

// Existing callers can migrate independently. Match only known identifiers.
const legacyCategories = new Map([
	['INPUT_VALIDATION_ERROR', AppErrorCategory.VALIDATION],
	['VALIDATION', AppErrorCategory.VALIDATION],
	['USERS::PROFILE::USER_ALREADY_EXISTS', AppErrorCategory.CONFLICT],
	[
		'SYSTEM_ADMIN::PROFILE::SYSTEM_ADMIN_ALREADY_EXISTS',
		AppErrorCategory.CONFLICT
	],
	['USERS::PROFILE::INVALID_OTP', AppErrorCategory.UNAUTHENTICATED]
]);

function errorStatus(error) {
	if (error instanceof AppError)
		return (
			ingressStatuses.get(error.code) ??
			categoryStatuses.get(error.category) ??
			500
		);
	const status = error?.status ?? error?.statusCode;
	if (status == null)
		return (
			categoryStatuses.get(legacyCategories.get(messageKey(error))) ?? 500
		);
	return Number.isInteger(status) && status >= 400 && status <= 599
		? status
		: 500;
}

function messageKey(error) {
	const code = error?.code;
	return typeof code === 'string' && /^EVASERVER::[A-Z0-9_:]+$/u.test(code)
		? code.slice('EVASERVER::'.length)
		: 'UNKNOWN_ERROR';
}

// Drivers may also use "parameters" for private query values.
function translationParameters(item, applicationError) {
	const source = applicationError ? item?.parameters : item?.customInfo;
	const { label, key, limit, multiple, n } = source ?? {};
	return Object.fromEntries(
		Object.entries({ label, key, limit, multiple, n }).filter(
			([, value]) => typeof value === 'string' || Number.isFinite(value)
		)
	);
}

// Only surface validation failures may supply public field details.
function validationDetails(error) {
	if (error instanceof AppError) {
		if (error.category !== AppErrorCategory.VALIDATION) return [];
		return error.details.filter((child) =>
			messageKey(child).startsWith('VALIDATION_ERROR::')
		);
	}
	const key = messageKey(error);
	if (key === 'VALIDATION' && Array.isArray(error.errors))
		return error.errors.filter(Boolean);
	if (key !== 'INPUT_VALIDATION_ERROR') return [];
	const children = Array.isArray(error.errors) ? error.errors : [error.cause];
	return children.filter((child) =>
		messageKey(child).startsWith('VALIDATION_ERROR::')
	);
}

/**
 * @category REST API Server/Ingress Surfaces
 * @subcategory REST API/Koa Middlewares
 *
 * @memberof RestApi
 * @static
 * @public
 * @function
 * @name createErrorLogMiddleware
 *
 * @param {object} dependencies - Dependencies for localized error responses.
 * @param {object} dependencies.iocContainer - Container exposing the MessageI18N repository.
 * @param {object} [dependencies.configuration] - Ingress configuration including the optional SESSION_KEY.
 *
 * @returns {Function} Async Koa middleware that translates errors and writes problem responses.
 *
 * @description
 * Creates Koa middleware that translates downstream errors, writes the
 * localized problem response and applicable authentication or retry headers,
 * and rethrows the original failure for the outer audit middleware.
 */
export function createErrorLogMiddleware(dependencies) {
	const { iocContainer, configuration } = dependencies ?? {};

	async function formatProblem(ctxt, error, status) {
		const language =
			ctxt.locale ??
			ctxt.query.lang ??
			ctxt.state.user?.['primary_locale'];
		let locale =
			typeof language === 'string' && /^[a-zA-Z0-9-]+$/u.test(language)
				? language
				: 'en-IN';
		const details = validationDetails(error);
		const fallback = fallbackMessages.get(status) ?? DEFAULT_MESSAGE;
		const fieldFallback = 'Please check this field.';
		const problem = {
			message: fallback,
			locale: 'en-IN',
			fields: details.map((child) => {
				const label = child.customInfo?.label ?? child.field;
				const key = messageKey(child);
				const code =
					/^VALIDATION_ERROR::([A-Z0-9_]+)$/u.exec(key)?.[1] ??
					'INVALID_FIELD';
				return {
					field: typeof label === 'string' ? label : 'unknown',
					code,
					message: fieldFallbacks.get(key) ?? fieldFallback
				};
			})
		};

		// A catalog outage must never replace the original HTTP failure.
		try {
			const repository = await iocContainer.resolve('MessageI18N');
			const user = ctxt.state.user;
			if (status === 406) {
				// The rejected locale must never be used for lookup or Content-Language.
				const preferred = user?.['primary_locale'];
				locale = repository.supportedLocales?.includes(preferred)
					? preferred
					: 'en-IN';
			}
			const body = ctxt.request?.body?.data?.attributes;
			async function translate(item) {
				const key = messageKey(item);
				const variables = {
					user: {
						first_name: user?.first_name,
						last_name: user?.last_name
					},
					body: {
						first_name: body?.first_name,
						last_name: body?.last_name
					},
					customInfo: translationParameters(
						item,
						error instanceof AppError
					)
				};
				const result = repository.translateWithLocale
					? await repository.translateWithLocale(
							key,
							locale,
							variables
						)
					: {
							message: await repository.translate(
								key,
								locale,
								variables
							),
							locale
						};
				const text = result?.message;
				if (
					typeof text !== 'string' ||
					!text.trim() ||
					text === key ||
					text.startsWith('EVASERVER::') ||
					text === 'I18N_REPOSITORY::TRANSLATION_ERROR'
				)
					return undefined;
				return result;
			}

			if (
				messageKey(error) === 'UNKNOWN_ERROR' &&
				fallbackMessages.has(status)
			)
				return problem;
			const message = await translate(error).catch(() => undefined);
			if (message) {
				problem.message = message.message;
				problem.locale = message.locale;
			}
			for (const [index, child] of details.entries()) {
				// A missing field translation should not suppress the remaining corrections.
				const translated = await translate(child).catch(
					() => undefined
				);
				if (translated) {
					problem.fields.at(index).message = translated.message;
					if (!message) problem.locale = translated.locale;
				}
			}
		} catch {
			// Keep the safe defaults for any messages we could not translate.
		}
		return problem;
	}

	return async function errorLog(ctxt, next) {
		let failure;
		try {
			await next();
			return;
		} catch (error) {
			if (ctxt.headerSent || ctxt.writable === false) throw error;
			failure = error;
		}

		let status = 500;
		let problem;
		try {
			status = errorStatus(failure);
			problem = await formatProblem(ctxt, failure, status);
		} catch {
			// Even reading properties of a third-party exception may throw.
			problem = {
				message: fallbackMessages.get(status) ?? DEFAULT_MESSAGE,
				locale: 'en-IN',
				fields: []
			};
		}
		if (ctxt.headerSent || ctxt.writable === false) throw failure;
		ctxt.state.id ??= randomUUID();
		ctxt.set('X-Request-Id', ctxt.state.id);
		ctxt.type = 'application/problem+json; charset=utf-8';
		ctxt.status = status;

		ctxt.set('Cache-Control', 'no-store');
		ctxt.set('Pragma', 'no-cache');
		ctxt.set('Content-Language', problem.locale);
		// Preserve the origin and credentials headers set by the CORS middleware.

		// Add authentication or retry headers for the corresponding HTTP status.
		if (ctxt.status === HTTP_ERROR_UNAUTHORIZED) {
			ctxt.set(
				'WWW-Authenticate',
				`cookie; cookie-name=${configuration?.['SESSION_KEY'] ?? DEFAULT_SESSION_KEY}`
			);
		}

		if (ctxt.status === HTTP_ERROR_SERVICE_UNAVAILABLE) {
			ctxt.set('Retry-After', 60); // Retry after 60 seconds
		}

		ctxt.body = problemBody(ctxt, problem, status);
		ctxt.state.errorResponseWritten = true;
		throw failure;
	};
}
