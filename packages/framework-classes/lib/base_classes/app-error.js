/**
 * @category Packages/Framework Classes
 * @subcategory Base Classes
 * @description Shared failure categories. Each transport chooses its own response.
 */
export const AppErrorCategory = Object.freeze({
	INVALID_REQUEST: 'INVALID_REQUEST',
	UNAUTHENTICATED: 'UNAUTHENTICATED',
	FORBIDDEN: 'FORBIDDEN',
	NOT_FOUND: 'NOT_FOUND',
	CONFLICT: 'CONFLICT',
	VALIDATION: 'VALIDATION',
	RATE_LIMITED: 'RATE_LIMITED',
	UPSTREAM_FAILURE: 'UPSTREAM_FAILURE',
	SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
	UPSTREAM_TIMEOUT: 'UPSTREAM_TIMEOUT',
	INTERNAL: 'INTERNAL'
});

/**
 * @category Packages/Framework Classes
 * @subcategory Base Classes
 * @extends Error
 * @classdesc An application failure with a stable code and an optional diagnostic cause.
 */
export class AppError extends Error {
	/**
	 * @param {string} code - Application identifier, e.g. EVASERVER::INPUT_VALIDATION_ERROR.
	 * @param {object} [options] - Failure context.
	 * @param {string} [options.category] - An AppErrorCategory value.
	 * @param {unknown} [options.cause] - Original failure for diagnostics.
	 * @param {object[]} [options.details] - Field errors with a code and field name.
	 * @param {object} [options.parameters] - Values for approved translation placeholders.
	 */
	constructor(code, options = {}) {
		if (typeof code !== 'string' || !code.trim()) {
			throw new TypeError('AppError requires an application code');
		}
		super(code, options);
		this.name = 'AppError';
		this.code = code;
		this.category =
			typeof options.category === 'string' &&
			Object.hasOwn(AppErrorCategory, options.category)
				? options.category
				: AppErrorCategory.INTERNAL;
		this.details = Array.isArray(options.details)
			? [...options.details]
			: [];
		this.parameters = { ...options.parameters };
	}
}
